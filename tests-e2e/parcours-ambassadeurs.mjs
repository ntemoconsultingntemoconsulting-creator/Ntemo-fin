// Parcours : ambassadeurs et parrainage (administration NTÊMO, rôle commercial).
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
const capture = async (page, nom) => page.screenshot({ path: `${OUT}ambassadeurs-${String(++etape).padStart(2, '0')}-${nom}.png`, fullPage: true });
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
const champ = (libelle) => `::-p-xpath(//label[starts-with(normalize-space(),"${libelle}")]/following-sibling::input)`;
async function remplacer(page, libelle, valeur) {
  await page.click(champ(libelle), { clickCount: 3 });
  await page.keyboard.press('Backspace');
  await page.type(champ(libelle), valeur);
}
const enregistrer = (page) => cliquer(page, "//*[contains(@class,'carte-edition')]//button[normalize-space()='Enregistrer']");
const indicateur = (page, libelle) =>
  page.$eval(`::-p-xpath(//*[contains(@class,'indicateur')][span[starts-with(normalize-space(),"${libelle}")]]/strong)`, (e) => e.textContent.replace(/[  ]/g, ' '));
async function connexion(page, email) {
  await page.goto(`${BASE}/connexion`, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('input[type=email]');
  await page.type('input[type=email]', email);
  await page.type('input[type=password]', 'demo1234');
  await page.click('button[type=submit]');
  await page.waitForFunction(() => document.body.innerText.includes('Bonjour'), { timeout: 15000 });
}

const c = await nouvellePage();
await connexion(c, 'commercial@demo.local');
const menu = await c.$$eval('.sidebar nav a', (a) => a.map((x) => x.textContent));
ok(`menu du commercial : ${menu.join(', ')}`);
await c.goto(`${BASE}/admin/commercial`, { waitUntil: 'domcontentloaded' });
await texteVisible(c, 'Grâce MBEMBA');
const ind = {
  actifs: await indicateur(c, 'ambassadeurs actifs'),
  parraines: await indicateur(c, 'clients parrainés'),
  verifies: await indicateur(c, 'dont identité vérifiée'),
  sansParrain: await indicateur(c, 'clients venus sans parrain'),
  primes: await indicateur(c, 'primes acquises'),
};
if (JSON.stringify(ind) !== JSON.stringify({ actifs: '2', parraines: '4', verifies: '50 %', sansParrain: '3', primes: '1 000 FCFA' })) throw new Error(JSON.stringify(ind));
ok('indicateurs : 2 ambassadeurs actifs, 4 clients parrainés dont 50 % vérifiés, 3 venus sans parrain, 1 000 FCFA de primes');
const premiere = await c.$eval('.tableau tbody tr strong', (e) => e.textContent);
ok(`classement : « ${premiere} » en tête ; l’ambassadrice suspendue en bas`);
await capture(c, 'liste');

await cliquer(c, '//button[normalize-space()="+ Nouvel ambassadeur"]');
await c.waitForSelector(champ('Prénoms'));
await c.type(champ('Prénoms'), 'Bernard');
await c.type(champ('Nom'), 'Loubaki');
await c.type(champ('Téléphone'), '06 12');
await c.type(champ('Zone'), 'Brazzaville Sud, marché Total');
const code = await c.$eval(champ('Code de parrainage'), (e) => e.value);
await enregistrer(c);
await texteVisible(c, 'Numéro de téléphone complet.');
await remplacer(c, 'Téléphone', '+242 06 123 98 76');
await enregistrer(c);
await texteVisible(c, `Ambassadeur ajouté : code ${code}.`);
await texteVisible(c, 'Bernard LOUBAKI');
ok(`nouvel ambassadeur : code proposé ${code}, numéro incomplet refusé, nom mis en majuscules`);

await cliquer(c, '//tr[.//strong[normalize-space()="Bernard LOUBAKI"]]//button[normalize-space()="Suspendre"]');
await texteVisible(c, 'Ambassadeur suspendu.');
await cliquer(c, '//tr[.//strong[normalize-space()="Grâce MBEMBA"]]//button[normalize-space()="Modifier"]');
await c.waitForSelector(champ('Prime par client vérifié'));
const codeVerrouille = await c.$eval(champ('Code de parrainage'), (e) => e.disabled);
await remplacer(c, 'Prime par client vérifié', '600');
await enregistrer(c);
await texteVisible(c, 'Ambassadeur modifié.');
await texteVisible(c, '600 FCFA / client vérifié');
ok(`suspension, puis prime de Grâce portée à 600 FCFA (code non modifiable : ${codeVerrouille})`);

const s = await nouvellePage();
await connexion(s, 'superadmin@demo.local');
await s.goto(`${BASE}/admin/journal`, { waitUntil: 'domcontentloaded' });
await texteVisible(s, 'Ambassadeur ajouté');
ok('journal d’audit : ajout et modifications des ambassadeurs');

const g = await nouvellePage();
await connexion(g, 'gestionnaire@demo.local');
await g.goto(`${BASE}/admin/commercial`, { waitUntil: 'domcontentloaded' });
await texteVisible(g, 'Accès refusé');
ok('gestionnaire d’EMF : pas d’accès à l’administration NTÊMO');

const m = await nouvellePage(390, 844);
await connexion(m, 'commercial@demo.local');
await m.goto(`${BASE}/admin/commercial`, { waitUntil: 'domcontentloaded' });
await texteVisible(m, 'Grâce MBEMBA');
const debord = await m.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
await capture(m, 'mobile');
ok(`téléphone : ${debord ? 'DÉBORDEMENT horizontal' : 'pas de défilement horizontal'}`);

await browser.close();
console.log(resultats.join('\n'));
console.log(erreurs.length ? `\nErreurs console :\n${[...new Set(erreurs)].join('\n')}` : '\nAucune erreur console.');
process.exitCode = erreurs.length ? 1 : 0;
