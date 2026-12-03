// Parcours règles de tontine : valeurs provisoires, bornes, enregistrement journalisé, relecture.
// Prérequis : émulateurs démarrés, données de démonstration rechargées, site lancé.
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
const capture = async (page, nom) => page.screenshot({ path: `${OUT}regles-tontine-${String(++etape).padStart(2, '0')}-${nom}.png`, fullPage: true });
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


const cliquer = async (page, xpath) => (await page.waitForSelector(`::-p-xpath(${xpath})`)).evaluate((el) => el.click());
const champ = (page, libelle) => page.waitForSelector(`::-p-xpath(//div[label[contains(., '${libelle}')]]/input)`);
const saisir = async (page, libelle, v) => {
  const c = await champ(page, libelle);
  await c.click({ clickCount: 3 });
  await c.type(v);
};
const ouvrir = async (page) => {
  await aller(page, '/admin/offres');
  await cliquer(page, "//button[contains(., 'Règles de tontine')]");
  await texteVisible(page, 'Retards avant exclusion');
};
const inactif = async (page) => (await page.waitForSelector("::-p-xpath(//button[contains(., 'Enregistrer les règles')])")).evaluate((b) => b.disabled);

const a = await nouvellePage();
await connexion(a, 'superadmin@demo.local');
await ouvrir(a);
await texteVisible(a, 'Règles non encore enregistrées');
await texteVisible(a, 'chaque retard coûte 500 FCFA');
ok('valeurs provisoires proposées, avec un exemple : 500 FCFA pour une cotisation de 10 000');

await saisir(a, 'Délai de grâce', '9');
await texteVisible(a, 'Entre 0 et 6 jours.');
if (!(await inactif(a))) throw new Error('enregistrement possible avec un délai hors bornes');
ok('délai hors bornes : signalé, enregistrement impossible');

await saisir(a, 'Délai de grâce', '3');
await saisir(a, 'Pénalité de retard', '4');
await texteVisible(a, 'chaque retard coûte 400 FCFA');
await cliquer(a, "//button[contains(., 'Enregistrer les règles')]");
await texteVisible(a, 'Règles de tontine enregistrées.');
await capture(a, 'enregistrees');
await ouvrir(a);
const lues = await Promise.all(['Pénalité de retard', 'Délai de grâce', 'Retards avant exclusion'].map(async (l) => (await champ(a, l)).evaluate((e) => e.value)));
if (lues.join() !== '4,3,3') throw new Error(`relecture : ${lues}`);
if (!(await inactif(a))) throw new Error('enregistrement proposé sans modification');
ok('règles enregistrées et relues : 4 %, 3 jours, 3 retards');

await aller(a, '/admin/journal');
await texteVisible(a, 'Paramètres plateforme');
ok('modification inscrite au journal d’audit');

const m = await nouvellePage(390, 844);
await connexion(m, 'admin@demo.local');
await ouvrir(m);
if (await m.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1)) throw new Error('téléphone : défilement horizontal');
ok('téléphone : sans défilement horizontal');
await capture(m, 'mobile');

await browser.close();
console.log(resultats.join('\n'));
if (erreurs.length) {
  console.log('\nErreurs de console :\n' + erreurs.join('\n'));
  process.exit(1);
}
console.log(`\n${resultats.length} vérifications, aucune erreur.`);
