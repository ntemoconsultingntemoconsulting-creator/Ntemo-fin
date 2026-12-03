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
/** Ouvre un onglet du tableau de bord et rend son texte une fois les données arrivées. */
async function onglet(page, libelle) {
  await page.evaluate((l) => [...document.querySelectorAll('[role=tab]')].find((b) => b.textContent === l).click(), libelle);
  await page.waitForFunction((l) => document.querySelector('[role=tab][aria-selected=true]')?.textContent === l, {}, libelle);
  await page.waitForFunction(() => !document.body.innerText.includes('Chargement…'), { timeout: 15000 });
  return texte(page);
}
// Comparaison sans tenir compte des majuscules : les libellés suivent le design, pas le contenu.
function verifier(contenu, attendus, ou) {
  for (const attendu of attendus) if (!contenu.toLowerCase().includes(attendu.toLowerCase())) throw new Error(`absent de « ${ou} » : ${attendu}`);
}
const t = await texte(s);
verifier(t, ['clients inscrits', 'clients actifs ce mois', 'revenus NTÊMO facturés', 'Encours clients', '2 846 900 FCFA', 'Argent déposé et retiré par mois', 'Inscriptions par semaine'], 'Vue d’ensemble');
await s.screenshot({ path: `${OUT}tableau-01-superadmin.png`, fullPage: true });
verifier(await onglet(s, 'Partenaires'), ['Par EMF partenaire', 'Signatures', 'Meilleurs ambassadeurs'], 'Partenaires');
const ordreEmf = await s.$$eval('.tableau-emf tbody .cellule-personne', (l) => l.map((x) => x.lastElementChild.textContent));
if (ordreEmf[0] !== 'EMF Démo') throw new Error(`EMF non triés par encours : ${ordreEmf}`);
verifier(await onglet(s, 'Activité'), ['Dernières opérations', 'Dernières réclamations', 'mobile money', 'rapprochements', 'à encaisser', 'identité vérifiée', 'réclamations < 48 h', 'taux de défaut tontines', 'collectes'], 'Activité');
verifier(await onglet(s, 'Statistiques'), ['Argent déposé et retiré par mois', 'Cotisations par mois', 'Revenus NTÊMO facturés par mois', 'Inscriptions par semaine', 'Clients par niveau', 'Clients actifs par mois', 'Réclamations par motif'], 'Statistiques');
ok('super admin : quatre onglets, indicateurs du registre (encours EMF Démo 2 846 900 FCFA), EMF triés par encours');
const nbLignes = await s.$$eval('.ligne-serie', (l) => l.length);
if (nbLignes !== 2) throw new Error(`courbes attendues : 2, trouvées : ${nbLignes}`);
await s.evaluate(() => document.querySelector('.lignes .colonne:last-of-type').focus());
const bulleLigne = await s.$eval('.infobulle-lignes', (b) => b.textContent);
if (!/Dépôts/.test(bulleLigne) || !/Retraits/.test(bulleLigne)) throw new Error('détail de la courbe incomplet');
ok('courbes : dépôts et retraits, détail des deux séries au clavier');
const nbColonnes = await s.$$eval('figure.graphique', (f) => f.find((x) => x.innerText.includes('Inscriptions par semaine'))?.querySelectorAll('.colonne').length ?? 0);
const nbBarres = await s.$$eval('.barre-ligne', (c) => c.length);
ok(`graphiques : ${nbColonnes} semaines, ${nbBarres} barres de répartition`);
await s.evaluate(() => [...document.querySelectorAll('figure.graphique')].find((f) => f.innerText.includes('Inscriptions par semaine')).querySelector('.colonne:last-child').focus());
const bulle = await s.$eval('.infobulle', (b) => b.textContent).catch(() => null);
if (!bulle?.includes('Semaine du')) throw new Error('infobulle absente au clavier');
ok(`détail au clavier : « ${bulle} »`);
ok(t.includes('À surveiller aujourd’hui') ? 'encadré « À surveiller aujourd’hui » présent' : 'aucun point d’attention (rien en retard)');
await s.screenshot({ path: `${OUT}tableau-01-statistiques.png`, fullPage: true });

// Commercial : il ne lit ni les réclamations ni les validations ; ces sections disparaissent sans erreur.
const c = await nouvellePage();
await tableau(c, 'commercial@demo.local');
const ongletsCommercial = await c.$$eval('[role=tab]', (l) => l.map((x) => x.textContent));
if (ongletsCommercial.some((o) => /Activité|Modules/.test(o))) throw new Error(`onglets de trop pour le commercial : ${ongletsCommercial}`);
let tc = '';
for (const o of ongletsCommercial) tc += await onglet(c, o);
if (/réclamations/i.test(tc) || /validations en attente|signatures/i.test(tc) || /Encours clients|Argent déposé/i.test(tc)) throw new Error('commercial : données réservées visibles');
if (!tc.includes('Total des clients inscrits')) throw new Error('commercial : courbe du total des clients absente');
ok(`commercial : ${ongletsCommercial.length} onglets, sans réclamations, validations ni montants`);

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
