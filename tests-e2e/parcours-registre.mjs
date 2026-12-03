// Parcours étape 5 (lecture) : comptes et opérations du registre financier, via les Cloud Functions.
// Prérequis : émulateurs démarrés AVEC les fonctions (auth, firestore, storage, functions),
// seed-emulateur.mjs + seed-clients-emulateur.mjs, puis côté serveur :
//   node outils/pg-dev.ts demarrer && node outils/seed-registre.ts
// Site lancé avec npm run dev:emulateurs. BASE_URL pour changer l'adresse.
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
const capture = async (page, nom) => page.screenshot({ path: `${OUT}registre-${String(++etape).padStart(2, '0')}-${nom}.png`, fullPage: true });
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

// ================= Gestionnaire d'EMF Démo =================
const g = await nouvellePage();
await connexion(g, 'gestionnaire@demo.local');
await aller(g, '/emf/comptes');
await texteVisible(g, 'Paul MAKAYA');
const tc = await texte(g);
for (const x of ['2 846 900 FCFA', 'EMFD-000102', 'EMFD-000087', '2 257 550 FCFA', '45 000 FCFA', 'Compte marchand MTN', 'Compte marchand Airtel']) {
  if (!tc.includes(x)) throw new Error(`comptes : absent ${x}`);
}
ok('comptes : encours dû aux clients 2 846 900 FCFA (épargne, coffre, groupes), comptes de Paul et Sarah, comptes marchands de l’EMF');
await capture(g, 'comptes');

await cliquer(g, '//tr[.//strong[normalize-space()="Sarah LOEMBA"]]//button[normalize-space()="Opérations"]');
await texteVisible(g, 'Opérations de Sarah LOEMBA');
await sansChargement(g);
const titulaires = await g.$$eval('tbody tr td:nth-child(3)', (t) => [...new Set(t.map((x) => x.innerText.trim()))]);
ok(`opérations filtrées sur une cliente : titulaires affichés ${JSON.stringify(titulaires)}, retraits compris`);
if (titulaires.some((x) => x !== 'Sarah LOEMBA')) throw new Error('filtre client inopérant');
if (!(await texte(g)).includes('Retrait mobile money')) throw new Error('les retraits de la cliente manquent (titulaire retrouvé par la réservation)');

await cliquer(g, '//button[normalize-space()="voir toutes les opérations"]');
await g.waitForFunction(() => !document.body.innerText.includes('Opérations de Sarah'));
await sansChargement(g);
await g.select('select[aria-label="Statut"]', 'ECHOUEE');
await g.waitForFunction(() => {
  const l = [...document.querySelectorAll('tbody tr')];
  return l.length > 0 && l.every((x) => x.innerText.includes('Échouée'));
}, { timeout: 15000 });
const nbEchecs = await g.$$eval('tbody tr', (l) => l.length);
ok(`filtre « Échouée » : ${nbEchecs} opérations, avec leur motif`);
await cliquer(g, '//tr[.//div[normalize-space()="Numéro de réception inactif"]]//a');
await texteVisible(g, 'Opérations liées');
const tr = await texte(g);
if (!tr.includes('Libération de réservation') || !tr.includes('Aucune écriture')) throw new Error('détail du retrait échoué incomplet');
if (!/Titulaire\s+Sarah LOEMBA/.test(tr)) throw new Error('titulaire du retrait absent');
ok('retrait échoué : aucune écriture, réservation puis libération visibles dans les opérations liées');
await capture(g, 'retrait-echoue');

