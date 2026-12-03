// Parcours intégrité du journal d'audit : chaîne intacte, entrée modifiée, supprimée, chaîne entièrement réécrite.
// Prérequis : émulateurs démarrés, site lancé. ALTÈRE le journal : recharger les données de démonstration ensuite.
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
const capture = async (page, nom) => page.screenshot({ path: `${OUT}journal-${String(++etape).padStart(2, '0')}-${nom}.png`, fullPage: true });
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


const PROJET = process.env.PROJET ?? 'project-11ec6340-9952-4350-aed';
const RACINE = `http://127.0.0.1:8080/v1/projects/${PROJET}/databases/(default)/documents`;
/** Simule une personne ayant un accès administrateur à la base (émulateur). */
async function requete(chemin, methode = 'GET', corps) {
  const r = await fetch(`${RACINE}/${chemin}`, { method: methode, headers: { Authorization: 'Bearer owner', 'Content-Type': 'application/json' }, body: corps && JSON.stringify(corps) });
  if (!r.ok) throw new Error(`Émulateur Firestore : ${r.status} ${await r.text()}`);
  return r.json();
}
const id = (d) => d.name.split('/').pop();
const lister = async (c) => (await requete(`${c}?pageSize=300`)).documents ?? [];
const changerAction = (e, action) => requete(`journal_audit/${e}?updateMask.fieldPaths=action`, 'PATCH', { fields: { action: { stringValue: action } } });
const bouton = async (page, t) => (await page.waitForSelector(`::-p-xpath(//button[contains(., '${t}') and not(@disabled)])`)).evaluate((b) => b.click());
const verifier = async (page, attendu) => {
  await bouton(page, 'Vérifier le journal');
  await texteVisible(page, attendu, 30000);
};

const a = await nouvellePage();
await connexion(a, 'superadmin@demo.local');
// Une vraie modification depuis le navigateur, pour vérifier aussi le scellement de ces entrées.
await aller(a, '/admin/offres');
await bouton(a, 'Règles de tontine');
const champ = await a.waitForSelector("::-p-xpath(//div[label[contains(., 'Délai de grâce')]]/input)");
await champ.click({ clickCount: 3 });
await champ.type((await champ.evaluate((e) => e.value)) === '4' ? '5' : '4');
await bouton(a, 'Enregistrer les règles');
await texteVisible(a, 'Règles de tontine enregistrées.');

// Le scellement est asynchrone : on attend que chaque entrée ait son sceau.
let entrees, sceaux;
for (let i = 0; i < 40; i++) {
  [entrees, sceaux] = [await lister('journal_audit'), await lister('sceaux_journal')];
  if (entrees.length && entrees.length === sceaux.length) break;
  await new Promise((r) => setTimeout(r, 500));
}
if (entrees.length !== sceaux.length) throw new Error(`${entrees.length} entrées, ${sceaux.length} sceaux`);

await aller(a, '/admin/journal');
await bouton(a, 'Contrôle d’intégrité');
await verifier(a, `Chaîne intacte : ${entrees.length} entrée(s)`);
const empreinte = await a.evaluate(() => document.body.innerText.match(/\b[0-9a-f]{64}\b/)?.[0]);
if (!empreinte) throw new Error('empreinte de tête absente');
ok(`${entrees.length} entrées (navigateur et serveur) scellées automatiquement : chaîne intacte`);
await capture(a, 'intacte');

const cible = entrees[0];
await changerAction(id(cible), 'ACTION_FALSIFIEE');
await verifier(a, 'Entrée modifiée après son scellement');
await texteVisible(a, '1 anomalie(s) détectée(s)');
ok('entrée modifiée directement en base : détectée, une seule anomalie');
await capture(a, 'modifiee');
await changerAction(id(cible), cible.fields.action.stringValue);

const perdue = entrees[1];
await requete(`journal_audit/${id(perdue)}`, 'DELETE');
await verifier(a, 'Entrée supprimée');
ok('entrée supprimée : détectée');

// Fraude complète : contenu modifié, tous les sceaux effacés, puis chaîne refaite.
await changerAction(id(cible), 'ACTION_FALSIFIEE');
for (const s of await lister('sceaux_journal')) await requete(`sceaux_journal/${id(s)}`, 'DELETE');
await requete('etat_journal/tete', 'DELETE');
await verifier(a, 'entrée(s) sans sceau');
await bouton(a, 'Sceller les entrées en attente');
await texteVisible(a, 'Chaîne intacte', 60000);
const saisie = await a.waitForSelector("::-p-xpath(//div[label[contains(., 'Empreinte notée')]]/input)");
await saisie.type(empreinte);
await verifier(a, 'L’empreinte notée est absente');
ok('chaîne entièrement refaite : seule l’empreinte notée auparavant révèle la fraude');
await capture(a, 'reecrite');

const u = await nouvellePage(390, 844);
await connexion(u, 'auditeur@demo.local');
await aller(u, '/audit/journal');
await bouton(u, 'Contrôle d’intégrité');
await verifier(u, 'Chaîne intacte');
const nouvelle = await u.evaluate(() => document.body.innerText.match(/\b[0-9a-f]{64}\b/)?.[0]);
await (await u.waitForSelector("::-p-xpath(//div[label[contains(., 'Empreinte notée')]]/input)")).type(nouvelle);
await verifier(u, 'L’empreinte notée se retrouve dans la chaîne');
if (await u.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1)) throw new Error('téléphone : défilement horizontal');
ok('auditeur, sur téléphone : contrôle possible, empreinte retrouvée, sans défilement horizontal');
await capture(u, 'mobile');

await browser.close();
console.log(resultats.join('\n'));
if (erreurs.length) {
  console.log('\nErreurs de console :\n' + erreurs.join('\n'));
  process.exit(1);
}
console.log(`\n${resultats.length} vérifications, aucune erreur.`);
