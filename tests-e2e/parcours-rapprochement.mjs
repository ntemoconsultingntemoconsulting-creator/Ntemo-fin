// Parcours étape 9 : rapprochement quotidien (import de relevés, écarts, justification, clôture) et trésorerie.
// Prérequis : ceux de parcours-registre.mjs (émulateurs avec les fonctions, registre de démonstration frais).
import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import puppeteer from 'puppeteer-core';
import { exigerEmulateurs } from './garde.mjs';

const BASE = process.env.BASE_URL ?? 'http://localhost:5173';
await exigerEmulateurs(BASE);
const OUT = new URL('./captures/', import.meta.url).pathname;
const SERVEUR = new URL('../serveur/', import.meta.url).pathname;
mkdirSync(`${OUT}releves`, { recursive: true });
const browser = await puppeteer.launch({ executablePath: process.env.CHROME ?? '/usr/bin/google-chrome', headless: true, args: ['--no-sandbox'] });
const erreurs = [];
const resultats = [];
const ok = (m) => resultats.push(`✔ ${m}`);
let etape = 0;

const jourIlYa = (j) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Brazzaville' }).format(new Date(Date.now() - j * 86_400_000));
const hier = jourIlYa(1);
const j8 = jourIlYa(8);
/** Relevé CSV de démonstration, fabriqué depuis le registre de développement. */
function releve(journee, operateur, ecarts) {
  const csv = execFileSync('node', ['outils/releve-demo.ts', journee, operateur, ...(ecarts ? ['--ecarts'] : [])], { cwd: SERVEUR, encoding: 'utf8' });
  const chemin = `${OUT}releves/${operateur}-${journee}${ecarts ? '-ecarts' : ''}.csv`;
  writeFileSync(chemin, csv);
  return chemin;
}

async function nouvellePage(l = 1280, h = 900) {
  const page = await (await browser.createBrowserContext()).newPage();
  await page.setViewport({ width: l, height: h });
  page.on('console', (m) => m.type() === 'error' && erreurs.push(`[${page.url()}] ${m.text()}`));
  page.on('pageerror', (e) => erreurs.push(String(e)));
  return page;
}
const capture = async (page, nom) => page.screenshot({ path: `${OUT}rapprochement-${String(++etape).padStart(2, '0')}-${nom}.png`, fullPage: true });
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
async function deposer(page, operateur, chemin) {
  const champ = await page.waitForSelector(`input[type=file][aria-label="Relevé ${operateur}"]`);
  await champ.uploadFile(chemin);
}

const g = await nouvellePage();
await connexion(g, 'gestionnaire@demo.local');
await aller(g, '/emf/rapprochement');
await texteVisible(g, 'Rapprochement quotidien');
const tl = await texte(g);
for (const x of ['À rapprocher', '1 écart(s) à justifier', 'Clôturée', 'journée(s) à rapprocher ou à clôturer']) if (!tl.includes(x)) throw new Error(`liste : absent ${x}`);
ok('liste des 30 derniers jours : journées clôturées, journée avec un écart, journées à rapprocher');
await capture(g, 'liste');

// ---- Hier : import d'un relevé MTN comportant deux écarts.
await aller(g, `/emf/rapprochement/journee/${hier}`);
await texteVisible(g, 'Relevé MTN à importer.');
const mauvais = `${OUT}releves/mauvais.csv`;
writeFileSync(mauvais, 'Date;Référence;Type;Montant\nhier;MP1;Remboursement;abc\n');
await deposer(g, 'MTN', mauvais);
await texteVisible(g, 'Fichier refusé');
await texteVisible(g, 'Ligne 2 : date illisible, type « Remboursement » inconnu, montant invalide.');
ok('fichier illisible : refusé avant tout envoi, avec le numéro de ligne et la raison');

await deposer(g, 'MTN', releve(hier, 'MTN', true));
await texteVisible(g, '2 ligne(s) lisible(s)');
await capture(g, 'apercu');
await cliquer(g, '//button[normalize-space()="Importer ce relevé"]');
await texteVisible(g, 'Relevé MTN importé : 2 ligne(s), 2 écart(s) détecté(s).');
await texteVisible(g, 'Écarts (2)');
const te = await texte(g);
if (!te.includes('Montant différent') || !te.includes('Absent du registre') || !te.includes('2 écart(s) à justifier.')) throw new Error('écarts attendus absents');
ok('import : 2 écarts détectés (montant différent de 5 000 FCFA, encaissement absent du registre) ; clôture bloquée');
await capture(g, 'ecarts');

