// Parcours étape 10 : conformité anti-blanchiment (alertes, classement, déclaration, règles).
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
const capture = async (page, nom) => page.screenshot({ path: `${OUT}conformite-${String(++etape).padStart(2, '0')}-${nom}.png`, fullPage: true });
const texte = (page) => page.evaluate(() => document.body.innerText.replace(/[  ]/g, ' '));
async function texteVisible(page, t, timeout = 10000) {
  try {
    await page.waitForFunction((x) => document.body.innerText.replace(/[  ]/g, ' ').includes(x), { timeout }, t);
  } catch (e) {
    await capture(page, 'ECHEC');
    console.log('ÉCHEC, texte attendu :', t, '| alertes :', await page.$$eval('.alerte', (a) => a.map((x) => x.textContent)));
    throw e;
  }
}
async function cliquer(page, xpath) {
  const h = await page.waitForSelector(`::-p-xpath(${xpath})`);
  await h.evaluate((el) => el.click());
}
const bouton = (page, t) => cliquer(page, `//button[normalize-space()="${t}"] | //a[normalize-space()="${t}"]`);
const enregistrer = (page) => cliquer(page, "//*[contains(@class,'carte-edition')]//button[normalize-space()='Enregistrer']");
async function connexion(page, email) {
  await page.goto(`${BASE}/connexion`, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('input[type=email]');
  await page.type('input[type=email]', email);
  await page.type('input[type=password]', 'demo1234');
  await page.click('button[type=submit]');
  await page.waitForFunction(() => document.body.innerText.includes('Bonjour'), { timeout: 15000 });
}
async function accueil(page) {
  await page.goto(`${BASE}/emf/conformite`, { waitUntil: 'domcontentloaded' });
  await texteVisible(page, 'Conformité anti-blanchiment');
  await page.waitForFunction(() => !document.body.innerText.includes('Chargement…'), { timeout: 10000 });
}
async function ouvrirAlerte(page, client, regle) {
  await accueil(page);
  await cliquer(page, `//tr[td[normalize-space()="${client}"]]//a[.//strong[normalize-space()="${regle}"]]`);
  await texteVisible(page, 'Pourquoi cette alerte');
}

// ================= Responsable conformité =================
const c = await nouvellePage();
await connexion(c, 'conformite@demo.local');
await accueil(c);
await texteVisible(c, 'Alertes à traiter (4)');
await texteVisible(c, 'Confidentiel.');
const liste = await texte(c);
if (liste.includes('Albert') || liste.includes('Grâce NKOUKA')) throw new Error('alerte inattendue (autre EMF ou opérations ordinaires)');
ok('4 alertes produites par le moteur (fractionnement, aller-retour, montant élevé, tiers multiples) ; aucune pour les opérations ordinaires ni pour l’autre EMF ; bandeau de confidentialité');
await capture(c, 'liste');

// Montant élevé de Paul : analyse puis classement sans suite.
await ouvrirAlerte(c, 'Paul MAKAYA', 'Montant élevé');
await bouton(c, 'Prendre en charge l’analyse');
await texteVisible(c, 'Alerte prise en charge.');
await bouton(c, 'Ajouter une note');
await c.type('#texte-conformite', 'Client entrepreneur : facture de vente de matériel présentée en agence.');
await enregistrer(c);
await texteVisible(c, 'Note ajoutée.');
await bouton(c, 'Classer sans suite');
await c.type('#texte-conformite', 'RAS');
await enregistrer(c);
await texteVisible(c, '20 caractères minimum.');
await c.$eval('#texte-conformite', (t) => t.select());
await c.type('#texte-conformite', 'Vente de matériel justifiée par facture n° F-2026-118, cohérente avec l’activité déclarée.');
await enregistrer(c);
await texteVisible(c, 'Alerte classée sans suite.');
await texteVisible(c, 'Alertes à traiter (3)');
ok('montant élevé : prise en charge, note, classement refusé sans motif détaillé puis accepté');

// Fractionnement de Pierre : déclaration de soupçon.
await ouvrirAlerte(c, 'Pierre NGOMA', 'Fractionnement');
await bouton(c, 'Prendre en charge l’analyse');
await texteVisible(c, 'Alerte prise en charge.');
await bouton(c, 'Déclarer à l’ANIF');
const prerempli = await c.$eval('#texte-conformite', (t) => t.value);
if (!prerempli.includes('Opérations concernées') || !prerempli.includes('900')) throw new Error('exposé des faits non prérempli');
await c.type('#texte-conformite', 'Trois numéros d’origine différents, aucune activité déclarée justifiant ces montants (étudiant).');
await capture(c, 'declaration');
await enregistrer(c);
await texteVisible(c, 'Déclaration de soupçon rédigée');
await texteVisible(c, '1 déclaration(s) rédigée(s) à transmettre à l’ANIF.');
ok('fractionnement : exposé des faits prérempli avec les opérations, déclaration rédigée, alerte clôturée');

await bouton(c, 'Déclarations de soupçon (1)');
await bouton(c, 'Marquer comme transmise');
await c.type('::-p-xpath(//label[contains(normalize-space(),"Référence ANIF")]/following-sibling::input)', 'ANIF-2026-0042');
await enregistrer(c);
await texteVisible(c, 'Déclaration transmise (référence ANIF ANIF-2026-0042).');
await texteVisible(c, 'Transmise');
ok('déclaration marquée comme transmise avec la référence ANIF (puis figée)');

// Paramètres
await bouton(c, 'Règles de détection');
await c.waitForSelector('::-p-xpath(//fieldset[legend[normalize-space()="Montant élevé"]]//input[@type="number"])');
const seuil = '::-p-xpath(//fieldset[legend[normalize-space()="Montant élevé"]]//input[@type="number"])';
await c.click(seuil, { clickCount: 3 });
await c.keyboard.press('Backspace');
await c.type(seuil, '3000000');
await bouton(c, 'Enregistrer les règles');
await texteVisible(c, 'Règles de détection enregistrées.');
ok('règles de détection : seuil du montant élevé porté à 3 000 000 FCFA par la conformité de l’EMF');
await capture(c, 'regles');

await bouton(c, 'Analyser les opérations');
await texteVisible(c, 'Analyse terminée :');
ok('analyse anti-blanchiment côté serveur déclenchée à la demande sur le registre financier');

// ================= Confidentialité =================
const g = await nouvellePage();
await connexion(g, 'gestionnaire@demo.local');
const menu = await texte(g);
await g.goto(`${BASE}/emf/conformite`, { waitUntil: 'domcontentloaded' });
await texteVisible(g, 'Accès réservé');
const fuiteG = (await texte(g)).includes('Pierre NGOMA');
ok(`gestionnaire de l’EMF : pas d’entrée de menu (${menu.includes('Alertes anti-blanchiment') ? 'PRÉSENTE !' : 'absente'}), accès réservé par l’adresse, aucune donnée (${fuiteG ? 'FUITE !' : 'rien'})`);

const s = await nouvellePage();
await connexion(s, 'superadmin@demo.local');
await s.goto(`${BASE}/admin/journal`, { waitUntil: 'domcontentloaded' });
await texteVisible(s, 'Règles anti-blanchiment modifiées');
const journal = await texte(s);
const fuiteJ = ['Déclaration', 'Fractionnement', 'Pierre NGOMA', 'ANIF'].filter((m) => journal.includes(m));
ok(`journal général (lisible par NTÊMO) : la modification des règles y figure, mais aucune trace des alertes ni des déclarations (${fuiteJ.length ? `FUITE : ${fuiteJ}` : 'aucune'})`);

const a = await nouvellePage();
await connexion(a, 'gestionnaire-autre@demo.local');
await a.goto(`${BASE}/emf/conformite`, { waitUntil: 'domcontentloaded' });
await texteVisible(a, 'Accès réservé');
ok('autre EMF (sans rôle conformité) : accès réservé');

// ================= Téléphone =================
const m = await nouvellePage(390, 844);
await connexion(m, 'conformite@demo.local');
await ouvrirAlerte(m, 'Sarah LOEMBA', 'Aller-retour');
const debord = await m.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
await capture(m, 'mobile');
ok(`téléphone : ${debord ? 'DÉBORDEMENT horizontal' : 'pas de défilement horizontal'}`);

await browser.close();
console.log(resultats.join('\n'));
console.log(erreurs.length ? `\nErreurs console :\n${[...new Set(erreurs)].join('\n')}` : '\nAucune erreur console.');
process.exitCode = erreurs.length ? 1 : 0;
