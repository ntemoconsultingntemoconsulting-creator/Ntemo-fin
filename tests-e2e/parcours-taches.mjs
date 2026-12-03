// Parcours traitements automatiques : jamais exécuté, en retard, incomplet (supervision NTÊMO).
// Prérequis : émulateurs démarrés, données de démonstration chargées, site lancé.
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
const capture = async (page, nom) => page.screenshot({ path: `${OUT}taches-${String(++etape).padStart(2, '0')}-${nom}.png`, fullPage: true });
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


/** Le serveur seul écrit ce suivi : on simule ses exécutions avec le jeton propriétaire de l'émulateur. */
const PROJET = process.env.PROJET ?? 'project-11ec6340-9952-4350-aed';
const URL_SUIVI = `http://127.0.0.1:8080/v1/projects/${PROJET}/databases/(default)/documents/executions_taches`;
const ilYA = (h) => ({ timestampValue: new Date(Date.now() - h * 3600000).toISOString() });
const ids = (l) => ({ arrayValue: { values: l.map((x) => ({ stringValue: x })) } });
async function requete(url, methode, corps) {
  const r = await fetch(url, { method: methode, headers: { Authorization: 'Bearer owner', 'Content-Type': 'application/json' }, body: corps && JSON.stringify(corps) });
  if (!r.ok) throw new Error(`Émulateur Firestore : ${r.status} ${await r.text()}`);
  return r.json();
}
const executer = (id, heures, statut, echecs = []) =>
  requete(`${URL_SUIVI}?documentId=${id}`, 'POST', {
    fields: {
      tache: { stringValue: 'ANALYSE_LBC_NUIT' }, debut: ilYA(heures), fin: ilYA(heures - 0.01), statut: { stringValue: statut },
      emfs_total: { integerValue: 2 }, emfs_partiels: ids([]), emfs_en_echec: ids(echecs),
    },
  });
for (const d of (await requete(URL_SUIVI, 'GET')).documents ?? []) await requete(`http://127.0.0.1:8080/v1/${d.name}`, 'DELETE');

const a = await nouvellePage();
await connexion(a, 'admin@demo.local');
const ONGLET = '/admin/operations?onglet=taches';
await aller(a, ONGLET);
await texteVisible(a, 'Jamais exécuté');
ok('aucune exécution : le traitement est signalé « Jamais exécuté »');

await executer('t1', 30, 'REUSSIE');
await aller(a, ONGLET);
await texteVisible(a, 'En retard');
ok('dernière exécution il y a 30 h : « En retard »');

await executer('t2', 6, 'PARTIELLE', ['emf-autre']);
await aller(a, ONGLET);
await texteVisible(a, 'Incomplet');
await texteVisible(a, 'Échec : ');
ok('échec d’un EMF : « Incomplet », EMF en cause affiché');
await capture(a, 'incomplet');

// Rappel sur le tableau de bord
const RAPPEL = 'Analyse anti-blanchiment et contrôle des listes';
const tableau = async (page) => {
  await aller(page, '/admin');
  await texteVisible(page, 'Inscriptions par semaine');
  return page.evaluate(() => document.body.innerText);
};
await tableau(a);
const rappel = await a.$$eval('.ligne-alerte', (l, r) => l.map((x) => x.innerText).find((x) => x.includes(r)), RAPPEL);
if (!/incomplet/i.test(rappel ?? '')) throw new Error('rappel absent du tableau de bord');
await capture(a, 'rappel');
await (await a.waitForSelector(`::-p-xpath(//a[contains(., '${RAPPEL}')])`)).evaluate((l) => l.click());
await texteVisible(a, 'Ce suivi est technique');
ok('tableau de bord : rappel « incomplet », qui mène au suivi');
const c = await nouvellePage();
await connexion(c, 'commercial@demo.local');
if ((await tableau(c)).includes(RAPPEL)) throw new Error('rappel visible par le commercial');
ok('commercial : aucun rappel');
await executer('t3', 1, 'REUSSIE');
if ((await tableau(a)).includes(RAPPEL)) throw new Error('rappel encore affiché après une exécution réussie');
ok('exécution suivante réussie : le rappel disparaît');

const m = await nouvellePage(390, 844);
await connexion(m, 'admin@demo.local');
await aller(m, ONGLET);
await texteVisible(m, 'Incomplet');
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
