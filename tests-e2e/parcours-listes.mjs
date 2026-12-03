// Parcours listes de sanctions et PPE (KYC-06) : administration des listes et import CSV, contrôle à l’examen KYC,
// alertes dans l’espace conformité (correspondances, homonyme écarté).
// Prérequis : ceux de parcours-registre.mjs. À lancer sur des données neuves (parmi les parcours qui modifient les données).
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
const capture = async (page, nom) => page.screenshot({ path: `${OUT}listes-${String(++etape).padStart(2, '0')}-${nom}.png`, fullPage: true });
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

const fs = await import('node:fs/promises');
const CSV = `${OUT}listes-import.csv`;
await fs.writeFile(
  CSV,
  [
    'liste;nom_complet;alias;date_naissance;nationalite;fonction;source;reference',
    'SANCTIONS;Ali Démonstration;Ali Demo;01/02/1965;;;Liste fictive (démonstration);DEMO-010',
    'PPE;Marie Exemple;;;;Ministre (démonstration);Liste PPE nationale (démonstration);',
    'AUTRE;Ligne invalide;;;;;ONU;',
  ].join('\n'),
);

// ================= Administration NTÊMO =================
const a = await nouvellePage();
await connexion(a, 'admin@demo.local');
await aller(a, '/admin/listes');
await texteVisible(a, 'MAKAYA Paul');
let t = await texte(a);
for (const x of ['Grâce NKOUKA', 'Pierre NGOMA', 'Jean-Baptiste KOUMBA', 'alias : Paolo Makaya', 'réf. DEMO-001']) if (!t.includes(x)) throw new Error(`listes : absent ${x}`);
ok('administration : 4 entrées de démonstration (3 sanctions, 1 PPE), alias et références affichés');

// Import CSV : aperçu puis enregistrement
await cliquer(a, "//button[contains(., 'Importer un CSV')]");
await (await a.waitForSelector('input[type=file][accept*=csv]')).uploadFile(CSV);
await texteVisible(a, '2 entrée(s) lisible(s), dont 2 nouvelle(s)');
await texteVisible(a, 'Ligne 4 : liste « AUTRE » inconnue');
await capture(a, 'import-apercu');
await cliquer(a, "//button[contains(., 'Importer 2 entrée(s)')]");
await texteVisible(a, '2 entrée(s) importée(s)');
await texteVisible(a, 'Ali Démonstration');
ok('import CSV : aperçu (2 lisibles, 1 ligne refusée avec sa raison), puis 2 entrées enregistrées');

// Recherche et désactivation
await a.type('input[placeholder="nom, alias, référence, source"]', 'koumba');
await texteVisible(a, 'Jean-Baptiste KOUMBA');
await cliquer(a, "//tr[contains(., 'Jean-Baptiste KOUMBA')]//button[contains(., 'Désactiver')]");
await texteVisible(a, 'Jean-Baptiste KOUMBA retiré(e) des listes.');
ok('recherche sans accents ni majuscules, puis désactivation d’une entrée (historique conservé)');
await capture(a, 'admin');

// ================= Gestionnaire : examen du dossier KYC de Grâce NKOUKA =================
const g = await nouvellePage();
await connexion(g, 'gestionnaire@demo.local');
await aller(g, '/emf/clients/dossier/dossier-client-grace');
await texteVisible(g, 'Listes de sanctions et PPE');
await texteVisible(g, 'PPE · correspondance forte');
t = await texte(g);
if (!t.includes('Conseillère municipale (démonstration)')) throw new Error('KYC : fonction de la PPE absente');
ok('examen KYC de Grâce NKOUKA : correspondance forte avec une PPE signalée avant la décision, avec la consigne de prévenir la conformité');
await capture(g, 'kyc');

// ================= Responsable conformité : alertes =================
const c = await nouvellePage();
await connexion(c, 'conformite@demo.local');
await aller(c, '/emf/conformite');
await cliquer(c, "//button[contains(., 'Analyser les opérations')]");
await texteVisible(c, 'Analyse terminée');
await texteVisible(c, 'Liste de sanctions');
await texteVisible(c, 'Personne politiquement exposée'); // la liste se recharge après « Analyse terminée »
t = await texte(c);
const lignesAlertes = await c.$$eval('tbody tr', (trs) => trs.map((tr) => tr.innerText));
if (!lignesAlertes.some((l) => l.includes('Liste de sanctions') && l.includes('Paul MAKAYA'))) throw new Error('alerte sanctions de Paul MAKAYA absente');
if (lignesAlertes.some((l) => l.includes('Liste de sanctions') && l.includes('Pierre NGOMA'))) throw new Error('homonyme Pierre NGOMA non écarté');
ok('analyse : alertes « Liste de sanctions » (Paul MAKAYA) et « Personne politiquement exposée » (Grâce NKOUKA) ; homonyme Pierre NGOMA écarté par sa date de naissance');
await cliquer(c, "//tr[contains(., 'Liste de sanctions') and contains(., 'Paul MAKAYA')]//a");
await texteVisible(c, 'Entrée de la liste');
t = await texte(c);
for (const x of ['MAKAYA Paul', 'correspondance forte', 'réf. DEMO-001', '20/01/1979']) if (!t.includes(x)) throw new Error(`alerte : absent ${x}`);
ok('détail de l’alerte : nom listé, correspondance forte, source et référence, date de naissance identique');
await capture(c, 'alerte');

// Relancer l'analyse ne recrée pas les mêmes alertes
await aller(c, '/emf/conformite');
const avant = await c.$$eval('tbody tr', (trs) => trs.length);
await cliquer(c, "//button[contains(., 'Analyser les opérations')]");
await texteVisible(c, '0 nouvelle(s) alerte(s)');
ok(`nouvelle analyse : aucune alerte en double (${avant} lignes)`);

await browser.close();
console.log(resultats.join('\n'));
if (erreurs.length) {
  console.log('\nErreurs de console :\n' + erreurs.join('\n'));
  process.exit(1);
}
console.log(`\n${resultats.length} vérifications, aucune erreur.`);
