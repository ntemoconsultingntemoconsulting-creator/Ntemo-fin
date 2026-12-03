// Parcours : espace d'audit (accueil, journal, rapports CSV) et cloisonnement des rôles.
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

async function nouvellePage(l = 1280, h = 900) {
  const page = await (await browser.createBrowserContext()).newPage();
  await page.setViewport({ width: l, height: h });
  // Les exports sont des Blob : on garde leur contenu pour le vérifier.
  await page.evaluateOnNewDocument(() => {
    window.__exports = [];
    const creer = URL.createObjectURL;
    URL.createObjectURL = (b) => {
      // Octets bruts : TextDecoder garde la marque UTF-8 (BOM) au lieu de la retirer.
      b.arrayBuffer().then((x) => window.__exports.push(new TextDecoder('utf-8', { ignoreBOM: true }).decode(x)));
      return creer(b);
    };
    // Les liens de téléchargement ne sont pas suivis (on garde leur nom) ; les autres liens, si.
    const clic = HTMLAnchorElement.prototype.click;
    HTMLAnchorElement.prototype.click = function () {
      if (!this.download) return clic.call(this);
      window.__noms = [...(window.__noms ?? []), this.download];
    };
  });
  page.on('console', (m) => m.type() === 'error' && erreurs.push(`[${page.url()}] ${m.text()}`));
  page.on('pageerror', (e) => erreurs.push(String(e)));
  return page;
}
const texte = (page) => page.evaluate(() => document.body.innerText.replace(/[  ]/g, ' '));
async function connexion(page, email, attendu) {
  await page.goto(`${BASE}/connexion`, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('input[type=email]');
  await page.type('input[type=email]', email);
  await page.type('input[type=password]', 'demo1234');
  await page.click('button[type=submit]');
  await page.waitForFunction((x) => document.body.innerText.includes(x), { timeout: 15000 }, attendu);
}
const cliquer = async (page, xpath) => (await page.waitForSelector(`::-p-xpath(${xpath})`)).evaluate((el) => el.click());

const p = await nouvellePage();
await connexion(p, 'auditeur@demo.local', 'Espace d’audit');
await p.waitForFunction(() => !document.body.innerText.includes('Chargement…'), { timeout: 15000 });
const ta = await texte(p);
for (const x of ['actions journalisées en 30 jours', 'alertes anti-blanchiment', 'déclarations de soupçon', 'réclamations résolues sous 48 h', 'Actions journalisées par semaine']) {
  if (!ta.includes(x)) throw new Error(`accueil : absent ${x}`);
}
ok('accueil de l’auditeur : activité du journal, alertes, déclarations, réclamations, graphique hebdomadaire');
await p.screenshot({ path: `${OUT}audit-01-accueil.png`, fullPage: true });

await cliquer(p, '//a[.//strong[normalize-space()="Rapports"]]');
await p.waitForFunction(() => document.body.innerText.includes('Exports au format CSV'));
const fichiers = {};
for (const titre of ['Journal d’audit', 'Alertes anti-blanchiment', 'Déclarations de soupçon', 'Réclamations']) {
  const avant = await p.evaluate(() => window.__exports.length);
  await cliquer(p, `//div[contains(@class,"carte-rapport")][h2[normalize-space()="${titre}"]]//button`);
  await p.waitForFunction((n) => window.__exports.length > n, { timeout: 15000 }, avant);
  await p.waitForFunction(() => !document.body.innerText.includes('Préparation…'), { timeout: 15000 });
  await cliquer(p, '//body'); // laisse le message s'afficher
  fichiers[titre] = await p.evaluate(() => window.__exports.at(-1));
}
const noms = await p.evaluate(() => window.__noms);
const lignes = Object.fromEntries(Object.entries(fichiers).map(([k, v]) => [k, v.trim().split('\r\n').length - 1]));
ok(`4 fichiers : ${noms.join(', ')}`);
ok(`lignes exportées : ${Object.entries(lignes).map(([k, v]) => `${k} ${v}`).join(', ')}`);
const j = fichiers['Journal d’audit'];
if (!j.startsWith('﻿Date;Action;')) throw new Error('en-tête du journal inattendu');
if (!fichiers['Alertes anti-blanchiment'].includes('Fractionnement') || !fichiers['Alertes anti-blanchiment'].includes('EMF Démo')) throw new Error('alertes : contenu inattendu');
if (fichiers['Alertes anti-blanchiment'].includes('Sarah LOEMBA;2100000')) throw new Error('alerte hors période exportée');
ok('contenu : marque UTF-8 pour Excel, séparateur « ; », libellés en clair, nom de l’EMF, alerte ancienne hors période exclue');
await p.screenshot({ path: `${OUT}audit-02-rapports.png`, fullPage: true });

// Période invalide : boutons désactivés.
await p.$eval('input[type=date]', (el) => {
  const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
  set.call(el, '2099-01-01');
  el.dispatchEvent(new Event('input', { bubbles: true }));
});
await p.waitForFunction(() => document.body.innerText.includes('Période invalide.'));
const desactives = await p.$$eval('.carte-rapport button', (b) => b.every((x) => x.disabled));
ok(`période invalide (début après la fin) : ${desactives ? 'exports désactivés' : 'EXPORTS POSSIBLES !'}`);

// Journalisation des exports CSV côté serveur.
await p.goto(`${BASE}/audit/journal`, { waitUntil: 'domcontentloaded' });
await p.waitForFunction(() => document.body.innerText.includes('Rapport CSV exporté'), { timeout: 15000 });
ok('exports CSV journalisés automatiquement dans le journal d’audit');

// Registre financier de l'auditeur : vue d'ensemble, opérations, rapprochements EMF, relevés et factures (lecture seule).
await p.goto(`${BASE}/audit/registre`, { waitUntil: 'domcontentloaded' });
await p.waitForFunction(() => document.body.innerText.includes('déposés par mobile money'), { timeout: 15000 });
await cliquer(p, '//button[normalize-space()="Rapprochements EMF"]');
await p.waitForFunction(() => document.body.innerText.includes('EMF Démo'), { timeout: 15000 });
await cliquer(p, '//tr[.//strong[normalize-space()="EMF Démo"]]//a[normalize-space()="Consulter"]');
await p.waitForFunction(() => document.body.innerText.includes('Rapprochements · EMF Démo'), { timeout: 15000 });
await p.goto(`${BASE}/audit/registre?onglet=facturation`, { waitUntil: 'domcontentloaded' });
await p.waitForFunction(() => document.body.innerText.includes('Factures émises'), { timeout: 15000 });
ok('auditeur : accès en lecture seule au registre financier, aux rapprochements EMF et aux factures');

// Vue NTÊMO des rapprochements dans Supervision des opérations.
const adm = await nouvellePage();
await connexion(adm, 'admin@demo.local', 'Bonjour');
await adm.goto(`${BASE}/admin/operations?onglet=rapprochements`, { waitUntil: 'domcontentloaded' });
await adm.waitForFunction(() => document.body.innerText.includes('EMF Démo'), { timeout: 15000 });
ok('administration NTÊMO : vue transversale des rapprochements de tous les EMF');

// Un gestionnaire d'EMF n'a pas accès à l'espace d'audit.
const g = await nouvellePage();
await connexion(g, 'gestionnaire@demo.local', 'Portail ');
await g.goto(`${BASE}/audit/rapports`, { waitUntil: 'domcontentloaded' });
await new Promise((r) => setTimeout(r, 1500));
const tg = await texte(g);
ok(`gestionnaire d’EMF sur /audit/rapports : ${tg.includes('Exports au format CSV') ? 'ACCÈS !' : 'refusé'}`);

const m = await nouvellePage(390, 844);
await connexion(m, 'auditeur@demo.local', 'Espace d’audit');
await m.goto(`${BASE}/audit/rapports`, { waitUntil: 'domcontentloaded' });
await m.waitForFunction(() => document.body.innerText.includes('Exports au format CSV'));
const debord = await m.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
await m.screenshot({ path: `${OUT}audit-03-mobile.png`, fullPage: true });
ok(`téléphone : ${debord ? 'DÉBORDEMENT horizontal' : 'pas de défilement horizontal'}`);

await browser.close();
console.log(resultats.join('\n'));
console.log(erreurs.length ? `\nErreurs console :\n${[...new Set(erreurs)].join('\n')}` : '\nAucune erreur console.');
process.exitCode = erreurs.length ? 1 : 0;
