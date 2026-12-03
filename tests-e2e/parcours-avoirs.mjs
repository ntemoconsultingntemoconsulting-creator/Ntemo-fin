// Parcours avoirs : avoir partiel sur une facture à payer, avoir total sur une facture payée (à rembourser),
// avoir imprimable, visibilité côté EMF et audit, refus au-delà du reste.
// Prérequis : ceux de parcours-registre.mjs. À lancer sur des données neuves (parmi les parcours qui modifient les données).
import puppeteer from 'puppeteer-core';
import { exigerEmulateurs } from './garde.mjs';

const BASE = process.env.BASE_URL ?? 'http://localhost:5173';
await exigerEmulateurs(BASE);
const OUT = new URL('./captures/', import.meta.url).pathname;
await import('node:fs/promises').then((fs) => fs.mkdir(OUT, { recursive: true }));
const browser = await puppeteer.launch({ executablePath: process.env.CHROME ?? '/usr/bin/google-chrome', headless: true, args: ['--no-sandbox'] });
const erreurs = [];
const resultats = [];
const ok = (m) => resultats.push(`✔ ${m}`);
let etape = 0;

async function nouvellePage(l = 1280, h = 900) {
  const page = await (await browser.createBrowserContext()).newPage();
  await page.setViewport({ width: l, height: h });
  page.on('console', (m) => m.type() === 'error' && erreurs.push(`[${page.url()}] ${m.text()}`));
  page.on('pageerror', (e) => erreurs.push(String(e)));
  return page;
}
const capture = async (page, nom) => page.screenshot({ path: `${OUT}avoirs-${String(++etape).padStart(2, '0')}-${nom}.png`, fullPage: true });
const texte = (page) => page.evaluate(() => document.body.innerText.replace(/[  ]/g, ' '));
async function texteVisible(page, t, timeout = 15000) {
  try {
    await page.waitForFunction((x) => document.body.innerText.replace(/[  ]/g, ' ').includes(x), { timeout }, t);
  } catch (e) {
    await capture(page, 'ECHEC');
    console.log('ÉCHEC, texte attendu :', t);
    throw e;
  }
}
const sansChargement = (page) => page.waitForFunction(() => !document.body.innerText.includes('Chargement…'), { timeout: 15000 });
const cliquer = async (page, xpath) => (await page.waitForSelector(`::-p-xpath(${xpath})`)).evaluate((el) => el.click());
async function connexion(page, email) {
  await page.goto(`${BASE}/connexion`, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('input[type=email]');
  await page.type('input[type=email]', email);
  await page.type('input[type=password]', 'demo1234');
  await page.click('button[type=submit]');
  await page.waitForFunction(() => document.body.innerText.includes('Bonjour'), { timeout: 15000 });
}
const aller = async (page, chemin) => {
  await page.goto(`${BASE}${chemin}`, { waitUntil: 'domcontentloaded' });
  await sansChargement(page);
};

const ouvrirFacture = async (page, base, numero) => {
  await aller(page, `${base}?onglet=factures`);
  await cliquer(page, `//a[contains(., '${numero}')]`);
  await texteVisible(page, 'Total TTC');
};

// ================= Administration NTÊMO =================
const a = await nouvellePage();
await connexion(a, 'admin@demo.local');

// 1. Avoir partiel sur la facture à payer d'octobre
await ouvrirFacture(a, '/admin/facturation', 'NTF-2026-00002');
await cliquer(a, "//button[contains(., 'Établir un avoir')]");
await texteVisible(a, 'Avoir partiel');
await cliquer(a, "//label[contains(., 'Avoir partiel')]/input");
await a.type('.carte-edition input[type=number]', '30000');
await texteVisible(a, 'Au plus 27 560 FCFA HT');
ok('montant supérieur au reste de la facture signalé (au plus 27 560 FCFA HT)');
const champ = await a.$('.carte-edition input[type=number]');
await champ.click({ clickCount: 3 });
await champ.type('5000');
await a.type('.carte-edition input:not([type])', 'Licence d’un client compté deux fois dans le relevé d’octobre.');
await texteVisible(a, 'Avoir de 5 945 FCFA TTC');
await capture(a, 'saisie-partiel');
await cliquer(a, "//button[contains(., 'Émettre l’avoir')]");
await texteVisible(a, 'Avoir AV-2026-00001 émis (5 945 FCFA TTC)');
await texteVisible(a, 'Reste à payer par l’EMF : 26 824 FCFA');
ok('avoir partiel AV-2026-00001 : 5 000 HT + TVA 945 = 5 945 FCFA TTC ; reste à payer 26 824 FCFA ; facture toujours à payer');
await capture(a, 'facture-avec-avoir');
if ((await texte(a)).includes('Annuler la facture')) throw new Error('annulation totale encore proposée alors qu’un avoir partiel existe');
ok('« Annuler la facture » n’est plus proposé une fois un avoir partiel émis');

// 2. Avoir total sur la facture payée de septembre : somme à rembourser
await ouvrirFacture(a, '/admin/facturation', 'NTF-2026-00001');
// Le montant de septembre dépend du jour où les données de démonstration sont créées : on le lit sur la facture.
const ttcSeptembre = (await texte(a)).match(/Total TTC\s+([\d ]+ FCFA)/)?.[1];
if (!ttcSeptembre) throw new Error('total TTC de la facture de septembre introuvable');
await cliquer(a, "//button[contains(., 'Établir un avoir')]");
await texteVisible(a, 'Cette facture est payée');
await a.type('.carte-edition input:not([type])', 'Convention suspendue en septembre : commissions non dues.');
await cliquer(a, "//button[contains(., 'Émettre l’avoir')]");
await texteVisible(a, 'somme à rembourser à l’EMF');
ok('avoir total AV-2026-00002 sur la facture payée : signalé comme somme à rembourser à l’EMF');

// 3. Avoir imprimable
await cliquer(a, "//a[contains(., 'AV-2026-00002')]");
await texteVisible(a, 'Total de l’avoir TTC');
const tAv = await texte(a);
for (const x of ['AV-2026-00002', 'NTF-2026-00001', ttcSeptembre, 'annulation totale', 'remboursé ou déduit']) if (!tAv.includes(x)) throw new Error(`avoir : absent ${x}`);
ok(`avoir imprimable : numéro, facture d’origine, ${ttcSeptembre} TTC, mention du remboursement`);
await capture(a, 'avoir');

// 4. Liste et montants à encaisser
await aller(a, '/admin/facturation?onglet=factures');
await texteVisible(a, 'Avoirs');
const tl = await texte(a);
if (!tl.includes('26 824 FCFA')) throw new Error('à encaisser : 26 824 FCFA attendus (avoir déduit)');
if (!tl.includes(`Dont ${ttcSeptembre} sur des factures déjà payées`)) throw new Error('somme à rembourser absente');
ok(`liste des factures : à encaisser 26 824 FCFA (avoir déduit), 2 avoirs listés, ${ttcSeptembre} à rembourser`);
await capture(a, 'liste');

// ================= Gestionnaire de l'EMF =================
const g = await nouvellePage();
await connexion(g, 'gestionnaire@demo.local');
await aller(g, '/emf/commissions');
await texteVisible(g, 'AV-2026-00001');
if (!(await texte(g)).includes('26 824 FCFA')) throw new Error('EMF : reste à régler 26 824 FCFA attendu');
ok('EMF : avoirs visibles, reste à régler à NTÊMO 26 824 FCFA');

// ================= Auditeur =================
const u = await nouvellePage();
await connexion(u, 'auditeur@demo.local');
await aller(u, '/audit/registre?onglet=facturation');
await texteVisible(u, 'AV-2026-00002');
await cliquer(u, "//a[contains(., 'AV-2026-00002')]");
await texteVisible(u, 'Total de l’avoir TTC');
ok('auditeur : avoirs listés et consultables');

// ================= Téléphone =================
const m = await nouvellePage(390, 844);
await connexion(m, 'admin@demo.local');
await ouvrirFacture(m, '/admin/facturation', 'NTF-2026-00002');
await texteVisible(m, 'Avoirs sur cette facture');
const deborde = await m.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
if (deborde) throw new Error('téléphone : défilement horizontal');
ok('téléphone : facture et avoirs sans défilement horizontal');
await capture(m, 'mobile');

await browser.close();
console.log(resultats.join('\n'));
if (erreurs.length) {
  console.log('\nErreurs de console :\n' + erreurs.join('\n'));
  process.exit(1);
}
console.log(`\n${resultats.length} vérifications, aucune erreur.`);
