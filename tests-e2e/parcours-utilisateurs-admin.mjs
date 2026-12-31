// Parcours : « Comptes utilisateurs » (administration NTÊMO) : tous les inscrits de l'application,
// avec leur établissement ; lecture seule. Accès : super-administrateur, administrateur, support.
// Prérequis : émulateurs, seed-emulateur.mjs et seed-clients-emulateur.mjs, site en dev:emulateurs.
import puppeteer from 'puppeteer-core';
import { exigerEmulateurs } from './garde.mjs';

const BASE = process.env.BASE_URL ?? 'http://localhost:5173';
await exigerEmulateurs(BASE);
const OUT = new URL('./captures/', import.meta.url).pathname;
const browser = await puppeteer.launch({ executablePath: process.env.CHROME ?? '/usr/bin/google-chrome', headless: true, args: ['--no-sandbox'] });
const erreurs = [];
const ok = (m) => console.log(`✔ ${m}`);
const texte = (page) => page.evaluate(() => document.body.innerText.replace(/[\u202f\u00a0]/g, ' '));
const attendre = (page, t) => page.waitForFunction((x) => document.body.innerText.replace(/[\u202f\u00a0]/g, ' ').includes(x), { timeout: 15000 }, t);

async function connexion(email) {
  const page = await (await browser.createBrowserContext()).newPage();
  await page.setViewport({ width: 1366, height: 900 });
  page.on('console', (m) => m.type() === 'error' && erreurs.push(`[${email}] ${m.text()}`));
  page.on('pageerror', (e) => erreurs.push(String(e)));
  await page.goto(`${BASE}/connexion`, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('input[type=email]');
  await page.type('input[type=email]', email);
  await page.type('input[type=password]', 'demo1234');
  await page.click('button[type=submit]');
  await page.waitForFunction(() => document.body.innerText.includes('Bonjour'), { timeout: 15000 });
  return page;
}

try {
  const admin = await connexion('admin@demo.local');
  await admin.goto(`${BASE}/admin/utilisateurs`, { waitUntil: 'domcontentloaded' });
  await attendre(admin, 'Comptes utilisateurs');
  await admin.waitForSelector('.tableau tbody tr .cellule-personne', { timeout: 15000 });
  const lignes = await admin.$$eval('.tableau tbody tr .cellule-personne', (l) => l.length);
  if (lignes < 1) throw new Error('aucun utilisateur listé');
  const t = await texte(admin);
  for (const x of ['Inscrits', 'Identité vérifiée', 'Sans établissement', 'Tous les établissements']) if (!t.toLowerCase().includes(x.toLowerCase())) throw new Error(`absent : ${x}`);
  ok(`administrateur : ${lignes} comptes sur la première page, chiffres et filtres`);
  await admin.screenshot({ path: `${OUT}utilisateurs-admin-1-liste.png`, fullPage: true });

  // Filtre par établissement (le premier de la liste), puis recherche sans résultat.
  const emf = await admin.$eval('select[aria-label="Établissement"] option:nth-child(2)', (o) => o.value);
  await admin.select('select[aria-label="Établissement"]', emf);
  await admin.waitForFunction(() => !document.querySelector('.tableau .vide') || document.body.innerText.includes('Aucun compte'));
  ok(`filtre par établissement (${emf})`);
  await admin.select('select[aria-label="Établissement"]', '');
  await admin.type('.champ-recherche input', 'zzzz-personne');
  await attendre(admin, 'Aucun compte ne correspond aux filtres.');
  ok('recherche sans résultat expliquée');
  await admin.click('.champ-recherche input', { clickCount: 3 });
  await admin.keyboard.press('Backspace');
  await admin.waitForSelector('.tableau tbody tr .cellule-personne');
  await admin.$$eval('.tableau tbody tr button', (b) => b.find((x) => x.textContent?.includes('Détails'))?.click());
  await attendre(admin, 'Numéro confirmé par l’EMF');
  ok('fiche détaillée (lecture seule)');
  await admin.screenshot({ path: `${OUT}utilisateurs-admin-2-details.png`, fullPage: true });

  const support = await connexion('support@demo.local');
  await support.goto(`${BASE}/admin/utilisateurs`, { waitUntil: 'domcontentloaded' });
  await support.waitForSelector('.tableau tbody tr .cellule-personne', { timeout: 15000 });
  ok('support : liste des comptes accessible');

  const commercial = await connexion('commercial@demo.local');
  await commercial.goto(`${BASE}/admin/utilisateurs`, { waitUntil: 'domcontentloaded' });
  await new Promise((r) => setTimeout(r, 2500));
  if (await commercial.$('.tableau tbody tr .cellule-personne')) throw new Error('le commercial voit la liste des comptes');
  ok('commercial : liste des comptes refusée');

  if (erreurs.length) throw new Error(`erreurs console :\n${erreurs.join('\n')}`);
} finally {
  await browser.close();
}
