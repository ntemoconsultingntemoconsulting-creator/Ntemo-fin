// Parcours « argent dans l'application mobile » (lot mobile 2) : un client vérifié dépose et retire
// en mobile money, exactement avec les appels de l'application Flutter. L'opérateur est joué par le
// simulateur des émulateurs (validation ou refus « sur le téléphone »). On vérifie à chaque étape le
// solde, l'historique, les frais de la grille de l'EMF, les plafonds, la double validation au-delà du
// seuil et le cloisonnement entre clients.
// Prérequis : comme parcours-mobile-client.mjs (émulateurs, seeds, site en mode émulateur, BASE_URL).
import puppeteer from 'puppeteer-core';
import { exigerEmulateurs } from './garde.mjs';
import { avecPreuve, securiser } from './outils-client.mjs';

const BASE = process.env.BASE_URL ?? 'http://localhost:5173';
await exigerEmulateurs(BASE);
const P = 'project-11ec6340-9952-4350-aed';
const AUTH = 'http://127.0.0.1:9099';
const FONCTIONS = `http://127.0.0.1:5001/${P}/africa-south1`;
const FIRESTORE = `http://127.0.0.1:8080/v1/projects/${P}/databases/(default)/documents`;
const STORAGE = `http://127.0.0.1:9199/v0/b/${P}.firebasestorage.app/o`;

const ok = (m) => console.log(`✔ ${m}`);
const verifier = (condition, message) => {
  if (!condition) throw new Error(message);
};
const json = async (r) => ({ statut: r.status, corps: await r.json().catch(() => ({})) });

