// Parcours des tontines dans la VRAIE application Flutter (version web, mode émulateur).
// Préparation par les appels de l'application (outils-client.mjs) : 4 clients vérifiés, une tontine
// démarrée (Awa, Ben, Clé) et une tontine en préparation (créée par Ben). Puis, dans l'interface :
// - Ben voit sa prochaine cotisation sur l'accueil, ouvre la tontine et paie sa cotisation ;
// - Dan rejoint la tontine de Ben avec le code, lit et accepte le règlement ;
// - Ben voit la demande de Dan et l'accepte.
// Prérequis : comme parcours-app-mobile.mjs (application lancée sur le port 5180, APP_URL).
import fs from 'node:fs';
import puppeteer from 'puppeteer-core';
import { exigerEmulateurs } from './garde.mjs';
import { ouvrirApp as ouvrirApp_ } from './outils-app.mjs';
import { clientVerifie, FIRESTORE, jour, json, ok, owner, P, reference, reussir, verifier } from './outils-client.mjs';

const BASE = process.env.BASE_URL ?? 'http://localhost:5173';
const APP = process.env.APP_URL ?? 'http://127.0.0.1:5180';
await exigerEmulateurs(BASE);
const OUT = new URL('./captures/', import.meta.url).pathname;
fs.mkdirSync(OUT, { recursive: true });
const pause = (ms) => new Promise((r) => setTimeout(r, ms));

// ---------- Préparation ----------
const [awa, ben, cle, dan] = [await clientVerifie('061', 'Awa'), await clientVerifie('052', 'Ben'), await clientVerifie('063', 'Clé'), await clientVerifie('054', 'Dan')];
const requete = await json(await fetch(`${FIRESTORE}:runQuery`, {
  method: 'POST', headers: owner,
  body: JSON.stringify({ structuredQuery: { from: [{ collectionId: 'offres' }], where: { fieldFilter: { field: { fieldPath: 'code' }, op: 'EQUAL', value: { stringValue: 'GRATUIT' } } }, limit: 1 } }),
}));
const offre = requete.corps.find?.((x) => x.document)?.document ?? null;
const OFFRE = offre ? `http://127.0.0.1:8080/v1/${offre.name}` : `${FIRESTORE}/offres/test-gratuit-tontines`;
await fetch(`${OFFRE}?updateMask.fieldPaths=droits&updateMask.fieldPaths=code`, {
  method: 'PATCH', headers: owner,
  body: JSON.stringify({ fields: { code: { stringValue: 'GRATUIT' }, droits: { mapValue: { fields: { ...(offre?.fields?.droits?.mapValue?.fields ?? {}), CREER_TONTINE_MAX: { integerValue: '1' } } } } } }),
});
const restaurerOffre = () =>
  offre
    ? fetch(`${OFFRE}?updateMask.fieldPaths=droits`, { method: 'PATCH', headers: owner, body: JSON.stringify({ fields: { droits: offre.fields?.droits ?? { mapValue: { fields: {} } } } }) })
    : fetch(OFFRE, { method: 'DELETE', headers: owner });

