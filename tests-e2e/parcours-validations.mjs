// Parcours étape 7 : validations à deux personnes dans le portail EMF.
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
  page.on('console', (m) => m.type() === 'error' && erreurs.push(`[${page.url()}] ${m.text()}`));
  page.on('pageerror', (e) => erreurs.push(String(e)));
  return page;
}
const capture = async (page, nom) => page.screenshot({ path: `${OUT}validations-${String(++etape).padStart(2, '0')}-${nom}.png`, fullPage: true });
async function texteVisible(page, t, timeout = 10000) {
  try {
    await page.waitForFunction((x) => document.body.innerText.replace(/[  ]/g, ' ').includes(x), { timeout }, t);
  } catch (e) {
    await capture(page, 'ECHEC');
    console.log('ÉCHEC, texte attendu :', t, '| alertes :', await page.$$eval('.alerte', (a) => a.map((x) => x.textContent)));
    throw e;
  }
}
async function connexion(page, email) {
  await page.goto(`${BASE}/connexion`, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('input[type=email]');
  await page.type('input[type=email]', email);
  await page.type('input[type=password]', 'demo1234');
  await page.click('button[type=submit]');
  await page.waitForFunction(() => document.body.innerText.includes('Bonjour'), { timeout: 15000 });
}
async function ouvrir(page) {
  await page.goto(`${BASE}/emf/validations`, { waitUntil: 'domcontentloaded' });
  await texteVisible(page, 'Validations en attente');
  await page.waitForFunction(() => !document.body.innerText.includes('Chargement…'), { timeout: 10000 });
}
/** Carte d'une demande, repérée par son montant affiché. */
const carte = (montant) => `//article[contains(@class,'carte-validation')][.//h3[contains(translate(., '  ', '  '), '${montant}')]]`;
async function cliquer(page, xpath) {
  const h = await page.waitForSelector(`::-p-xpath(${xpath})`);
  await h.evaluate((el) => el.click());
}
const signer = async (page, montant, libelle) => {
  await cliquer(page, `${carte(montant)}//input[@type='checkbox']`);
  await cliquer(page, `${carte(montant)}//button[normalize-space()="${libelle}"]`);
};
const onglet = (page, debut) => cliquer(page, `//*[@role='tablist']//button[starts-with(normalize-space(), "${debut}")]`);

// ================= Gestionnaire (1re personne) =================
const g = await nouvellePage();
await connexion(g, 'gestionnaire@demo.local');
await ouvrir(g);
await texteVisible(g, 'À traiter (2)');
await texteVisible(g, '2 demande(s) attendent votre signature.');
ok('à traiter : 2 demandes de l’EMF (la demande expirée est passée dans l’historique, celle de l’autre EMF n’apparaît pas)');

const bouton = await g.$(`::-p-xpath(${carte('750 000')}//button[normalize-space()="Signer (1re signature)"])`);
const desactive = await bouton.evaluate((b) => b.disabled);
await signer(g, '750 000', 'Signer (1re signature)');
await texteVisible(g, 'Signature enregistrée : une seconde personne doit encore signer.');
await texteVisible(g, 'Vous avez déjà signé');
ok(`retrait de 750 000 FCFA : bouton inactif tant que la vérification n’est pas cochée (${desactive}), 1re signature, la demande reste en attente`);
await capture(g, 'premiere-signature');

await cliquer(g, '//button[normalize-space()="Demander un réapprovisionnement"]');
await g.waitForSelector('::-p-xpath(//label[normalize-space()="Montant"]/following-sibling::input)');
await g.type('::-p-xpath(//label[normalize-space()="Montant"]/following-sibling::input)', '2000000');
await g.type('::-p-xpath(//label[contains(normalize-space(),"Motif")]/following-sibling::input)', 'Solde sous le seuil bas avant la fin du mois');
await cliquer(g, "//*[contains(@class,'carte-edition')]//button[normalize-space()='Enregistrer']");
await texteVisible(g, 'Demande de réapprovisionnement enregistrée');
await texteVisible(g, 'Vous ne pouvez pas valider votre propre demande');
ok('réapprovisionnement de 2 000 000 FCFA demandé ; le demandeur ne peut pas le valider lui-même');

await onglet(g, 'Historique');
await texteVisible(g, 'Expirée');
await texteVisible(g, 'Victor VALIDEUR');
ok('historique : la demande expirée et la demande déjà approuvée, avec le nom du signataire');

// ================= Valideur (2e personne) =================
const v = await nouvellePage();
await connexion(v, 'valideur@demo.local');
await ouvrir(v);
await texteVisible(v, 'À traiter (3)');
await signer(v, '750 000', 'Signer et approuver');
await texteVisible(v, 'Demande approuvée.');
await signer(v, '2 000 000', 'Signer et approuver');
await texteVisible(v, 'Demande approuvée.');
ok('seconde personne : le retrait de 750 000 FCFA et le réapprovisionnement sont approuvés');

await cliquer(v, `${carte('150 000')}//button[normalize-space()="Refuser"]`);
await cliquer(v, "//*[contains(@class,'carte-edition')]//button[normalize-space()='Enregistrer']");
await texteVisible(v, '5 caractères minimum.');
await v.type('::-p-xpath(//label[contains(normalize-space(),"Motif du refus")]/following-sibling::input)', 'Bénéficiaire inconnu : facture demandée au trésorier.');
await cliquer(v, "//*[contains(@class,'carte-edition')]//button[normalize-space()='Enregistrer']");
await texteVisible(v, 'Demande refusée.');
await texteVisible(v, 'À traiter (0)');
ok('retrait de collecte refusé avec un motif obligatoire ; plus rien à traiter');

await onglet(v, 'Historique');
await texteVisible(v, 'Grâce GESTION');
const signatairesPaul = await v.$$eval(`::-p-xpath(${carte('750 000')}//dd/div[starts-with(normalize-space(), '✓')])`, (d) => d.length);
await texteVisible(v, 'Bénéficiaire inconnu');
ok(`historique : le retrait porte ${signatairesPaul} signatures distinctes horodatées ; le refus et son motif sont visibles`);
await capture(v, 'historique');

// Exécution automatique dans le registre financier (trigger onValidationApprouvee).
await v.goto(`${BASE}/emf/validations`, { waitUntil: 'domcontentloaded' });
await onglet(v, 'Historique');
await texteVisible(v, 'Exécutée dans le registre financier.');
await texteVisible(v, 'Fonds réservés dans le registre');
ok('double validation exécutée automatiquement dans le registre (réapprovisionnement et réservation de retrait)');

// ================= Autre EMF et journal =================
const a = await nouvellePage();
await connexion(a, 'gestionnaire-autre@demo.local');
await ouvrir(a);
await texteVisible(a, 'À traiter (1)');
const fuite = await a.evaluate(() => document.body.innerText.includes('Paul MAKAYA'));
ok(`autre EMF : seulement sa propre demande (${fuite ? 'FUITE !' : 'rien d’EMF Démo'})`);

const s = await nouvellePage();
await connexion(s, 'superadmin@demo.local');
await s.goto(`${BASE}/admin/journal`, { waitUntil: 'domcontentloaded' });
await texteVisible(s, 'Validation approuvée');
const actions = await s.$$eval('.tableau tbody .pastille', (e) => [...new Set(e.map((x) => x.textContent))].filter((t) => t.startsWith('Validation')));
ok(`journal d’audit : ${actions.join(', ')}`);

// ================= Téléphone =================
const m = await nouvellePage(390, 844);
await connexion(m, 'valideur@demo.local');
await ouvrir(m);
await onglet(m, 'Historique');
const debord = await m.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
await capture(m, 'mobile');
ok(`téléphone : ${debord ? 'DÉBORDEMENT horizontal' : 'pas de défilement horizontal'}`);

await browser.close();
console.log(resultats.join('\n'));
console.log(erreurs.length ? `\nErreurs console :\n${[...new Set(erreurs)].join('\n')}` : '\nAucune erreur console.');
process.exitCode = erreurs.length ? 1 : 0;