async function connexionTelephone(numero) {
  const envoi = await json(await fetch(`${AUTH}/identitytoolkit.googleapis.com/v1/accounts:sendVerificationCode?key=emulateur`, {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ phoneNumber: numero }),
  }));
  const codes = await json(await fetch(`${AUTH}/emulator/v1/projects/${P}/verificationCodes`));
  const code = codes.corps.verificationCodes.findLast((c) => c.sessionInfo === envoi.corps.sessionInfo)?.code;
  const r = await json(await fetch(`${AUTH}/identitytoolkit.googleapis.com/v1/accounts:signInWithPhoneNumber?key=emulateur`, {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ sessionInfo: envoi.corps.sessionInfo, code }),
  }));
  verifier(r.corps.idToken, `connexion SMS : ${JSON.stringify(r.corps)}`);
  return { uid: r.corps.localId, jeton: r.corps.idToken };
}
async function connexionPersonnel(email) {
  const r = await json(await fetch(`${AUTH}/identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=emulateur`, {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email, password: 'demo1234', returnSecureToken: true }),
  }));
  return { uid: r.corps.localId, jeton: r.corps.idToken };
}
async function appeler(qui, nom, data = {}) {
  const r = await json(await fetch(`${FONCTIONS}/${nom}`, {
    method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${qui.jeton}` }, body: JSON.stringify({ data: avecPreuve(qui, nom, data) }),
  }));
  return r.corps.error ? { erreur: r.corps.error } : { resultat: r.corps.result };
}
const reussir = async (qui, nom, data) => {
  const r = await appeler(qui, nom, data);
  verifier(r.resultat, `${nom} : ${JSON.stringify(r.erreur)}`);
  return r.resultat;
};
const echouer = async (qui, nom, data, attendu) => {
  const r = await appeler(qui, nom, data);
  verifier(r.erreur && (attendu instanceof RegExp ? attendu.test(r.erreur.message) || attendu.test(r.erreur.status) : r.erreur.status === attendu), `${nom} aurait dû échouer (${attendu}) : ${JSON.stringify(r)}`);
  return r.erreur;
};
const reference = () => `t${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`;
const compte = (qui) => reussir(qui, 'clientCompte');

// ---------- Préparation : un client vérifié (inscription, dossier, validation dans le portail) ----------
const browser = await puppeteer.launch({ executablePath: process.env.CHROME ?? '/usr/bin/google-chrome', headless: true, args: ['--no-sandbox'] });
const outil = await browser.newPage();
const png = async (t) => Buffer.from(await outil.evaluate((x) => {
  const c = document.createElement('canvas');
  c.width = 320;
  c.height = 200;
  const g = c.getContext('2d');
  g.fillStyle = '#1e4fa8';
  g.fillRect(0, 0, 320, 200);
  g.fillStyle = '#fff';
  g.fillText(x, 20, 100);
  return c.toDataURL('image/png').split(',')[1];
}, t), 'base64');

const suffixe = String(Date.now()).slice(-7);
const NOM = `ARGENT${suffixe.replace(/\d/g, (c) => 'ABCDEFGHIJ'[c])}`;
const client = await connexionTelephone(`+24206${suffixe}`);
// Premier passage dans l'application : appareil enregistré, code PIN choisi (exigé pour les retraits).
await securiser(client);

// Avant la vérification d'identité : pas de compte, pas d'opération.
await reussir(client, 'clientInscrire', {
  emf_id: 'emf-demo', nom: NOM, prenoms: 'Joël', date_naissance: '1990-06-15', sexe: 'M', ville: 'Brazzaville',
  acceptations: { CGU: 'demo-cgu-v1', CONFIDENTIALITE: 'demo-confidentialite-v1' },
});
const avant = await compte(client);
verifier(avant.ouvert === false && avant.operateur === 'MTN' && avant.mobile_money === 'SIMULATEUR', `compte avant KYC : ${JSON.stringify(avant)}`);
await echouer(client, 'clientDeposer', { reference: reference(), montant: 5000 }, /vérifié votre identité/);
ok('avant la vérification d’identité : pas de compte d’épargne, dépôt refusé avec une explication');

const dossierId = `dossier-argent-${suffixe}`;
const documents = [];
for (const type of ['PIECE_RECTO', 'PIECE_VERSO', 'SELFIE']) {
  const chemin = `kyc/emf-demo/${client.uid}/${dossierId}/${type.toLowerCase()}.png`;
  const r = await fetch(`${STORAGE}?uploadType=media&name=${encodeURIComponent(chemin)}`, {
    method: 'POST', headers: { 'content-type': 'image/png', authorization: `Firebase ${client.jeton}` }, body: await png(type),
  });
  verifier(r.status === 200, `photo ${type} : ${r.status}`);
  documents.push({ type, chemin });
}
await reussir(client, 'clientSoumettreKyc', { dossier_id: dossierId, niveau_demande: 2, type_piece: 'CNI', numero_piece: `CG-${suffixe}`, date_expiration: '2033-01-01', documents });

const portail = await (await browser.createBrowserContext()).newPage();
await portail.setViewport({ width: 1280, height: 900 });
const texte = (t) => portail.waitForFunction((x) => document.body.innerText.replace(/[  ]/g, ' ').includes(x), { timeout: 15000 }, t);
await portail.goto(`${BASE}/connexion`, { waitUntil: 'domcontentloaded' });
await portail.waitForSelector('input[type=email]');
await portail.type('input[type=email]', 'gestionnaire@demo.local');
await portail.type('input[type=password]', 'demo1234');
await portail.click('button[type=submit]');
await portail.waitForFunction(() => document.body.innerText.includes('Bonjour'), { timeout: 15000 });
await portail.goto(`${BASE}/emf/clients`, { waitUntil: 'domcontentloaded' });
const nomClient = `Joël ${NOM}`;
await texte(nomClient);
await (await portail.waitForSelector(`::-p-xpath(//tr[.//strong[normalize-space()="${nomClient}"]]//*[self::button or self::a][normalize-space()="Examiner"])`)).evaluate((b) => b.click());
await texte(`Dossier KYC de ${nomClient}`);
await portail.$$eval('.liste-verifications input[type=checkbox]', (cs) => cs.forEach((c) => !c.checked && c.click()));
await portail.type('::-p-xpath(//label[contains(normalize-space(),"N° du compte d’épargne")]/following-sibling::input)', `EMFD-G${suffixe}`);
await (await portail.waitForSelector('::-p-xpath(//button[normalize-space()="Valider le dossier"])')).evaluate((b) => b.click());
await texte(`Dossier validé : ${nomClient} passe au niveau 2`);

// Le compte du registre est ouvert par le serveur à la validation (déclencheur) : on l'attend.
let ouvert;
for (let i = 0; i < 30 && !ouvert?.ouvert; i++) {
  ouvert = await compte(client);
  if (!ouvert.ouvert) await new Promise((r) => setTimeout(r, 500));
}
verifier(ouvert.ouvert && ouvert.solde === 0 && ouvert.operations.length === 0, `compte ouvert : ${JSON.stringify(ouvert)}`);
ok(`identité validée dans le portail : compte d’épargne ouvert (solde 0, numéro ${ouvert.numero})`);

// ---------- Dépôt ----------
const apercuDepot = await reussir(client, 'clientApercuArgent', { sens: 'DEPOT', montant: 50000 });
verifier(apercuDepot.frais === 0 && apercuDepot.credit === 50000 && apercuDepot.operateur === 'MTN' && apercuDepot.numero === `+242 06 ${suffixe.slice(0, 3)} ${suffixe.slice(3, 5)} ${suffixe.slice(5)}`, `aperçu dépôt : ${JSON.stringify(apercuDepot)}`);
const refDepot = reference();
const depot = await reussir(client, 'clientDeposer', { reference: refDepot, montant: 50000 });
verifier(depot.statut === 'EN_COURS', `dépôt : ${JSON.stringify(depot)}`);
const rejeu = await reussir(client, 'clientDeposer', { reference: refDepot, montant: 50000 });
verifier(rejeu.operation_id === depot.operation_id, 'un double appui ne doit pas créer un second dépôt');
let c1 = await compte(client);
verifier(c1.solde === 0 && c1.operations.length === 1 && c1.operations[0].statut === 'EN_COURS', `avant validation sur le téléphone : ${JSON.stringify(c1)}`);
ok('dépôt de 50 000 FCFA demandé (gratuit) : en attente de l’opérateur, rien crédité ; un double appui ne crée pas de second dépôt');

const intrus = await connexionTelephone(`+24205${suffixe}`);
await echouer(intrus, 'simulateurOperateur', { operation_id: depot.operation_id, succes: true }, 'NOT_FOUND');
await reussir(client, 'simulateurOperateur', { operation_id: depot.operation_id, succes: true });
c1 = await compte(client);
verifier(c1.solde === 50000 && c1.operations[0].statut === 'REUSSIE' && c1.operations[0].libelle === 'Dépôt mobile money', `après validation : ${JSON.stringify(c1)}`);
ok('validé « sur le téléphone » (simulateur) : 50 000 FCFA crédités ; un autre client ne peut pas valider l’opération à sa place');

// ---------- Retraits ----------
const apercuRetrait = await reussir(client, 'clientApercuArgent', { sens: 'RETRAIT', montant: 10000 });
verifier(apercuRetrait.frais === 100 && apercuRetrait.debit === 10100 && apercuRetrait.double_validation === false, `aperçu retrait : ${JSON.stringify(apercuRetrait)}`);
// Code PIN exigé [CPT-03] : absent ou erroné, rien n'est retiré (un essai de moins).
await echouer(client, 'clientRetirer', { reference: reference(), montant: 10000, pin: undefined }, /Saisissez votre code PIN/);
await echouer(client, 'clientRetirer', { reference: reference(), montant: 10000, pin: '9999' }, /Il vous reste 4 essais/);
await echouer(client, 'clientRetirer', { reference: reference(), montant: 10000, appareil_id: 'appareilInconnu000001' }, /Appareil non reconnu/);
verifier((await compte(client)).solde === 50000, 'rien retiré sans le bon code PIN');
ok('retrait sans code PIN, avec un code erroné (« Il vous reste 4 essais ») ou depuis un appareil inconnu : refusé, rien retiré');
const refuse = await reussir(client, 'clientRetirer', { reference: reference(), montant: 10000 });
verifier((await compte(client)).solde === 39900, 'montant + frais réservés dès la demande');
await reussir(client, 'simulateurOperateur', { operation_id: refuse.operation_id, succes: false });
c1 = await compte(client);
const ligneRefus = c1.operations.find((o) => o.id === refuse.operation_id);
verifier(c1.solde === 50000 && ligneRefus?.statut === 'ECHOUEE' && /Refusé/.test(ligneRefus.motif ?? ''), `retrait refusé : ${JSON.stringify(c1)}`);
ok('retrait de 10 000 FCFA (frais 1 % = 100) : 10 100 réservés, puis refusé par l’opérateur → 50 000 restitués, motif visible');

const paye = await reussir(client, 'clientRetirer', { reference: reference(), montant: 5000 });
await reussir(client, 'simulateurOperateur', { operation_id: paye.operation_id, succes: true });
c1 = await compte(client);
verifier(c1.solde === 44900 && c1.operations.filter((o) => o.type === 'RETRAIT_MM').length === 2, `retrait payé : ${JSON.stringify(c1.operations)}`);
await echouer(client, 'clientRetirer', { reference: reference(), montant: 60000 }, /Solde insuffisant/);
ok('retrait de 5 000 FCFA payé (solde 44 900) ; un retrait au-delà du solde est refusé');

// ---------- Plafonds et double validation ----------
await echouer(client, 'clientDeposer', { reference: reference(), montant: 600000 }, /maximum par opération/);
const gros = await reussir(client, 'clientDeposer', { reference: reference(), montant: 200000 });
await reussir(client, 'simulateurOperateur', { operation_id: gros.operation_id, succes: true });
const apercuGros = await reussir(client, 'clientApercuArgent', { sens: 'RETRAIT', montant: 150000 });
verifier(apercuGros.double_validation === true && apercuGros.seuil === 100000, `aperçu gros retrait : ${JSON.stringify(apercuGros)}`);
const aValider = await reussir(client, 'clientRetirer', { reference: reference(), montant: 150000 });
verifier(aValider.statut === 'EN_VALIDATION', `gros retrait : ${JSON.stringify(aValider)}`);
c1 = await compte(client);
verifier(c1.solde === 244900 && c1.retraits_en_validation.length === 1 && c1.retraits_en_validation[0].montant === 150000, `en validation : ${JSON.stringify(c1)}`);
const gestionnaire = await connexionPersonnel('gestionnaire@demo.local');
const val = await json(await fetch(`${FIRESTORE}/validations/${aValider.validation_id}`, { headers: { authorization: `Bearer ${gestionnaire.jeton}` } }));
const f = val.corps.fields ?? {};
verifier(f.type?.stringValue === 'RETRAIT_SEUIL' && f.statut?.stringValue === 'EN_ATTENTE' && Number(f.signatures_requises?.integerValue) === 2
  && f.objet?.mapValue?.fields?.client_uid?.stringValue === client.uid, `validation dans le portail : ${JSON.stringify(val.corps)}`);
ok('plafond du niveau 2 appliqué (dépôt de 600 000 refusé) ; retrait de 150 000 au-delà du seuil de 100 000 → demande de double validation visible par l’EMF');

// ---------- Cloisonnement ----------
await echouer(gestionnaire, 'clientCompte', {}, 'PERMISSION_DENIED');
await echouer(intrus, 'clientCompte', {}, /inscription/);
ok('un compte du personnel ne peut pas appeler les fonctions client ; un autre client (non inscrit) ne voit rien');

await browser.close();
console.log('\nParcours argent mobile : tout est conforme.');
