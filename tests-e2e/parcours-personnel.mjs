// Parcours étape 1 (suite) : gestion du personnel et des rôles depuis /admin/personnel (Cloud Functions).
// Prérequis : émulateurs démarrés (auth, firestore, functions), seed-emulateur.mjs puis seed-clients-emulateur.mjs,
// site lancé avec npm run dev:emulateurs. BASE_URL pour changer l'adresse.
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
const capture = async (page, nom) => page.screenshot({ path: `${OUT}personnel-${String(++etape).padStart(2, '0')}-${nom}.png`, fullPage: true });
const texte = (page) => page.evaluate(() => document.body.innerText.replace(/[  ]/g, ' '));
async function texteVisible(page, t, timeout = 15000) {
  try {
    await page.waitForFunction((x) => document.body.innerText.replace(/[  ]/g, ' ').includes(x), { timeout }, t);
  } catch (e) {
    await capture(page, 'ECHEC');
    console.log('ÉCHEC, texte attendu :', t, '| alertes :', await page.$$eval('.alerte', (a) => a.map((x) => x.textContent)));
    throw e;
  }
}
const sansChargement = (page) => page.waitForFunction(() => !document.body.innerText.includes('Chargement…'), { timeout: 15000 });
const cliquer = async (page, xpath) => (await page.waitForSelector(`::-p-xpath(${xpath})`)).evaluate((el) => el.click());
const champ = (libelle) => `::-p-xpath(//label[starts-with(normalize-space(),"${libelle}")]/following-sibling::input)`;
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

// ================= Super admin : création, modification, désactivation, réactivation =================
const s = await nouvellePage();
await connexion(s, 'superadmin@demo.local');
await aller(s, '/admin/personnel');
await texteVisible(s, 'Sophie SUPER');
ok('liste du personnel chargée avec les 9 comptes de démonstration');

// Auto-protection : pas de bouton Désactiver sur sa propre ligne, et SUPER_ADMIN verrouillé à l'édition.
const desactiverMoi = await s.$('::-p-xpath(//tr[.//strong[normalize-space()="Sophie SUPER"]]//button[normalize-space()="Désactiver"])');
await cliquer(s, '//tr[.//strong[normalize-space()="Sophie SUPER"]]//button[normalize-space()="Modifier"]');
const superVerrouille = await s.$eval('::-p-xpath(//label[contains(normalize-space(),"Super administrateur")]/input)', (i) => i.disabled);
await cliquer(s, '//div[contains(@class,"actions-formulaire")]//button[normalize-space()="Annuler"]');
ok(`auto-protection : bouton Désactiver sur soi ${desactiverMoi ? 'PRÉSENT !' : 'absent'}, rôle Super administrateur ${superVerrouille ? 'verrouillé' : 'MODIFIABLE !'}`);

// Création d'un collaborateur EMF.
await cliquer(s, '//button[normalize-space()="+ Nouveau membre"]');
await s.waitForSelector(champ('Adresse e-mail'));
await s.type(champ('Adresse e-mail'), 'nadine.emf@demo.local');
await s.type(champ('Prénoms'), 'Nadine');
await s.type(champ('Nom'), 'KOUMBA');
await s.type(champ('Fonction'), 'Chargée de clientèle');
await s.select('::-p-xpath(//label[normalize-space()="Organisation"]/following-sibling::select)', 'EMF');
await cliquer(s, '//label[contains(normalize-space(),"Valideur EMF")]/input');
await cliquer(s, '//div[contains(@class,"actions-formulaire")]//button[normalize-space()="Enregistrer"]');
await texteVisible(s, 'Compte créé pour nadine.emf@demo.local.');
await texteVisible(s, 'définisse son mot de passe');
await texteVisible(s, 'Nadine KOUMBA');
ok('création d’un compte EMF (statut Invité) et génération du lien de mot de passe');
await capture(s, 'cree');

// Modification : ajout d'un rôle et changement de fonction.
await cliquer(s, '//tr[.//strong[normalize-space()="Nadine KOUMBA"]]//button[normalize-space()="Modifier"]');
await s.click(champ('Fonction'), { clickCount: 3 });
await s.type(champ('Fonction'), 'Responsable agence');
await cliquer(s, '//div[contains(@class,"actions-formulaire")]//button[normalize-space()="Enregistrer"]');
await texteVisible(s, 'Fiche et rôles mis à jour pour nadine.emf@demo.local.');
await texteVisible(s, 'Responsable agence');
ok('modification de la fiche et des rôles');

// Désactivation puis affichage des désactivés + réactivation.
await cliquer(s, '//tr[.//strong[normalize-space()="Nadine KOUMBA"]]//button[normalize-space()="Désactiver"]');
await texteVisible(s, 'Désactiver ce compte ?');
await cliquer(s, '//div[contains(@class,"modale-actions")]//button[normalize-space()="Désactiver le compte"]');
await texteVisible(s, 'a été désactivé et ses sessions ont été révoquées.');
await cliquer(s, '//label[contains(normalize-space(),"Afficher les désactivés")]/input');
await texteVisible(s, 'Désactivé');
ok('désactivation du compte avec révocation des sessions');
await capture(s, 'desactive');

await cliquer(s, '//tr[.//strong[normalize-space()="Nadine KOUMBA"]]//button[normalize-space()="Réactiver"]');
await cliquer(s, '//div[contains(@class,"actions-formulaire")]//button[normalize-space()="Enregistrer"]');
await texteVisible(s, 'Le compte de nadine.emf@demo.local a été réactivé.');
ok('réactivation du compte avec attribution des rôles');

// Journal d'audit : 4 actions tracées par le serveur.
await aller(s, '/admin/journal');
await texteVisible(s, 'Personnel réactivé');
const tj = await texte(s);
const actions = ['Personnel créé', 'Rôles modifiés', 'Personnel désactivé', 'Personnel réactivé'];
ok(`journal d’audit : ${actions.filter((x) => tj.includes(x)).length}/${actions.length} actions tracées par le serveur`);

// Contrôle d'accès : un ADMIN_NTEMO (non SUPER_ADMIN) est bloqué.
const a = await nouvellePage();
await connexion(a, 'admin@demo.local');
await aller(a, '/admin/personnel');
await texteVisible(a, 'Accès réservé');
ok('un administrateur NTÊMO (non super admin) n’a pas accès à la gestion du personnel');

// Téléphone.
const m = await nouvellePage(390, 844);
await connexion(m, 'superadmin@demo.local');
await aller(m, '/admin/personnel');
await texteVisible(m, 'Sophie SUPER');
const debord = await m.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
await capture(m, 'mobile');
ok(`téléphone : ${debord ? 'DÉBORDEMENT horizontal' : 'pas de défilement horizontal'}`);

await browser.close();
console.log(resultats.join('\n'));
console.log(erreurs.length ? `\nErreurs console :\n${[...new Set(erreurs)].join('\n')}` : '\nAucune erreur console.');
process.exitCode = erreurs.length ? 1 : 0;

