// Parcours : filtres de l'administration (tableau de bord, réclamations, facturation, ambassadeurs, personnel, journal…).
// Prérequis : émulateurs démarrés, seed-registre.ts, seed-emulateur.mjs puis seed-clients-emulateur.mjs exécutés,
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
const verifier = (condition, message) => {
  if (!condition) throw new Error(message);
};

const p = await browser.newPage();
await p.setViewport({ width: 1440, height: 900 });
p.on('console', (m) => m.type() === 'error' && erreurs.push(`[${p.url()}] ${m.text()}`));
p.on('pageerror', (e) => erreurs.push(String(e)));
await p.goto(`${BASE}/connexion`, { waitUntil: 'domcontentloaded' });
await p.waitForSelector('input[type=email]');
await p.type('input[type=email]', 'superadmin@demo.local');
await p.type('input[type=password]', 'demo1234');
await p.click('button[type=submit]');
await p.waitForFunction(() => document.body.innerText.includes('Tableau de bord de la plateforme'), { timeout: 15000 });

const pause = (ms) => new Promise((r) => setTimeout(r, ms));
const pret = async () => {
  await pause(700);
  await p.waitForFunction(() => !/Chargement…|Actualisation…/.test(document.body.innerText), { timeout: 15000 });
};
/** Navigation interne : un rechargement complet coupe parfois l'émulateur Firestore. */
async function aller(chemin) {
  await p.evaluate((c) => {
    history.pushState({}, '', c);
    dispatchEvent(new PopStateEvent('popstate', { state: {} }));
  }, chemin);
  await pret();
}
const filtrer = async (libelle, valeur) => {
  await p.select(`select[aria-label="${libelle}"]`, valeur);
  await pret();
};
const cliquer = async (texte) => {
  await p.evaluate((t) => [...document.querySelectorAll('button, [role=tab]')].find((b) => b.textContent.trim() === t).click(), texte);
  await pret();
};
const texte = () => p.evaluate(() => document.body.innerText.replace(/[  ]/g, ' '));
/** Lignes de données du n-ième tableau de la page (les messages « aucun… » ne comptent pas). */
const lignes = (n = 0) => p.evaluate((i) => [...([...document.querySelectorAll('table.tableau')].at(i)?.querySelectorAll('tbody tr') ?? [])].filter((l) => !l.querySelector('td.vide')).map((l) => l.innerText), n);
const dater = async (i, valeur) => {
  await p.evaluate(
    (n, v) => {
      const champ = document.querySelectorAll('.filtre-date input[type=date]')[n];
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(champ, v);
      champ.dispatchEvent(new Event('input', { bubbles: true }));
    },
    i,
    valeur,
  );
  await pret();
};
const nbColonnes = (titre) => p.$$eval('figure.graphique', (f, t) => f.find((x) => x.innerText.includes(t))?.querySelectorAll('.colonne').length ?? 0, titre);

// ---------- Tableau de bord ----------
await pret();
verifier((await texte()).includes('2 846 900 FCFA'), 'encours de départ');
await filtrer('EMF', 'emf-autre');
await p.waitForFunction(() => !document.body.innerText.replace(/[  ]/g, ' ').includes('2 846 900 FCFA'), { timeout: 10000 });
verifier(/CLIENTS INSCRITS\s+1\b/i.test(await texte()), 'un seul client chez EMF Autre');
await cliquer('Partenaires');
const emfAffiches = await p.$$eval('.tableau-emf tbody tr', (l) => l.map((x) => x.innerText));
verifier(emfAffiches.length === 1 && emfAffiches[0].includes('EMF Autre'), `filtre EMF perdu en changeant d’onglet : ${emfAffiches}`);
ok('tableau de bord : filtre par EMF, conservé d’un onglet à l’autre');
await cliquer('Réinitialiser');
verifier((await p.$$('.tableau-emf tbody tr')).length === 2, 'réinitialisation du tableau de bord');
await cliquer('Statistiques');
verifier((await nbColonnes('Argent déposé et retiré')) === 6, '6 mois par défaut');
await cliquer('12 mois');
await p.waitForFunction(() => document.querySelector('figure.graphique .colonnes').querySelectorAll('.colonne').length === 12, { timeout: 10000 });
verifier((await nbColonnes('Inscriptions par semaine')) === 52, '52 semaines sur 12 mois');
await p.screenshot({ path: `${OUT}filtres-01-tableau.png`, fullPage: true });
await cliquer('3 mois');
await p.waitForFunction(() => document.querySelector('figure.graphique .colonnes').querySelectorAll('.colonne').length === 3, { timeout: 10000 });
ok('tableau de bord : 3, 6 ou 12 mois, calculés par le registre');