const browser = await puppeteer.launch({ executablePath: process.env.CHROME ?? '/usr/bin/google-chrome', headless: true, args: ['--no-sandbox'] });
const erreurs = [];
try {
  const base = { montant_cotisation: 10000, frequence: 'MENSUELLE', nb_membres: 4, mode_ordre: 'FIXE' };
  const voisines = await reussir(awa, 'clientCreerTontine', { ...base, nom: 'Tontine des voisines', nb_membres: 3, reference: reference() });
  for (const c of [ben, cle]) {
    await reussir(c, 'clientRejoindreTontine', { code: voisines.code_invitation, accepte_reglement: true });
    await reussir(awa, 'clientDeciderMembre', { tontine_id: voisines.id, uid: c.uid, accepter: true });
  }
  for (const c of [awa, ben, cle]) await reussir(c, 'clientVerserGarantie', { tontine_id: voisines.id });
  await reussir(awa, 'clientDemarrerTontine', { tontine_id: voisines.id, date_debut: jour(3) });
  const quartier = await reussir(ben, 'clientCreerTontine', { ...base, nom: 'Tontine du quartier', description: 'Pour la rentrée scolaire', reference: reference() });
  await reussir(ben, 'clientVerserGarantie', { tontine_id: quartier.id });
  ok(`préparation : « Tontine des voisines » démarrée (Awa, Ben, Clé ; 1er tour dans 3 jours) ; « Tontine du quartier » créée par Ben (code ${quartier.code_invitation})`);

  // ---------- Pilotage de l'application ----------
  const ouvrirApp = (client) => ouvrirApp_(browser, client, { app: APP, prefixe: 'tontines-app', erreurs });

  // ---------- Ben : accueil, tontine, cotisation ----------
  const b = await ouvrirApp(ben);
  await b.visible('Tontine des voisines', 30000);
  await b.capture('01-accueil-prochaine-cotisation');
  ok('Ben, connecté : l’accueil affiche sa prochaine cotisation (« 10 000 FCFA · Tontine des voisines »)');
  await b.clic('Tontines', 1, true);
  await b.visible('Tontine du quartier');
  await b.capture('02-liste');
  await b.clic('Tontine des voisines');
  await b.visible('Payer ma cotisation');
  await b.visible('Calendrier des tours');
  await b.capture('03-detail-en-cours');
  ok('onglet Tontines : ses 2 tontines ; « Tontine des voisines » : situation, membres, calendrier, bouton « Payer ma cotisation (10 000 FCFA) »');
  await b.clic('Payer ma cotisation');
  await b.visible('Payer la cotisation ?');
  await b.clic('Payer');
  await b.visible('Saisissez votre code PIN pour confirmer');
  await b.capture('04a-code-pin');
  await b.pin();
  await b.visible('Cotisation du tour 1 payée');
  await b.capture('04-cotisation-payee');
  const vue = (await reussir(ben, 'clientTontines')).tontines.find((t) => t.id === voisines.id);
  verifier(vue.moi.prochaine_cotisation?.tour === 2, `après paiement : ${JSON.stringify(vue.moi)}`);
  ok('Ben confirme le paiement et saisit son code PIN : « Cotisation du tour 1 payée », le serveur passe au tour 2');

  // ---------- Dan : rejoindre avec le code ----------
  const d = await ouvrirApp(dan);
  await d.clic('Tontines', 1, true);
  await d.visible('Aucune tontine pour l’instant');
  await d.clic('Rejoindre avec un code');
  await d.accessibilite();
  await d.saisir('Code d’invitation', quartier.code_invitation.toLowerCase());
  await d.clic('Voir la tontine');
  await d.visible('Tontine du quartier');
  await d.visible('Règlement');
  await d.capture('05-rejoindre-reglement');
  await d.clic('J’ai lu le règlement');
  await d.clic('Demander à rejoindre');
  await d.visible('Demande envoyée');
  await d.capture('06-demande-envoyee');
  ok('Dan saisit le code (en minuscules), voit la tontine et son règlement, l’accepte et envoie sa demande');

  // ---------- Ben : accepter Dan ----------
  await b.app.reload({ waitUntil: 'domcontentloaded', timeout: 120000 });
  await pause(6000);
  await b.accessibilite();
  await b.deverrouiller();
  await b.visible(`Bonjour ${ben.prenom}`);
  await b.clic('Tontines', 1, true);
  await b.clic('Tontine du quartier');
  await b.visible('Demandes à valider (1)');
  await b.capture('07-demande-a-valider');
  await b.clic(`Accepter ${dan.nom}`);
  await b.visible('fait partie de la tontine');
  await b.capture('08-membre-accepte');
  const q = (await reussir(dan, 'clientTontines')).tontines.find((t) => t.id === quartier.id);
  verifier(q.est_membre && q.moi.garantie_a_verser === 10000, `Dan membre : ${JSON.stringify(q)}`);
  ok('Ben voit « Demandes à valider (1) » avec le numéro de Dan, l’accepte : Dan est membre et doit verser sa garantie');

  verifier(erreurs.length === 0, `erreurs dans l’application :\n${erreurs.join('\n')}`);
} finally {
  await restaurerOffre();
  await browser.close();
}
console.log(`\nParcours tontines dans l’application : tout est conforme (captures dans ${OUT}).`);
