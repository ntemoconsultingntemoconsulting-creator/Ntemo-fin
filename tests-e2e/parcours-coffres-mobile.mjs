// Parcours « coffres dans l'application mobile » (lot mobile 3) : un client vérifié crée des coffres,
// y met de l'argent depuis son épargne et en retire, exactement avec les appels de l'application
// Flutter. On vérifie : création (idempotence, limite de l'offre), coffre libre (retrait immédiat et
// gratuit), coffre bloqué (déblocage anticipé avec le délai et les frais fixés par l'EMF, annulation,
// exécution immédiate si le délai est de 0 jour), clôture d'un coffre vide seulement, historique et
// cloisonnement entre clients. Les réglages de l'EMF de démonstration sont remis à leur état initial.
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
const NOM = `COFFRE${suffixe.replace(/\d/g, (c) => 'ABCDEFGHIJ'[c])}`;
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
await echouer(client, 'clientCreerCoffre', { reference: reference(), nom: 'Maison', categorie: 'MAISON', bloque: false }, /vérifié votre identité/);
ok('avant la vérification d’identité : pas de compte d’épargne, ni dépôt ni coffre');

const dossierId = `dossier-coffre-${suffixe}`;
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
await portail.type('::-p-xpath(//label[contains(normalize-space(),"N° du compte d’épargne")]/following-sibling::input)', `EMFD-K${suffixe}`);
await (await portail.waitForSelector('::-p-xpath(//button[normalize-space()="Valider le dossier"])')).evaluate((b) => b.click());
await texte(`Dossier validé : ${nomClient} passe au niveau 2`);

// Le compte du registre est ouvert par le serveur à la validation (déclencheur) : on l'attend.
let ouvert;
for (let i = 0; i < 30 && !ouvert?.ouvert; i++) {
  ouvert = await compte(client);
  if (!ouvert.ouvert) await new Promise((r) => setTimeout(r, 500));
}
verifier(ouvert.ouvert, `compte ouvert : ${JSON.stringify(ouvert)}`);
ok(`identité validée dans le portail : compte d’épargne ouvert (${ouvert.numero})`);

// ---------- Réglages de déblocage de l'EMF (remis en état à la fin) ----------
const EMF = `${FIRESTORE}/emf/emf-demo`;
const owner = { authorization: 'Bearer owner', 'content-type': 'application/json' };
const parametresAvant = (await json(await fetch(EMF, { headers: owner }))).corps.fields?.parametres;
async function reglerDeblocage(delai, pct) {
  const masque = 'updateMask.fieldPaths=parametres.delai_retrait_anticipe_jours&updateMask.fieldPaths=parametres.frais_retrait_anticipe_pct';
  const r = await fetch(`${EMF}?${masque}`, {
    method: 'PATCH', headers: owner,
    body: JSON.stringify({ fields: { parametres: { mapValue: { fields: { delai_retrait_anticipe_jours: { integerValue: String(delai) }, frais_retrait_anticipe_pct: { doubleValue: pct } } } } } }),
  });
  verifier(r.ok, `réglage de l’EMF : ${r.status}`);
}
async function restaurer() {
  if (!parametresAvant) return;
  await fetch(`${EMF}?updateMask.fieldPaths=parametres`, { method: 'PATCH', headers: owner, body: JSON.stringify({ fields: { parametres: parametresAvant } }) });
}

const plus = (jours) => {
  const d = new Date(Date.now() + 3_600_000 + jours * 86_400_000);
  return d.toISOString().slice(0, 10);
};