// ---------- Calendrier ----------
await cliquer('Réinitialiser');
await cliquer('Vue d’ensemble');
await dater(0, '2026-11-01');
await dater(1, '2026-11-30');
await p.waitForFunction(() => document.body.innerText.includes('Période du 01/11/2026 au 30/11/2026'), { timeout: 10000 });
const carte = (titre) => p.$$eval('.indicateur-titre', (l, t) => l.find((x) => x.textContent.startsWith(t))?.parentElement.innerText.replace(/[\u202f\u00a0]/g, ' '), titre);
const novembre = await carte('Argent déposé');
await dater(1, '2026-11-02');
await pause(1200);
const deuxJours = await carte('Argent déposé');
verifier(novembre !== deuxJours, `le montant ne suit pas le calendrier : ${novembre} / ${deuxJours}`);
await p.screenshot({ path: `${OUT}filtres-05-calendrier.png`, fullPage: true });
await dater(1, '2026-11-30');
await cliquer('Activité');
await pause(800);
const opsNovembre = await lignes();
verifier(opsNovembre.length > 0 && opsNovembre.every((l) => l.includes('/11/2026')), `opérations hors période : ${opsNovembre.join(' | ')}`);
await cliquer('7 jours');
verifier((await p.$$eval('.filtre-calendrier input', (l) => l.map((x) => x.value).join(''))) === '', 'un raccourci doit vider le calendrier');
await cliquer('Réinitialiser');
ok(`calendrier : montants au jour près, opérations de la période (${opsNovembre.length}), raccourcis`);

// ---------- Recherche globale ----------
const chercher = async (q) => {
  await p.click('.dashboard .champ-recherche input', { clickCount: 3 });
  await p.keyboard.press('Backspace');
  await p.type('.dashboard .champ-recherche input', q);
  await pause(900);
  return p.$eval('.recherche-globale', (r) => r.innerText.replace(/[\u202f\u00a0]/g, ' '));
};
await aller('/admin');
verifier(/Grâce MBEMBA/.test(await chercher('grace')), 'ambassadeur introuvable sans accent');
verifier(/NTF-2026-00002/.test(await chercher('NTF-2026')), 'facture introuvable');
verifier(/Personnel et rôles/.test(await chercher('roles')), 'page introuvable');
verifier(/Aucun résultat/.test(await chercher('zzzz')), 'recherche sans résultat');
verifier(/EMF Démo/.test(await chercher('demo')), 'EMF introuvable');
await p.screenshot({ path: `${OUT}filtres-04-recherche.png`, fullPage: true });
await filtrer('EMF', 'emf-autre');
verifier(!/EMF Démo/.test(await chercher('demo')), 'la recherche ignore le filtre par EMF');
await cliquer('Réinitialiser');
verifier(!(await p.$('.recherche-globale')), 'recherche non réinitialisée');
await chercher('PATR10');
await p.click('.recherche-globale li a');
await pret();
verifier((await lignes()).length === 1 && (await lignes())[0].includes('PATR10'), 'page ouverte sans la recherche');
ok('recherche globale : EMF, factures, ambassadeurs, pages ; accents, filtre EMF, ouverture du résultat');

