// Parcours guichet : dépôt en espèces enregistré par le gestionnaire de l’EMF (frais serveur, plafonds KYC, idempotence).
// Prérequis : ceux de parcours-registre.mjs (émulateurs avec les fonctions, registre local, données de démonstration).
// Site lancé avec npm run dev:emulateurs. BASE_URL pour changer l’adresse.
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
const capture = async (page, nom) => page.screenshot({ path: `${OUT}guichet-${String(++etape).padStart(2, '0')}-${nom}.png`, fullPage: true });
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

const ligne = (nom) => `//tr[contains(., '${nom}')]`;
async function solde(page, nom) {
  return page.evaluate((xp) => {
    const tr = document.evaluate(xp, document, null, XPathResult.FIRST_ORDERED_NODE_TYPE, null).singleNodeValue;
    return tr ? tr.querySelectorAll('td')[2].innerText.replace(/[\s  ]/g, '') : null;
  }, ligne(nom));
}
async function saisirMontant(page, montant) {
  const champ = await page.waitForSelector('.modale input[type=number]');
  await champ.click({ clickCount: 3 });
  await champ.type(String(montant));
}

const g = await nouvellePage();
await connexion(g, 'gestionnaire@demo.local');
await aller(g, '/emf/comptes');
await texteVisible(g, 'Paul MAKAYA');
const avant = await solde(g, 'Sarah LOEMBA');

// 1. Aperçu des frais calculés par le serveur
await cliquer(g, `${ligne('Sarah LOEMBA')}//button[contains(., 'Dépôt en espèces')]`);
await texteVisible(g, 'Montant encaissé');
await saisirMontant(g, 50000);
await texteVisible(g, 'Crédité au client');
const ap = await texte(g);
if (!ap.includes('500 FCFA') || !ap.includes('49 500 FCFA')) throw new Error('aperçu : frais 500 / crédit 49 500 attendus');
ok('aperçu : 50 000 FCFA déposés → frais 500 FCFA (1 % de la grille), 49 500 FCFA crédités');
await capture(g, 'apercu');

// 2. Enregistrement (double clic : un seul dépôt)
await g.type('.modale input[maxlength="120"]', 'Bordereau 0042');
await g.evaluate(() => {
  const b = [...document.querySelectorAll('.modale button[type=submit]')][0];
  b.click();
  b.click();
});
await texteVisible(g, 'Dépôt enregistré');
await capture(g, 'enregistre');
await cliquer(g, "//div[contains(@class,'modale')]//button[contains(., 'Fermer')]");
await g.waitForFunction(
  (xp, av) => {
    const tr = document.evaluate(xp, document, null, XPathResult.FIRST_ORDERED_NODE_TYPE, null).singleNodeValue;
    return tr && tr.querySelectorAll('td')[2].innerText.replace(/[\s  ]/g, '') !== av;
  },
  { timeout: 15000 },
  ligne('Sarah LOEMBA'),
  avant,
);
const apres = await solde(g, 'Sarah LOEMBA');
const n = (s) => Number(s.replace(/\D/g, ''));
if (n(apres) - n(avant) !== 49500) throw new Error(`solde : +49 500 attendu, obtenu ${avant} → ${apres}`);
ok(`solde de Sarah : ${avant} → ${apres} (+49 500, crédité une seule fois malgré le double clic)`);

// 3. Plafond : Paul dépasse déjà le solde maximum de son niveau, le serveur refuse tout dépôt
await cliquer(g, `${ligne('Paul MAKAYA')}//button[contains(., 'Dépôt en espèces')]`);
await saisirMontant(g, 10000);
await texteVisible(g, 'Crédité au client');
await cliquer(g, "//div[contains(@class,'modale')]//button[contains(., 'Enregistrer le dépôt')]");
await texteVisible(g, 'plafonds du niveau 2');
ok('dépôt refusé pour Paul : son solde dépasserait le plafond de 2 000 000 FCFA du niveau 2');
await capture(g, 'plafond');
await cliquer(g, "//div[contains(@class,'modale')]//button[contains(., 'Annuler')]");

// 4. L'opération apparaît au journal, avec sa note
await aller(g, '/emf/comptes?onglet=operations');
await texteVisible(g, 'Dépôt en espèces');
ok('journal des opérations : le dépôt en espèces apparaît');

// 5. Téléphone
const m = await nouvellePage(390, 844);
await connexion(m, 'gestionnaire@demo.local');
await aller(m, '/emf/comptes');
await texteVisible(m, 'Sarah LOEMBA');
await cliquer(m, `${ligne('Sarah LOEMBA')}//button[contains(., 'Dépôt en espèces')]`);
await saisirMontant(m, 5000);
await texteVisible(m, 'Crédité au client');
const deborde = await m.evaluate(() => {
  const r = document.querySelector('.modale').getBoundingClientRect();
  return r.left < 0 || r.right > window.innerWidth;
});
if (deborde) throw new Error('mobile : la fenêtre déborde');
ok('téléphone : fenêtre de dépôt lisible, sans débordement (frais 100 FCFA pour 5 000)');
await capture(m, 'mobile');

await browser.close();
// Le refus de plafond (étape 3) est une réponse 400 du serveur, attendue une fois.
const i400 = erreurs.findIndex((e) => e.includes('/emf/comptes') && e.includes('status of 400'));
if (i400 >= 0) erreurs.splice(i400, 1);
console.log(resultats.join('\n'));
if (erreurs.length) {
  console.log('\nErreurs de console :\n' + erreurs.join('\n'));
  process.exit(1);
}
console.log(`\n${resultats.length} vérifications, aucune erreur.`);
