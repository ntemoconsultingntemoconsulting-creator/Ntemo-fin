// Parcours pièces jointes des réclamations (SUP-02) : support, EMF après escalade, formats refusés.
// Prérequis : ceux de parcours-registre.mjs (émulateurs avec Storage, données de démonstration).
// À lancer sur des données neuves (parmi les parcours qui modifient les données).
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
const capture = async (page, nom) => page.screenshot({ path: `${OUT}pieces-${String(++etape).padStart(2, '0')}-${nom}.png`, fullPage: true });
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

// Fichiers d'essai, écrits à côté des captures.
const fs = await import('node:fs/promises');
const PDF = `${OUT}releve-mtn.pdf`;
const PNG = `${OUT}capture-ecran.png`;
const SVG = `${OUT}piege.svg`;
await fs.writeFile(PDF, '%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n');
await fs.writeFile(PNG, Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64'));
await fs.writeFile(SVG, '<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>');

const joindre = async (page, ...fichiers) => (await page.$('.redaction input[type=file]')).uploadFile(...fichiers);
/** Chaque lien de pièce jointe du fil répond (le fichier est lisible avec ces droits). */
const liensLisibles = (page) =>
  page.evaluate(async () => {
    const liens = [...document.querySelectorAll('.fil .pieces-jointes a')];
    const codes = await Promise.all(liens.map((a) => fetch(a.href).then((r) => r.status)));
    return { nombre: liens.length, codes };
  });

// ================= Support NTÊMO =================
const s = await nouvellePage();
await connexion(s, 'support@demo.local');
await aller(s, '/admin/reclamations/rec-escaladee');
await texteVisible(s, 'Historique');

// Format refusé avant tout envoi
await joindre(s, SVG);
await texteVisible(s, 'seules les photos (JPEG, PNG, WebP, HEIC) et les PDF sont acceptés');
ok('fichier SVG refusé avant l’envoi, avec un message clair');
await cliquer(s, "//ul[contains(@class,'pieces-a-envoyer')]//button[contains(., 'Retirer')]");

// Réponse au client avec deux pièces
await joindre(s, PDF, PNG);
await texteVisible(s, 'releve-mtn.pdf');
await s.type('#message-reclamation', 'Voici le relevé MTN et la capture de votre écran.');
await capture(s, 'avant-envoi');
await cliquer(s, "//div[contains(@class,'redaction')]//button[normalize-space()='Envoyer']");
await s.waitForFunction(() => document.querySelectorAll('.fil .pieces-jointes a').length >= 2, { timeout: 20000 });
let l = await liensLisibles(s);
if (l.nombre !== 2 || l.codes.some((c) => c !== 200)) throw new Error(`support : ${JSON.stringify(l)}`);
ok('support : message envoyé avec 2 pièces (PDF et photo), liens ouverts avec succès');

// Note interne avec une pièce, sans texte
await cliquer(s, "//label[contains(., 'Note interne')]");
await joindre(s, PDF);
await texteVisible(s, 'releve-mtn.pdf');
await cliquer(s, "//div[contains(@class,'redaction')]//button[normalize-space()='Envoyer']");
await s.waitForFunction(() => document.querySelectorAll('.fil .pieces-jointes a').length >= 3, { timeout: 20000 });
ok('note interne envoyée avec une pièce seule, sans texte');
await capture(s, 'fil-support');

// ================= EMF Démo (réclamation escaladée) =================
const g = await nouvellePage();
await connexion(g, 'gestionnaire@demo.local');
await aller(g, '/emf/reclamations/rec-escaladee');
await texteVisible(g, 'Historique');
await g.waitForFunction(() => document.querySelectorAll('.fil .pieces-jointes a').length >= 3, { timeout: 20000 });
l = await liensLisibles(g);
if (l.codes.some((c) => c !== 200)) throw new Error(`EMF : ${JSON.stringify(l)}`);
ok(`EMF Démo : voit et ouvre les ${l.nombre} pièces, note interne comprise`);
await joindre(g, PNG);
await g.type('#message-reclamation', 'Capture du dossier KYC côté EMF.');
await cliquer(g, "//div[contains(@class,'redaction')]//button[normalize-space()='Envoyer']");
await g.waitForFunction(() => document.querySelectorAll('.fil .pieces-jointes a').length >= 4, { timeout: 20000 });
ok('EMF Démo : répond avec une pièce jointe');
await capture(g, 'fil-emf');

// ================= Téléphone =================
const m = await nouvellePage(390, 844);
await connexion(m, 'support@demo.local');
await aller(m, '/admin/reclamations/rec-escaladee');
await m.waitForFunction(() => document.querySelectorAll('.fil .pieces-jointes a').length >= 4, { timeout: 20000 });
if (await m.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1)) throw new Error('téléphone : défilement horizontal');
ok('téléphone : fil et pièces jointes sans défilement horizontal');
await capture(m, 'mobile');

await browser.close();
console.log(resultats.join('\n'));
if (erreurs.length) {
  console.log('\nErreurs de console :\n' + erreurs.join('\n'));
  process.exit(1);
}
console.log(`\n${resultats.length} vérifications, aucune erreur.`);