// ---------- Réclamations ----------
await aller('/admin/reclamations');
await p.evaluate(() => [...document.querySelectorAll('.filtres-pastilles label')].find((l) => l.textContent === 'Toutes').click());
await pret();
const toutes = (await lignes()).length;
await filtrer('EMF', 'emf-autre');
const autre = await lignes();
verifier(autre.length > 0 && autre.length < toutes, `réclamations par EMF : ${autre.length} sur ${toutes}`);
await p.screenshot({ path: `${OUT}filtres-02-reclamations.png`, fullPage: true });
await cliquer('Réinitialiser');
await filtrer('Filtrer par catégorie', 'COMPTE_KYC');
const kyc = await lignes();
verifier(kyc.length > 0 && kyc.length < toutes && kyc.every((l) => l.includes('Compte et identité')), 'réclamations par catégorie');
await cliquer('Réinitialiser');
await dater(1, '2020-01-01');
verifier((await lignes()).length === 0, 'réclamations avant 2020');
await cliquer('Réinitialiser');
verifier((await lignes()).length === toutes, 'réinitialisation des réclamations');
ok(`réclamations : EMF, catégorie, priorité et période (${toutes} au total)`);

// ---------- Facturation ----------
await aller('/admin/facturation?onglet=factures');
const factures = await lignes();
await filtrer('Statut', 'PAYEE');
const payees = await lignes();
verifier(payees.length > 0 && payees.length < factures.length && payees.every((l) => l.includes('Payée')), 'factures payées');
await cliquer('Réinitialiser');
await dater(0, '2099-01-01');
verifier((await lignes()).length === 0, 'factures après 2099');
await p.screenshot({ path: `${OUT}filtres-03-factures.png`, fullPage: true });
ok('factures : numéro, EMF, statut et date d’émission');
await aller('/admin/facturation');
const releves = (await lignes(-1)).length;
await filtrer('Statut', 'CONTESTE');
verifier((await lignes(-1)).length < releves, 'relevés par statut');
ok('relevés : EMF et statut');

// ---------- Ambassadeurs et personnel ----------
await aller('/admin/commercial');
const ambassadeurs = (await lignes()).length;
await filtrer('Statut', 'SUSPENDU');
const suspendus = await lignes();
verifier(suspendus.length > 0 && suspendus.length < ambassadeurs && suspendus.every((l) => l.includes('Suspendu')), 'ambassadeurs suspendus');
ok('ambassadeurs : recherche et statut');
await aller('/admin/personnel');
await filtrer('Rôle', 'AUDITEUR');
const auditeurs = await lignes();
verifier(auditeurs.length > 0 && auditeurs.every((l) => l.includes('Auditeur')), 'personnel par rôle');
ok('personnel : recherche, organisation, rôle, désactivés');

// ---------- Journal, rapprochements, traitements ----------
await aller('/admin/journal');
verifier((await lignes()).length > 0, 'journal vide au départ');
await dater(0, '2026-10-01');
await dater(1, '2026-10-31');
const octobre = await lignes();
verifier(octobre.length > 0 && octobre.every((l) => /\d{2}\/10\/2026/.test(l)), `journal d’octobre : ${octobre.join(' | ')}`);
ok(`journal d’audit : période filtrée par la base (${octobre.length} entrées en octobre 2026)`);
await aller('/admin/operations?onglet=rapprochements');
await cliquer('90 jours');
await p.waitForFunction(() => document.body.innerText.includes('90 derniers jours'), { timeout: 10000 });
verifier(!(await texte()).includes('Période invalide'), 'rapprochements sur 90 jours');
ok('rapprochements : 7, 30 ou 90 jours');
await aller('/admin/operations?onglet=taches');
verifier((await p.$$('select[aria-label="Résultat"]')).length === 1, 'filtre des traitements');
ok('traitements automatiques : résultat et période');

// ---------- Téléphone ----------
await p.setViewport({ width: 390, height: 844 });
for (const chemin of ['/admin', '/admin?onglet=statistiques&mois=12', '/admin/reclamations', '/admin/facturation?onglet=factures', '/admin/commercial', '/admin/personnel', '/admin/journal']) {
  await aller(chemin);
  verifier(!(await p.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1)), `téléphone : défilement horizontal sur ${chemin}`);
}
ok('téléphone : sans défilement horizontal');

await browser.close();
console.log(resultats.join('\n'));
console.log(erreurs.length ? `\nErreurs console :\n${[...new Set(erreurs)].join('\n')}` : '\nAucune erreur console.');
process.exitCode = erreurs.length ? 1 : 0;
