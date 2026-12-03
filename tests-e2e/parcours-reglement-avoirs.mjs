// Parcours règlement des avoirs : déduction d’une facture à payer, remboursement par virement, vue de l’EMF.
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
const capture = async (page, nom) => page.screenshot({ path: `${OUT}reglement-${String(++etape).padStart(2, '0')}-${nom}.png`, fullPage: true });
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

const exiger = async (page, ...attendus) => {
  for (const x of attendus) await texteVisible(page, x);
};
const ouvrirFacture = async (page, numero) => {
  await aller(page, '/admin/facturation?onglet=factures');
  await cliquer(page, `//a[contains(., '${numero}')]`);
  await texteVisible(page, 'Total TTC');
};
/** Avoir partiel sur la facture payée de septembre, puis ouverture de l'avoir. */
async function avoirPartiel(page, ht, numero) {
  await ouvrirFacture(page, 'NTF-2026-00001');
  await cliquer(page, "//button[contains(., 'Établir un avoir')]");
  const partiel = await page.$("::-p-xpath(//label[contains(., 'Avoir partiel')]/input)");
  if (partiel) await partiel.evaluate((e) => e.click());
  await page.waitForSelector('.carte-edition input[type=number]');
  await page.type('.carte-edition input[type=number]', String(ht));
  await page.type('.carte-edition input:not([type])', 'Commission comptée à tort sur le mois de septembre.');
  await cliquer(page, "//button[contains(., 'Émettre l’avoir')]");
  await texteVisible(page, `Avoir ${numero} émis`);
  await cliquer(page, `//a[contains(., '${numero}')]`);
  await texteVisible(page, 'Régler cet avoir');
}

const a = await nouvellePage();
await connexion(a, 'admin@demo.local');

// 1. Déduction sur la facture d'octobre
await avoirPartiel(a, 5000, 'AV-2026-00001');
await exiger(a, '5 945 FCFA dus à l’EMF');
await cliquer(a, "//label[contains(., 'Déduire d’une facture')]/input");
const option = await (await a.waitForSelector("::-p-xpath(//select[@id='facture-deduction']/option[contains(., 'NTF-2026-00002')])")).evaluate((o) => o.value);
await a.select('#facture-deduction', option);
await capture(a, 'deduction');
await cliquer(a, "//button[contains(., 'Enregistrer le règlement')]");
await exiger(a, 'Avoir AV-2026-00001 déduit de la facture NTF-2026-00002.', 'Montant déduit de la facture NTF-2026-00002');
if ((await texte(a)).includes('Régler cet avoir')) throw new Error('règlement encore proposé après la déduction');
ok('avoir de 5 945 FCFA déduit de la facture d’octobre ; le règlement n’est plus proposé');

await ouvrirFacture(a, 'NTF-2026-00002');
await exiger(a, 'Reste à payer par l’EMF : 26 824 FCFA', 'Avoir d’une autre facture déduit ici : AV-2026-00001');
if ((await texte(a)).includes('Annuler la facture')) throw new Error('annulation proposée sur une facture portant une déduction');
ok('facture d’octobre : reste 26 824 FCFA, déduction affichée, annulation totale non proposée');
await capture(a, 'facture-reduite');

// 2. Remboursement par virement
await avoirPartiel(a, 1000, 'AV-2026-00002');
await a.type('input[placeholder="n° de virement, de chèque…"]', 'VIR-2026-77');
await cliquer(a, "//button[contains(., 'Enregistrer le règlement')]");
await exiger(a, 'Remboursement de l’avoir AV-2026-00002 enregistré.', 'réf. VIR-2026-77');
ok('avoir de 1 189 FCFA remboursé par virement, référence inscrite sur l’avoir');
await capture(a, 'remboursement');

await aller(a, '/admin/facturation?onglet=factures');
await exiger(a, 'Déduit de NTF-2026-00002', 'Remboursé', '26 824 FCFA');
if ((await texte(a)).includes('sur des factures déjà payées')) throw new Error('il ne devrait plus rester de somme à rembourser');
ok('liste : à encaisser 26 824 FCFA, effets des avoirs à jour, plus rien à rembourser');

// 3. Vue de l'EMF, en lecture
const g = await nouvellePage();
await connexion(g, 'gestionnaire@demo.local');
await aller(g, '/emf/commissions');
await exiger(g, 'Déduit de NTF-2026-00002', 'Remboursé', '26 824 FCFA');
await cliquer(g, "//a[contains(., 'AV-2026-00002')]");
await texteVisible(g, 'réf. VIR-2026-77');
if ((await texte(g)).includes('Enregistrer le règlement')) throw new Error('l’EMF ne doit pas pouvoir régler un avoir');
ok('EMF : voit la déduction et le remboursement, sans pouvoir les enregistrer');

// 4. Téléphone
const m = await nouvellePage(390, 844);
await connexion(m, 'admin@demo.local');
await avoirPartiel(m, 500, 'AV-2026-00003');
if (await m.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1)) throw new Error('téléphone : défilement horizontal');
ok('téléphone : formulaire de règlement sans défilement horizontal');
await capture(m, 'mobile');

await browser.close();
console.log(resultats.join('\n'));
if (erreurs.length) {
  console.log('\nErreurs de console :\n' + erreurs.join('\n'));
  process.exit(1);
}
console.log(`\n${resultats.length} vérifications, aucune erreur.`);