try {
  await reglerDeblocage(7, 2.5);

  // Argent de départ : un dépôt de 50 000 validé « sur le téléphone ».
  const depot = await reussir(client, 'clientDeposer', { reference: reference(), montant: 50000 });
  await reussir(client, 'simulateurOperateur', { operation_id: depot.operation_id, succes: true });
  let c = await compte(client);
  verifier(c.solde === 50000 && c.liste_coffres.length === 0 && c.conditions_coffres?.delai_jours === 7 && c.conditions_coffres?.frais_pct === 2.5,
    `compte de départ : ${JSON.stringify(c)}`);
  const limite = c.conditions_coffres.limite;
  ok(`50 000 FCFA sur l’épargne ; conditions de l’EMF lues : déblocage anticipé en 7 jours, 2,5 % de frais, ${limite ?? 'illimité'} coffres`);

  // ---------- Création ----------
  await echouer(client, 'clientCreerCoffre', { reference: reference(), nom: 'X', categorie: 'MAISON', bloque: false }, /2 à 40/);
  await echouer(client, 'clientCreerCoffre', { reference: reference(), nom: 'Maison', categorie: 'MAISON', bloque: true }, /date de déblocage/);
  const refVoyage = reference();
  const voyage = await reussir(client, 'clientCreerCoffre', { reference: refVoyage, nom: 'Voyage à Pointe-Noire', categorie: 'VOYAGE', objectif: 20000, bloque: false });
  const voyageRejeu = await reussir(client, 'clientCreerCoffre', { reference: refVoyage, nom: 'Voyage à Pointe-Noire', categorie: 'VOYAGE', objectif: 20000, bloque: false });
  verifier(voyageRejeu.id === voyage.id && voyage.libre === true && voyage.solde === 0, `coffre libre : ${JSON.stringify(voyage)}`);
  const maison = await reussir(client, 'clientCreerCoffre', { reference: reference(), nom: 'Terrain', categorie: 'MAISON', objectif: 1000000, date_cible: plus(365), bloque: true });
  verifier(maison.bloque === true && maison.libre === false && maison.date_cible === plus(365), `coffre bloqué : ${JSON.stringify(maison)}`);
  ok('coffres créés : « Voyage à Pointe-Noire » (libre, un double appui n’en crée pas un second) et « Terrain » (bloqué un an) ; noms trop courts et blocage sans date refusés');

  if (limite !== null) {
    const extra = [];
    for (let i = (await compte(client)).liste_coffres.length; i < limite; i++) {
      extra.push(await reussir(client, 'clientCreerCoffre', { reference: reference(), nom: `Projet ${i + 1}`, categorie: 'AUTRE', bloque: false }));
    }
    await echouer(client, 'clientCreerCoffre', { reference: reference(), nom: 'Un de trop', categorie: 'AUTRE', bloque: false }, /Votre offre permet/);
    for (const k of extra) await reussir(client, 'clientCloturerCoffre', { coffre_id: k.id });
    ok(`limite de l’offre : ${limite} coffres à la fois, le suivant est refusé ; les coffres vides de test sont clôturés`);
  }

  // ---------- Argent dans les coffres ----------
  const refAli = reference();
  await reussir(client, 'clientAlimenterCoffre', { reference: refAli, coffre_id: voyage.id, montant: 10000 });
  await reussir(client, 'clientAlimenterCoffre', { reference: refAli, coffre_id: voyage.id, montant: 10000 });
  await reussir(client, 'clientAlimenterCoffre', { reference: reference(), coffre_id: maison.id, montant: 20000 });
  await echouer(client, 'clientAlimenterCoffre', { reference: reference(), coffre_id: maison.id, montant: 30000 }, /Solde insuffisant/);
  c = await compte(client);
  verifier(c.solde === 20000 && c.coffres === 30000, `après versements : ${JSON.stringify(c)}`);
  verifier(c.operations[0].libelle === 'Vers le coffre « Terrain »' && c.operations[0].effet === -20000, `historique : ${JSON.stringify(c.operations[0])}`);
  ok('10 000 vers « Voyage » (double appui sans effet), 20 000 vers « Terrain » : épargne 20 000, coffres 30 000 ; historique « Vers le coffre « Terrain » » ; au-delà de l’épargne : refusé');

  const libre = await reussir(client, 'clientRetirerCoffre', { reference: reference(), coffre_id: voyage.id, montant: 4000 });
  verifier(libre.mode === 'IMMEDIAT' && libre.statut === 'REUSSIE' && libre.frais === 0, `retrait libre : ${JSON.stringify(libre)}`);
  c = await compte(client);
  verifier(c.solde === 24000 && c.liste_coffres.find((k) => k.id === voyage.id).solde === 6000, `après retrait libre : ${JSON.stringify(c)}`);
  ok('coffre libre : 4 000 reviennent tout de suite sur l’épargne, sans frais');

  // ---------- Coffre bloqué : déblocage anticipé ----------
  const refAnticipe = reference();
  const anticipe = await reussir(client, 'clientRetirerCoffre', { reference: refAnticipe, coffre_id: maison.id, montant: 10000 });
  verifier(anticipe.mode === 'ANTICIPE' && anticipe.statut === 'EN_DELAI' && anticipe.frais === 250 && anticipe.net === 9750, `déblocage anticipé : ${JSON.stringify(anticipe)}`);
  const attente = Date.parse(anticipe.disponible_le) - Date.now();
  verifier(attente > 6.9 * 86_400_000 && attente < 7.1 * 86_400_000, `disponible dans 7 jours : ${anticipe.disponible_le}`);
  c = await compte(client);
  const terrain = c.liste_coffres.find((k) => k.id === maison.id);
  verifier(c.solde === 24000 && terrain.solde === 20000 && terrain.demande?.net === 9750, `pendant le délai : ${JSON.stringify(terrain)}`);
  await echouer(client, 'clientRetirerCoffre', { reference: reference(), coffre_id: maison.id, montant: 1000 }, /déjà en cours/);
  const rejeuAnticipe = await reussir(client, 'clientRetirerCoffre', { reference: refAnticipe, coffre_id: maison.id, montant: 10000 });
  verifier(rejeuAnticipe.statut === 'EN_DELAI', 'le rejeu renvoie la même demande');
  ok('coffre bloqué : retrait de 10 000 → déblocage anticipé dans 7 jours, 250 de frais (2,5 %), 9 750 à recevoir ; l’argent reste dans le coffre ; une 2e demande est refusée');

  await reussir(client, 'clientAnnulerDeblocage', { coffre_id: maison.id });
  c = await compte(client);
  verifier(c.liste_coffres.find((k) => k.id === maison.id).demande === null && c.solde === 24000, 'annulation sans frais');
  await reglerDeblocage(0, 2.5);
  const immediat = await reussir(client, 'clientRetirerCoffre', { reference: reference(), coffre_id: maison.id, montant: 10000 });
  verifier(immediat.mode === 'ANTICIPE' && immediat.statut === 'REUSSIE' && immediat.net === 9750, `délai 0 : ${JSON.stringify(immediat)}`);
  c = await compte(client);
  verifier(c.solde === 33750 && c.liste_coffres.find((k) => k.id === maison.id).solde === 10000, `après déblocage immédiat : ${JSON.stringify(c)}`);
  verifier(c.operations[0].libelle === 'Déblocage anticipé du coffre « Terrain »' && c.operations[0].effet === 9750, `historique : ${JSON.stringify(c.operations[0])}`);
  ok('annulation gratuite ; puis, l’EMF passant le délai à 0 jour : déblocage exécuté tout de suite, 9 750 crédités, 250 de frais pour l’EMF');

  // ---------- Clôture et cloisonnement ----------
  await echouer(client, 'clientCloturerCoffre', { coffre_id: voyage.id }, /Videz/);
  await reussir(client, 'clientRetirerCoffre', { reference: reference(), coffre_id: voyage.id, montant: 6000 });
  await reussir(client, 'clientCloturerCoffre', { coffre_id: voyage.id });
  c = await compte(client);
  verifier(c.liste_coffres.length === 1 && c.solde === 39750 && c.coffres === 10000, `après clôture : ${JSON.stringify(c)}`);
  await echouer(client, 'clientAlimenterCoffre', { reference: reference(), coffre_id: voyage.id, montant: 1000 }, /clôturé/);
  ok('un coffre ne se clôture que vide ; « Voyage » vidé puis clôturé, il n’accepte plus d’argent');

  const intrus = await connexionTelephone(`+24205${suffixe}`);
  await echouer(intrus, 'clientAlimenterCoffre', { reference: reference(), coffre_id: maison.id, montant: 1000 }, /inscription/);
  await echouer(intrus, 'clientRetirerCoffre', { reference: reference(), coffre_id: maison.id, montant: 1000 }, /inscription/);
  ok('un autre client ne peut ni alimenter ni vider le coffre d’un autre');
} finally {
  await restaurer();
  await browser.close();
}
console.log('\nParcours coffres mobile : tout est conforme.');
