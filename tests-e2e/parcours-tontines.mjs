// Parcours étape 6 : tontines et collectes (supervision EMF) et litige de tontine (support).
// Prérequis : émulateurs démarrés, seed-emulateur.mjs puis seed-clients-emulateur.mjs exécutés
// (données fraîches), site lancé avec npm run dev:emulateurs. BASE_URL pour changer l'adresse.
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
  page.on('console', (m) => {
    // L'ouverture de la tontine d'un autre EMF est refusée exprès (cloisonnement) : erreur attendue.
    if (m.type() === 'error' && !page.url().includes('tontine-autre')) erreurs.push(`[${page.url()}] ${m.text()}`);
  });
  page.on('pageerror', (e) => erreurs.push(String(e)));
  return page;
}
const capture = async (page, nom) => page.screenshot({ path: `${OUT}tontines-${String(++etape).padStart(2, '0')}-${nom}.png`, fullPage: true });
async function texteVisible(page, t, timeout = 10000) {
  try {
    await page.waitForFunction((x) => document.body.innerText.replace(/[  ]/g, ' ').includes(x), { timeout }, t);
  } catch (e) {
    await capture(page, 'ECHEC');
    console.log('ÉCHEC, texte attendu :', t, '| alertes :', await page.$$eval('.alerte', (a) => a.map((x) => x.textContent)));
    throw e;
  }
}
async function bouton(page, t, dans = '') {
  const h = await page.waitForSelector(`::-p-xpath(${dans}//button[normalize-space()="${t}"] | ${dans}//a[normalize-space()="${t}"])`);
  await h.evaluate((el) => el.click());
}
async function connexion(page, email) {
  await page.goto(`${BASE}/connexion`, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('input[type=email]');
  await page.type('input[type=email]', email);
  await page.type('input[type=password]', 'demo1234');
  await page.click('button[type=submit]');
  await page.waitForFunction(() => document.body.innerText.includes('Bonjour'), { timeout: 15000 });
}
const compter = (page, sel) => page.$$eval(sel, (e) => e.length);

// Tirage refait indépendamment de l'application (même algorithme publié que moteurTontine.ts).
function empreinte(texte) {
  let h = 0x811c9dc5;
  for (const c of new TextEncoder().encode(texte)) { h ^= c; h = Math.imul(h, 0x01000193) >>> 0; }
  return h;
}
function tirageAuSort(uids, graine) {
  const liste = [...uids].sort();
  let a = empreinte(`${graine}|${liste.join(',')}`) >>> 0;
  const alea = () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  for (let i = liste.length - 1; i > 0; i--) { const j = Math.floor(alea() * (i + 1)); [liste[i], liste[j]] = [liste[j], liste[i]]; }
  return liste;
}
const NOMS = { 'client-jean': 'Jean MOUKALA', 'client-sarah': 'Sarah LOEMBA', 'client-paul': 'Paul MAKAYA', 'client-pierre': 'Pierre NGOMA', 'client-grace': 'Grâce NKOUKA' };

// ================= Supervision par l'EMF =================
const g = await nouvellePage();
await connexion(g, 'gestionnaire@demo.local');
await g.goto(`${BASE}/emf/groupes`, { waitUntil: 'domcontentloaded' });
await texteVisible(g, 'Tontines (3)');
await texteVisible(g, '1 tontine(s) présentent un risque élevé');
const premiere = await g.$eval('.tableau tbody tr td a strong', (e) => e.textContent);
const liste = await g.evaluate(() => document.body.innerText);
if (liste.includes('Tontine Autre EMF')) throw new Error('fuite : tontine d’un autre EMF visible');
ok(`liste : 3 tontines de l’EMF (pas celle de l’autre EMF), la tontine à risque en premier (« ${premiere} »)`);
await capture(g, 'liste');

await bouton(g, 'Tontine Famille');
await texteVisible(g, 'Qui a payé, qui a reçu');
await texteVisible(g, 'Tour 3 / 5');
await texteVisible(g, 'Risque élevé :');
await texteVisible(g, 'Aucune garantie disponible pour couvrir ce retard');
const retards = await compter(g, 'td.cel-retard');
const grace = await compter(g, 'td.cel-a-payer');
const enRetardPaye = await compter(g, 'td.cel-retard-payee');
const versees = await compter(g, "::-p-xpath(//span[contains(@class,'pastille') and normalize-space()='Versé'])");
if (retards !== 1 || grace !== 3 || enRetardPaye !== 1 || versees !== 2) throw new Error(JSON.stringify({ retards, grace, enRetardPaye, versees }));
ok('tableau du cycle : 2 tours versés, 1 cotisation en retard (membre déjà servi), 1 payée en retard, 3 dans le délai de grâce');
await texteVisible(g, 'non versée'); // garantie de Grâce
ok('garanties : la garantie non versée est signalée, et l’alerte de risque indique qu’aucune garantie ne couvre le retard');

const ordreAffiche = await g.$$eval('.tableau-cycle tbody th[scope=row]', (ths) => ths.map((t) => t.textContent.replace(/^\d+\s*/, '').trim()));
const ordreRecalcule = tirageAuSort(Object.keys(NOMS), 'tontine-famille-2026').map((u) => NOMS[u]);
if (ordreAffiche.join('|') !== ordreRecalcule.join('|')) throw new Error(`ordre ${ordreAffiche} ≠ ${ordreRecalcule}`);
await texteVisible(g, 'tontine-famille-2026');
ok(`tirage vérifiable : l’ordre affiché (${ordreAffiche.join(', ')}) est celui recalculé indépendamment à partir de la graine publiée`);
await capture(g, 'famille');

// Collecte
await g.goto(`${BASE}/emf/groupes`, { waitUntil: 'domcontentloaded' });
await bouton(g, 'Collectes (2)', "//*[@role='tablist']");
await bouton(g, 'Mariage de Jean et Sarah');
await texteVisible(g, '250 000 FCFA');
await texteVisible(g, '50 % de l’objectif');
await texteVisible(g, '169 200 FCFA');
await texteVisible(g, 'Validé par le trésorier');
await texteVisible(g, 'Anonyme (pour les membres)');
ok('collecte : 250 000 FCFA (50 %), solde 169 200 après retrait et commission, retrait en attente de 2e validation, anonymat respecté');
await capture(g, 'collecte');

await g.goto(`${BASE}/emf/groupes/tontine/tontine-autre`, { waitUntil: 'domcontentloaded' });
await texteVisible(g, 'Tontine introuvable ou inaccessible.');
ok('tontine d’un autre EMF ouverte par son adresse : inaccessible');

// ================= Litige de tontine (support) =================
const s = await nouvellePage();
await connexion(s, 'support@demo.local');
await s.goto(`${BASE}/admin/reclamations/nouvelle`, { waitUntil: 'domcontentloaded' });
await s.waitForSelector('::-p-xpath(//label[contains(normalize-space(),"Rechercher le client")]/following-sibling::input)');
await s.type('::-p-xpath(//label[contains(normalize-space(),"Rechercher le client")]/following-sibling::input)', 'Moukala');
await s.waitForSelector('.resultats-recherche button');
await s.$eval('.resultats-recherche button', (b) => b.click());
await s.select('::-p-xpath(//label[normalize-space()="Catégorie"]/following-sibling::select)', 'TONTINE_LITIGE');
await s.waitForFunction(() => [...document.querySelectorAll('option')].some((o) => o.textContent === 'Tontine Famille'), { timeout: 10000 });
await s.select('::-p-xpath(//label[normalize-space()="Tontine concernée"]/following-sibling::select)', 'tontine-famille');
await s.type('::-p-xpath(//label[contains(normalize-space(),"Objet")]/following-sibling::input)', 'Un membre ne paie plus');
await s.type('#description-reclamation', 'Le premier bénéficiaire ne cotise plus depuis qu’il a reçu son tour. Que fait-on ?');
await bouton(s, 'Enregistrer', "//*[contains(@class,'carte-edition')]");
await texteVisible(s, 'Réclamation enregistrée.');
await texteVisible(s, 'Tontine concernée : Tontine Famille');
await texteVisible(s, 'Risque élevé :');
ok('litige de tontine : la tontine du client est proposée, et l’historique de ses paiements est joint à la réclamation (SUP-05)');
await bouton(s, 'Escalader à l’EMF');
await s.waitForSelector('#texte-action');
await s.type('#texte-action', 'Mobiliser la garantie du membre en défaut et relancer.');
await bouton(s, 'Enregistrer', "//*[contains(@class,'carte-edition')]");
await texteVisible(s, 'Escaladée à l’EMF');
const urlLitige = s.url();

await g.goto(urlLitige.replace('/admin/reclamations/', '/emf/reclamations/'), { waitUntil: 'domcontentloaded' });
await texteVisible(g, 'Tontine concernée : Tontine Famille');
ok('l’EMF voit aussi l’historique des paiements dans le litige escaladé');
await capture(g, 'litige-emf');

// ================= Téléphone =================
const m = await nouvellePage(390, 844);
await connexion(m, 'gestionnaire@demo.local');
await m.goto(`${BASE}/emf/groupes/tontine/tontine-famille`, { waitUntil: 'domcontentloaded' });
await texteVisible(m, 'Qui a payé, qui a reçu');
const debord = await m.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
await capture(m, 'mobile');
ok(`téléphone : ${debord ? 'DÉBORDEMENT horizontal' : 'pas de défilement horizontal de la page (le tableau défile seul)'}`);

await browser.close();
console.log(resultats.join('\n'));
console.log(erreurs.length ? `\nErreurs console :\n${[...new Set(erreurs)].join('\n')}` : '\nAucune erreur console.');
process.exitCode = erreurs.length ? 1 : 0;
