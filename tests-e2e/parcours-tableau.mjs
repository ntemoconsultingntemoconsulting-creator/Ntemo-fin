// Parcours : tableau de bord NTÊMO (page d'accueil de l'administration).
// Prérequis : émulateurs démarrés, seed-emulateur.mjs puis seed-clients-emulateur.mjs exécutés,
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

async function nouvellePage(l = 1280, h = 900, sombre = false) {
  const page = await (await browser.createBrowserContext()).newPage();
  await page.setViewport({ width: l, height: h });
  if (sombre) await page.emulateMediaFeatures([{ name: 'prefers-color-scheme', value: 'dark' }]);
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
  await page.waitForFunction(() => document.body.innerText.includes('Tableau de bord de la plateforme'), { timeout: 15000 });
  await page.waitForFunction(() => !document.body.innerText.includes('Chargement…'), { timeout: 15000 });
}

// Super admin : tout est visible.
const s = await nouvellePage();
await tableau(s, 'superadmin@demo.local');
// Les chiffres financiers viennent du registre (Cloud Functions), chargés à part.
await s.waitForFunction(() => document.body.innerText.includes('clients actifs ce mois'), { timeout: 15000 });
const t = await texte(s);
// Comparaison sans tenir compte des majuscules : les libellés suivent le design, pas le contenu.
for (const attendu of ['clients inscrits', 'identité vérifiée', 'EMF partenaires', 'réclamations < 48 h', 'taux de défaut tontines', 'Inscriptions par semaine', 'Clients par niveau', 'Par EMF partenaire', 'Indicateurs financiers ·', 'clients actifs ce mois', 'revenus NTÊMO facturés', 'Clients actifs par mois', 'Argent déposé par mois', 'Encours clients', '2 846 900 FCFA']) {
  if (!t.toLowerCase().includes(attendu.toLowerCase())) throw new Error(`absent du tableau de bord : ${attendu}`);
}
ok('super admin : indicateurs clés, graphiques, tableau par EMF et indicateurs financiers du registre (encours EMF Démo 2 846 900 FCFA, actifs et dépôts par mois)');
const nbColonnes = await s.$$eval('figure.graphique', (f) => f.find((x) => x.innerText.includes('Inscriptions par semaine'))?.querySelectorAll('.colonne').length ?? 0);
const nbBarres = await s.$$eval('.barre-ligne', (c) => c.length);
ok(`graphiques : ${nbColonnes} semaines, ${nbBarres} niveaux de vérification`);
await s.focus('.colonne:last-child');
const bulle = await s.$eval('.infobulle', (b) => b.textContent).catch(() => null);
if (!bulle?.includes('Semaine du')) throw new Error('infobulle absente au clavier');
ok(`détail au clavier : « ${bulle} »`);
ok(t.includes('À surveiller aujourd’hui') ? 'encadré « À surveiller aujourd’hui » présent' : 'aucun point d’attention (rien en retard)');
await s.screenshot({ path: `${OUT}tableau-01-superadmin.png`, fullPage: true });

// Commercial : il ne lit ni les réclamations ni les validations ; ces sections disparaissent sans erreur.
const c = await nouvellePage();
await tableau(c, 'commercial@demo.local');
const tc = await texte(c);
ok(`commercial : réclamations ${tc.toLowerCase().includes('réclamations < 48 h') ? 'VISIBLES !' : 'masquées'}, validations ${tc.includes('Validations en attente') ? 'VISIBLES !' : 'masquées'}`);

// Sombre et téléphone.
const d = await nouvellePage(1280, 900, true);
await tableau(d, 'superadmin@demo.local');
await d.screenshot({ path: `${OUT}tableau-02-sombre.png`, fullPage: true });
const m = await nouvellePage(390, 844);
await tableau(m, 'superadmin@demo.local');
const debord = await m.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
await m.screenshot({ path: `${OUT}tableau-03-mobile.png`, fullPage: true });
ok(`téléphone : ${debord ? 'DÉBORDEMENT horizontal' : 'pas de défilement horizontal'}`);

await browser.close();
console.log(resultats.join('\n'));
console.log(erreurs.length ? `\nErreurs console :\n${[...new Set(erreurs)].join('\n')}` : '\nAucune erreur console.');
process.exitCode = erreurs.length ? 1 : 0;
