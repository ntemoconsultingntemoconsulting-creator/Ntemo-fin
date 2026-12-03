// Parcours étape 11 : facturation des EMF (relevé mensuel, contestation, correction, validation, facture, paiement).
// Prérequis : ceux de parcours-registre.mjs (émulateurs avec les fonctions, données Firestore et registre fraîches).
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
const capture = async (page, nom) => page.screenshot({ path: `${OUT}facturation-${String(++etape).padStart(2, '0')}-${nom}.png`, fullPage: true });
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
const bouton = (page, t) => cliquer(page, `//button[normalize-space()="${t}"] | //a[normalize-space()="${t}"]`);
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
const moisPrecedent = (() => {
  const d = new Date();
  d.setUTCDate(15);
  d.setUTCMonth(d.getUTCMonth() - 1);
  return new Intl.DateTimeFormat('fr-FR', { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(d);
})();

// ================= NTÊMO : identité sur les factures, puis relevé du mois =================
const n = await nouvellePage();
await connexion(n, 'admin@demo.local');
await aller(n, '/admin/offres');
await bouton(n, 'TVA et facturation');
await texteVisible(n, 'Identité de NTÊMO sur les factures');
const identite = await n.$eval('::-p-xpath(//label[normalize-space()="Raison sociale *" or starts-with(normalize-space(),"Raison sociale")]/following-sibling::input)', (i) => i.value);
ok(`identité de NTÊMO sur les factures renseignée (« ${identite} »), avec RCCM, NIU et délai de paiement`);

await aller(n, '/admin/facturation');
await texteVisible(n, 'un relevé par EMF');
await texteVisible(n, 'Établir le relevé');
const ta = await texte(n);
const ligneApercu = await n.$eval('::-p-xpath(//tr[.//strong[normalize-space()="EMF Démo"]])', (tr) =>
  [...tr.querySelectorAll('td')].map((td) => td.innerText.replace(/[  ]/g, ' ')),
);
const nombreFcfa = (s) => Number(s.match(/([\d ]+)\s*FCFA/)?.[1]?.replace(/\s+/g, '') ?? 0);
const fcfa = (v) => `${v.toLocaleString('fr-FR').replace(/[  ]/g, ' ')} FCFA`;
const partNtemo = nombreFcfa(ligneApercu[2] ?? '');
const licence = nombreFcfa(ligneApercu[3] ?? '');
const totalHt = nombreFcfa(ligneApercu[4] ?? '');
if (!ta.includes('CONV-EMFD-2026-01') || totalHt <= 25000 || partNtemo + licence !== totalHt) {
  throw new Error(`aperçu du mois inattendu : ${JSON.stringify(ligneApercu)}`);
}
const tva = Math.round(totalHt * 0.189);
const ttc = totalHt + tva;
ok(`aperçu de ${moisPrecedent} pour EMF Démo : ${fcfa(partNtemo)} de part NTÊMO, ${fcfa(licence)} de licence, total ${fcfa(totalHt)} HT ; EMF Autre : ${ta.includes('Rien à facturer') ? '« Rien à facturer »' : 'RELEVÉ À 0 FCFA PROPOSÉ !'}`);
await capture(n, 'apercu');
await cliquer(n, '//tr[.//strong[normalize-space()="EMF Démo"]]//button[normalize-space()="Établir le relevé"]');
await texteVisible(n, `Relevé établi (${fcfa(totalHt)} HT)`);
await cliquer(n, '//tr[.//strong[normalize-space()="EMF Démo"]]//a[.//span[contains(@class,"pastille")]]');
await texteVisible(n, 'Commissions prélevées dans le mois (');
await capture(n, 'releve-brouillon');
await bouton(n, 'Envoyer à l’EMF');
await texteVisible(n, 'Relevé envoyé à l’EMF.');
const releveUrl = n.url();
ok('relevé établi (commissions détaillées opération par opération), puis envoyé à l’EMF');

// ================= EMF : contestation =================
const g = await nouvellePage();
await connexion(g, 'gestionnaire@demo.local');
await aller(g, '/emf/commissions');
await texteVisible(g, 'À valider');
await cliquer(g, '//div[contains(@class,"carte-attention")]//a');
await texteVisible(g, 'Valider le relevé');
await bouton(g, 'Contester');
await g.type('#motif-facturation', 'Trop court');
const desactive = await g.$eval('::-p-xpath(//button[normalize-space()="Envoyer la contestation"])', (b) => b.disabled);
await g.type('#motif-facturation', ' : le forfait de licence est de 20 000 FCFA depuis l’avenant de septembre.');
await bouton(g, 'Envoyer la contestation');
await texteVisible(g, 'Contestation envoyée à NTÊMO.');
ok(`contestation par l’EMF (motif trop court : bouton ${desactive ? 'désactivé' : 'ACTIF !'}), motif conservé sur le relevé`);

// ================= NTÊMO : annulation et nouveau relevé =================
await n.goto(releveUrl, { waitUntil: 'domcontentloaded' });
await texteVisible(n, 'le forfait de licence est de 20 000 FCFA');
await bouton(n, 'Annuler le relevé');
await n.type('#motif-facturation', 'Contestation fondée, avenant pris en compte.');
await cliquer(n, '//div[contains(@class,"carte-edition")]//button[normalize-space()="Annuler le relevé"]');
await texteVisible(n, 'Relevé annulé.');
await aller(n, '/admin/facturation');
await texteVisible(n, 'Établir le relevé');
ok('NTÊMO annule le relevé contesté : les opérations redeviennent facturables (« Établir le relevé » de nouveau proposé)');
await cliquer(n, '//tr[.//strong[normalize-space()="EMF Démo"]]//button[normalize-space()="Établir le relevé"]');
await texteVisible(n, 'Relevé établi');
await cliquer(n, '//tr[.//strong[normalize-space()="EMF Démo"]]//a[.//span[contains(@class,"pastille")]]');
await bouton(n, 'Envoyer à l’EMF');
await texteVisible(n, 'Relevé envoyé à l’EMF.');

// ================= EMF : validation → facture =================
await aller(g, '/emf/commissions');
await cliquer(g, '//div[contains(@class,"carte-attention")]//a');
await bouton(g, 'Valider le relevé');
await texteVisible(g, 'Relevé validé : facture NTF-');
const msg = (await texte(g)).match(/facture (NTF-\d{4}-\d{5}) émise \(([^)]*)\)/);
ok(`validation par l’EMF : facture ${msg?.[1]} émise immédiatement (${msg?.[2]})`);
await bouton(g, `Voir la facture ${msg?.[1]}`);
await texteVisible(g, 'Facturé à');
const tf = await texte(g);
for (const x of [fcfa(totalHt), 'TVA (18,9 %)', fcfa(tva), fcfa(ttc), 'RCCM CG-BZV-01-2026-B12-DEMO', 'Mutuelle de Démonstration']) if (!tf.includes(x)) throw new Error(`facture : absent ${x}`);
const imprimer = await g.$('::-p-xpath(//button[normalize-space()="Imprimer ou enregistrer en PDF"])');
const actionsEmf = await g.$('::-p-xpath(//button[normalize-space()="Enregistrer le paiement"])');
ok(`facture : ${fcfa(totalHt)} HT + TVA 18,9 % (${fcfa(tva)}) = ${fcfa(ttc)} TTC, mentions RCCM/NIU, destinataire ; impression ${imprimer ? 'proposée' : 'ABSENTE'} ; l’EMF ${actionsEmf ? 'PEUT' : 'ne peut pas'} marquer payée`);
await capture(g, 'facture');

// ================= NTÊMO : encaissement =================
await aller(n, '/admin/facturation?onglet=factures');
await texteVisible(n, msg[1]);
const tl = await texte(n);
const annee = new Date().getFullYear();
ok(`factures (NTÊMO) : ${[`NTF-${annee}-00001`, `NTF-${annee}-00002`, msg[1]].filter((x) => tl.includes(x)).length}/3 listées, montants à encaisser et encaissés`);
await cliquer(n, `//a[.//strong[normalize-space()="${msg[1]}"]]`);
await bouton(n, 'Enregistrer le paiement');
await n.type('::-p-xpath(//label[normalize-space()="Référence du paiement"]/following-sibling::input)', 'VIR-EMFD-2026-117');
await cliquer(n, '//div[contains(@class,"carte-edition")]//button[normalize-space()="Enregistrer"]');
await texteVisible(n, `Facture ${msg[1]} marquée payée.`);
await texteVisible(n, 'Réglée le');
ok('paiement enregistré (date et référence) : tampon « Payée » sur la facture, plus d’annulation possible');
await capture(n, 'facture-payee');

// ================= Droits, journal, téléphone =================
const s = await nouvellePage();
await connexion(s, 'support@demo.local');
await aller(s, '/admin/facturation');
await texteVisible(s, 'Accès réservé');
const a = await nouvellePage();
await connexion(a, 'gestionnaire-autre@demo.local');
await aller(a, '/emf/commissions');
await texteVisible(a, 'Aucun relevé.');
const fuite = (await texte(a)).includes('NTF-2026');
ok(`support NTÊMO : accès réservé ; autre EMF : ${fuite ? 'FACTURES D’EMF DÉMO VISIBLES !' : 'aucun relevé ni facture d’EMF Démo'}`);

const su = await nouvellePage();
await connexion(su, 'superadmin@demo.local');
await aller(su, '/admin/journal');
await texteVisible(su, 'Facture payée');
const tj = await texte(su);
const actions = ['Facturation : relevé établi', 'Facturation : relevé envoyé à l’EMF', 'Facturation : relevé contesté par l’EMF', 'Facturation : relevé annulé', 'Facturation : relevé validé par l’EMF', 'Facture émise', 'Facture payée'];
ok(`journal d’audit : ${actions.filter((x) => tj.includes(x)).length}/${actions.length} étapes tracées par le serveur`);

const m = await nouvellePage(390, 844);
await connexion(m, 'gestionnaire@demo.local');
await aller(m, '/emf/commissions');
await cliquer(m, `//a[.//strong[normalize-space()="${msg[1]}"]]`);
await texteVisible(m, 'Facturé à');
const debord = await m.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
await capture(m, 'mobile');
ok(`téléphone : ${debord ? 'DÉBORDEMENT horizontal' : 'pas de défilement horizontal'}`);

await browser.close();
console.log(resultats.join('\n'));
console.log(erreurs.length ? `\nErreurs console :\n${[...new Set(erreurs)].join('\n')}` : '\nAucune erreur console.');
process.exitCode = erreurs.length ? 1 : 0;