const justifs = await g.$$('.ecart textarea');
await justifs[0].type('trop court');
const desactive = await g.$eval('.ecart .btn-secondaire', (b) => b.disabled);
ok(`justification de moins de 20 caractères : bouton ${desactive ? 'désactivé' : 'ACTIF !'}`);
await justifs[0].type(' : ticket MTN n° 48213, frais de service prélevés à tort, remboursement demandé.');
await cliquer(g, '(//div[contains(@class,"ecart")]//button[normalize-space()="Justifier"])[1]');
await texteVisible(g, 'Écart justifié.');
await g.waitForFunction(() => document.querySelectorAll('.ecart textarea').length === 1);
await (await g.$('.ecart textarea')).type('Encaissement d’un client non inscrit sur NTÊMO, signalé à MTN pour réaffectation.');
await cliquer(g, '//div[contains(@class,"ecart")]//button[normalize-space()="Justifier"]');
await texteVisible(g, 'Clôturer la journée');
ok('les deux écarts justifiés (nom et date conservés) : le formulaire de clôture apparaît');

const champs = await g.$$('.carte input[type=number]');
await champs[0].type('1700000');
await champs[1].type('300000');
await champs[2].type('150000');
await cliquer(g, '//button[normalize-space()="Clôturer la journée"]');
await texteVisible(g, 'Journée clôturée. Taux de couverture');
await texteVisible(g, 'Plus aucune modification n’est possible.');
const fige = await g.$$eval('input[type=file]', (l) => l.length);
ok(`clôture : taux de couverture calculé, journée figée (${fige ? 'IMPORT ENCORE POSSIBLE !' : 'plus d’import ni de justification'})`);
await capture(g, 'cloturee');

// ---- Jour J-8 : l'écart existe, mais une opération attend toujours l'opérateur.
await aller(g, `/emf/rapprochement/journee/${j8}`);
await texteVisible(g, 'encore en attente de l’opérateur');
await texteVisible(g, 'Absent du registre');
ok('journée avec un dépôt bloqué chez l’opérateur : l’écart est visible et la clôture reste impossible tant que l’opération n’est pas résolue');

// ---- Trésorerie.
await aller(g, '/emf/rapprochement?onglet=tresorerie');
await texteVisible(g, 'taux de couverture à la dernière clôture');
await texteVisible(g, 'Taux de couverture à chaque clôture');
const nb = await g.$$eval('.colonne', (c) => c.length);
ok(`trésorerie : couverture à chaque clôture (${nb} journées), soldes du registre`);
await capture(g, 'tresorerie');

// ---- Droits et journal.
const c = await nouvellePage();
await connexion(c, 'conformite@demo.local');
await aller(c, '/emf/rapprochement');
await texteVisible(c, 'Accès réservé');
ok('responsable conformité : accès réservé');

const s = await nouvellePage();
await connexion(s, 'superadmin@demo.local');
await aller(s, '/admin/journal');
await texteVisible(s, 'Rapprochement : journée clôturée');
const tj = await texte(s);
ok(`journal d’audit : ${['relevé importé', 'écart justifié', 'journée clôturée'].filter((x) => tj.includes(`Rapprochement : ${x}`)).length}/3 actions tracées par le serveur`);

const m = await nouvellePage(390, 844);
await connexion(m, 'gestionnaire@demo.local');
await aller(m, `/emf/rapprochement/journee/${hier}`);
await texteVisible(m, 'Journée clôturée');
const debord = await m.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
await capture(m, 'mobile');
ok(`téléphone : ${debord ? 'DÉBORDEMENT horizontal' : 'pas de défilement horizontal'}`);

await browser.close();
console.log(resultats.join('\n'));
console.log(erreurs.length ? `\nErreurs console :\n${[...new Set(erreurs)].join('\n')}` : '\nAucune erreur console.');
process.exitCode = erreurs.length ? 1 : 0;
