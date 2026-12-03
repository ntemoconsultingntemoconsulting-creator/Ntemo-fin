// Parcours : tableau de bord du portail EMF, selon le rôle (gestionnaire, valideur, conformité).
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

async function nouvellePage(l = 1280, h = 900) {
  const page = await (await browser.createBrowserContext()).newPage();
  await page.setViewport({ width: l, height: h });
  page.on('console', (m) => m.type() === 'error' && erreurs.push(`[${page.url()}] ${m.text()}`));
  page.on('pageerror', (e) => erreurs.push(String(e)));
  return page;
}
const texte = (page) => page.evaluate(() => document.body.innerText.replace(/[  ]/g, ' '));
async function tableau(page, email) {
  await page.goto(`${BASE}/connexion`, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('input[type=email]');
  await page.type('input[type=email]', email);
  await page.type('input[type=password]', 'demo1234');
  await page.click('button[type=submit]');
  await page.waitForFunction(() => document.body.innerText.includes('Portail '), { timeout: 15000 });
  await page.waitForFunction(() => !document.body.innerText.includes('Chargement…'), { timeout: 15000 });
  return texte(page);
}
const attendre = (t, liste) => {
  for (const x of liste) if (!t.includes(x)) throw new Error(`absent : ${x}`);
};
const absent = (t, liste) => liste.filter((x) => t.includes(x));

// Gestionnaire (aussi valideur) : tout son périmètre, sauf l'anti-blanchiment.
const g = await nouvellePage();
await tableau(g, 'gestionnaire@demo.local');
await g.waitForFunction(() => document.body.innerText.includes('encours dû aux clients'), { timeout: 15000 });
const tg = await texte(g);
attendre(tg, ['Portail EMF Démo', 'À traiter aujourd’hui', 'd’identité à vérifier', 'par NTÊMO', 'clients ·', 'identité vérifiée', 'taux de défaut', 'Inscriptions par semaine', 'Encours et opérations', '2 846 900 FCFA']);
const fuite = absent(tg, ['anti-blanchiment', 'Albert']);
ok(`gestionnaire : dossiers à vérifier, réclamations escaladées, signatures, tontines, graphiques ; anti-blanchiment ${fuite.length ? `VISIBLE (${fuite}) !` : 'invisible'}`);
const lignes = await g.$$eval('.carte-attention li', (l) => l.map((x) => x.innerText));
ok(`à traiter : ${lignes.join(' | ')}`);
await g.screenshot({ path: `${OUT}tableau-emf-01-gestionnaire.png`, fullPage: true });
await g.click('::-p-xpath(//a[contains(., "d’identité à vérifier")])');
await g.waitForFunction(() => location.pathname === '/emf/clients');
ok('le lien des dossiers mène à « Clients et KYC »');

// Valideur seul : uniquement les signatures.
const v = await nouvellePage();
const tv = await tableau(v, 'valideur@demo.local');
attendre(tv, ['en attente de signature']);
ok(`valideur : signatures seulement (clients ${tv.includes('identité vérifiée') ? 'VISIBLES !' : 'masqués'}, tontines ${tv.includes('taux de défaut') ? 'VISIBLES !' : 'masquées'})`);

// Conformité : alertes, clients, réclamations ; ni tontines ni signatures.
const c = await nouvellePage();
const tc = await tableau(c, 'conformite@demo.local');
attendre(tc, ['anti-blanchiment ouverte', 'en charge']);
ok(`conformité : alertes anti-blanchiment visibles ; tontines ${tc.includes('taux de défaut') ? 'VISIBLES !' : 'masquées'}, encours ${tc.includes('Encours et opérations') ? 'VISIBLE !' : 'masqué'}`);
await c.screenshot({ path: `${OUT}tableau-emf-02-conformite.png`, fullPage: true });

// Autre EMF : ne voit que ses propres données.
const a = await nouvellePage();
const ta = await tableau(a, 'gestionnaire-autre@demo.local');
ok(`autre EMF : ${ta.includes('Portail EMF Autre') ? 'son propre portail' : 'MAUVAIS PORTAIL'}, ${ta.includes('Tontine Famille') ? 'DONNÉES D’EMF DÉMO !' : 'aucune donnée d’EMF Démo'}`);

// Téléphone
const m = await nouvellePage(390, 844);
await tableau(m, 'gestionnaire@demo.local');
const debord = await m.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
await m.screenshot({ path: `${OUT}tableau-emf-03-mobile.png`, fullPage: true });
ok(`téléphone : ${debord ? 'DÉBORDEMENT horizontal' : 'pas de défilement horizontal'}`);

await browser.close();
console.log(resultats.join('\n'));
console.log(erreurs.length ? `\nErreurs console :\n${[...new Set(erreurs)].join('\n')}` : '\nAucune erreur console.');
process.exitCode = erreurs.length ? 1 : 0;