await aller(g, '/emf/comptes?onglet=operations');
await g.select('select[aria-label="Statut"]', 'REUSSIE');
await g.select('select[aria-label="Type d’opération"]', 'DEPOT_MM');
await texteVisible(g, 'Dépôt mobile money');
await sansChargement(g);
await cliquer(g, '(//tbody//a)[1]');
await texteVisible(g, 'Écritures comptables');
const equilibre = await g.$$eval('tfoot th', (t) => t.map((x) => x.innerText.trim()));
if (equilibre[1] !== equilibre[2]) throw new Error(`déséquilibre affiché ${equilibre}`);
const confirmation = (await texte(g)).includes('Valide');
ok(`dépôt réussi : écritures équilibrées (${equilibre[1]} au débit = au crédit), confirmation signée de l’opérateur ${confirmation ? 'affichée' : 'ABSENTE'}`);
await capture(g, 'depot');
const idDepot = g.url().split('/').pop();

// ================= Cloisonnement =================
const a = await nouvellePage();
await connexion(a, 'gestionnaire-autre@demo.local');
await aller(a, '/emf/comptes');
await texteVisible(a, 'Aucun compte d’épargne ouvert');
await aller(a, `/emf/comptes/operation/${idDepot}`);
await texteVisible(a, 'Opération introuvable.');
// Refus attendu du serveur (404) : le navigateur le journalise, ce n'est pas une erreur de l'application.
const attendue = (e) => e.includes(`/operation/${idDepot}]`) && e.includes('404');
erreurs.splice(0, erreurs.length, ...erreurs.filter((e) => !attendue(e)));
ok('autre EMF : aucun compte d’EMF Démo, et le détail d’une de ses opérations par l’adresse directe est « introuvable » (refus côté serveur)');

const c = await nouvellePage();
await connexion(c, 'conformite@demo.local');
await aller(c, '/emf/comptes');
await texteVisible(c, 'Accès réservé');
ok('responsable conformité (sans rôle gestionnaire) : accès réservé');

// ================= Supervision NTÊMO =================
const s = await nouvellePage();
await connexion(s, 'admin@demo.local');
await aller(s, '/admin/operations');
await texteVisible(s, 'Intégrité du registre vérifiée');
const ts = await texte(s);
for (const x of ['À examiner', 'sans réponse de l’opérateur depuis plus de 15 minutes (2)', 'Montant différent', 'Signature invalide', 'Volume mobile money par jour', 'Échecs par motif', 'EMF Démo']) {
  if (!ts.includes(x)) throw new Error(`supervision : absent ${x}`);
}
if (ts.includes('555 00 11') || !ts.includes('•••• 00 11')) throw new Error('numéro non masqué pour NTÊMO');
ok('supervision : intégrité vérifiée, 2 opérations bloquées chez l’opérateur, confirmations rejetées (signature invalide, montant différent), graphique et échecs par motif ; numéros masqués');
await capture(s, 'supervision');
await cliquer(s, '//button[normalize-space()="7 jours"]');
await sansChargement(s);
ok('période de 7 jours : rechargée');
await cliquer(s, '//button[@role="tab"][normalize-space()="Toutes les opérations"]');
await texteVisible(s, 'Dépôt mobile money');
await sansChargement(s);
const tops = await texte(s);
ok(`toutes les opérations (NTÊMO) : colonne EMF ${tops.includes('EMF Démo') ? 'présente' : 'ABSENTE'}, numéros ${tops.includes('555 00 11') ? 'EN CLAIR !' : 'masqués'}`);

const sup = await nouvellePage();
await connexion(sup, 'support@demo.local');
await aller(sup, '/admin/operations');
await texteVisible(sup, 'Accès réservé');
ok('support NTÊMO : accès réservé à la supervision financière');

// ================= Téléphone =================
const m = await nouvellePage(390, 844);
await connexion(m, 'gestionnaire@demo.local');
await aller(m, '/emf/comptes');
await texteVisible(m, 'Paul MAKAYA');
const debord = await m.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
await capture(m, 'mobile');
ok(`téléphone : ${debord ? 'DÉBORDEMENT horizontal' : 'pas de défilement horizontal'}`);

await browser.close();
console.log(resultats.join('\n'));
console.log(erreurs.length ? `\nErreurs console :\n${[...new Set(erreurs)].join('\n')}` : '\nAucune erreur console.');
process.exitCode = erreurs.length ? 1 : 0;
