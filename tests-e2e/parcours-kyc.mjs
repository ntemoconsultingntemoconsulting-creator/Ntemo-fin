// Parcours étape 4 : clients et KYC dans le portail EMF.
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
    // Le refus d'accès au dossier d'un autre EMF est ATTENDU (cloisonnement) : on ne le compte pas.
    if (m.type() === 'error' && !page.url().includes('dossier-client-autre')) erreurs.push(`[${page.url()}] ${m.text()}`);
  });
  page.on('pageerror', (e) => erreurs.push(String(e)));
  return page;
}
const capture = async (page, nom) => page.screenshot({ path: `${OUT}kyc-${String(++etape).padStart(2, '0')}-${nom}.png`, fullPage: true });
async function texteVisible(page, texte, timeout = 10000) {
  try {
    await page.waitForFunction((t) => document.body.innerText.replace(/[  ]/g, ' ').includes(t), { timeout }, texte);
  } catch (e) {
    await capture(page, 'ECHEC');
    console.log('ÉCHEC, texte attendu :', texte, '| alertes :', await page.$$eval('.alerte', (a) => a.map((x) => x.textContent)));
    throw e;
  }
}
async function bouton(page, texte, dans = '') {
  const h = await page.waitForSelector(`::-p-xpath(${dans}//button[normalize-space()="${texte}"] | ${dans}//a[normalize-space()="${texte}"])`);
  await h.evaluate((el) => el.click());
}
const cocherTout = (page) => page.$$eval('.liste-verifications input[type=checkbox]', (cs) => cs.forEach((c) => !c.checked && c.click()));
const choixDecision = (page, v) => page.$eval(`input[name=decision][value=${v}]`, (e) => e.click());
const champCompte = '::-p-xpath(//label[contains(normalize-space(),"N° du compte d’épargne")]/following-sibling::input)';
const champMotif = '::-p-xpath(//label[normalize-space()="Motif (montré au client)"]/following-sibling::select)';
async function connexion(page, email) {
  await page.goto(`${BASE}/connexion`, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('input[type=email]');
  await page.type('input[type=email]', email);
  await page.type('input[type=password]', 'demo1234');
  await page.click('button[type=submit]');
  await page.waitForFunction(() => document.body.innerText.includes('Bonjour') || location.pathname === '/acces-refuse', { timeout: 15000 });
}
const lignesFile = (page) => page.$$eval('.tableau tbody tr', (rows) => rows.map((r) => r.cells[0]?.querySelector('strong')?.textContent).filter(Boolean));
async function examiner(page, nom) {
  await page.goto(`${BASE}/emf/clients`, { waitUntil: 'domcontentloaded' });
  await texteVisible(page, 'Dossiers à traiter');
  await page.waitForFunction(() => !document.body.innerText.includes('Chargement…'));
  await bouton(page, 'Examiner', `//tr[.//strong[normalize-space()="${nom}"]]`);
  await texteVisible(page, `Dossier KYC de ${nom}`);
}

// ================= Gestionnaire EMF Démo =================
const g = await nouvellePage();
await connexion(g, 'gestionnaire@demo.local');
await g.goto(`${BASE}/emf/clients`, { waitUntil: 'domcontentloaded' });
await texteVisible(g, 'Dossiers à traiter (4)');
const ordre = await lignesFile(g);
if (ordre.join('|') !== 'Paul MAKAYA|Jean MOUKALA|Grâce NKOUKA|Mireille BOUKAKA') throw new Error(`ordre de la file : ${ordre}`);
ok(`file d’attente : 4 dossiers, du plus ancien au plus récent (${ordre.join(', ')}) ; le client de l’autre EMF n’apparaît pas`);

await examiner(g, 'Jean MOUKALA');
await g.waitForFunction(() => [...document.querySelectorAll('.document-kyc img')].filter((i) => i.complete && i.naturalWidth > 0).length === 3, { timeout: 10000 });
ok('examen de Jean : recto, verso et selfie affichés depuis Storage');
await bouton(g, 'Valider le dossier');
await texteVisible(g, 'Cochez chacune des vérifications.');
await cocherTout(g);
await g.type(champCompte, 'EMFD-000201');
await bouton(g, 'Valider le dossier');
await texteVisible(g, 'Dossier validé : Jean MOUKALA passe au niveau 2 et son compte EMFD-000201 est enregistré.');
await texteVisible(g, 'Dossiers à traiter (3)');
ok('Jean validé : niveau 2, compte EMFD-000201 ; il sort de la file');

await examiner(g, 'Grâce NKOUKA');
await texteVisible(g, 'La pièce d’identité est expirée.');
await choixDecision(g, 'VALIDE');
await cocherTout(g);
await g.type(champCompte, 'X-999');
await bouton(g, 'Valider le dossier');
await texteVisible(g, 'Validation impossible');
await choixDecision(g, 'REFUSE');
await g.select(champMotif, 'Pièce expirée');
await bouton(g, 'Refuser le dossier');
await texteVisible(g, 'Dossier de Grâce NKOUKA refusé.');
ok('Grâce : pièce expirée détectée, validation bloquée, refus motivé');

await examiner(g, 'Mireille BOUKAKA');
await texteVisible(g, 'il doit être majeur');
await choixDecision(g, 'A_COMPLETER');
await g.select(champMotif, 'Merci de corriger votre date de naissance ou votre nom');
await bouton(g, 'Demander le complément');
await texteVisible(g, 'Complément demandé à Mireille BOUKAKA.');
ok('Mireille : mineure détectée, complément demandé');

await examiner(g, 'Paul MAKAYA');
await texteVisible(g, 'réservée au responsable conformité');
ok(`Paul (niveau 3) : pas de formulaire de décision pour le gestionnaire (${(await g.$('.carte-decision')) ? 'PRÉSENT !' : 'absent'})`);

await g.goto(`${BASE}/emf/clients/dossier/dossier-client-autre`, { waitUntil: 'domcontentloaded' });
await texteVisible(g, 'Dossier introuvable ou inaccessible.');
ok('dossier d’un autre EMF ouvert par son adresse : inaccessible');

// ================= Conformité =================
const c = await nouvellePage();
await connexion(c, 'conformite@demo.local');
await examiner(c, 'Paul MAKAYA');
await cocherTout(c);
await bouton(c, 'Valider le dossier');
await texteVisible(c, 'Dossier validé : Paul MAKAYA passe au niveau 3.');
ok('conformité : Paul validé au niveau 3');

// ================= NTÊMO =================
const s = await nouvellePage();
await connexion(s, 'superadmin@demo.local');
await s.goto(`${BASE}/emf/clients`, { waitUntil: 'domcontentloaded' });
await texteVisible(s, 'Accès refusé');
ok('super admin NTÊMO : pas d’accès au portail EMF (minimisation)');

// Ouverture automatique du compte de Jean dans le registre PostgreSQL (trigger onDossierKycValide).
await g.goto(`${BASE}/emf/comptes`, { waitUntil: 'domcontentloaded' });
await texteVisible(g, 'Jean MOUKALA');
await texteVisible(g, 'EMFD-000201');
ok('ouverture automatique du compte de Jean MOUKALA (EMFD-000201) dans le registre PostgreSQL');

await browser.close();
console.log(resultats.join('\n'));
console.log(erreurs.length ? `\nErreurs console :\n${[...new Set(erreurs)].join('\n')}` : '\nAucune erreur console.');
process.exitCode = erreurs.length ? 1 : 0;
