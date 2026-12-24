// Visite de l'accueil de l'application, pour juger le design : captures dans tests-e2e/captures/
// (accueil-*.png). Deux clients : Awa, compte ouvert sans rien d'autre ; Ben, avec deux coffres,
// une tontine dont la cotisation est due et une invitation reçue.
// Prérequis : émulateurs, seeds, portail (BASE_URL) et application (APP_URL) en mode émulateur.
import puppeteer from 'puppeteer-core';
import { exigerEmulateurs } from './garde.mjs';
import { ouvrirApp as ouvrirApp_, pause } from './outils-app.mjs';
import { clientVerifie, FIRESTORE, jour, json, ok, owner, reference, reussir } from './outils-client.mjs';

const BASE = process.env.BASE_URL ?? 'http://localhost:5173';
await exigerEmulateurs(BASE);

const [awa, ben, cle, dan] = [await clientVerifie('061', 'Awa'), await clientVerifie('052', 'Ben'), await clientVerifie('063', 'Clé'), await clientVerifie('054', 'Dan')];
const requete = await json(await fetch(`${FIRESTORE}:runQuery`, {
  method: 'POST', headers: owner,
  body: JSON.stringify({ structuredQuery: { from: [{ collectionId: 'offres' }], where: { fieldFilter: { field: { fieldPath: 'code' }, op: 'EQUAL', value: { stringValue: 'GRATUIT' } } }, limit: 1 } }),
}));
const offre = requete.corps.find?.((x) => x.document)?.document ?? null;
const OFFRE = offre ? `http://127.0.0.1:8080/v1/${offre.name}` : `${FIRESTORE}/offres/test-gratuit-visite-accueil`;
await fetch(`${OFFRE}?updateMask.fieldPaths=droits&updateMask.fieldPaths=code`, {
  method: 'PATCH', headers: owner,
  body: JSON.stringify({ fields: { code: { stringValue: 'GRATUIT' }, droits: { mapValue: { fields: { ...(offre?.fields?.droits?.mapValue?.fields ?? {}), CREER_TONTINE_MAX: { nullValue: null } } } } } }),
});
const restaurerOffre = () =>
  offre
    ? fetch(`${OFFRE}?updateMask.fieldPaths=droits`, { method: 'PATCH', headers: owner, body: JSON.stringify({ fields: { droits: offre.fields?.droits ?? { mapValue: { fields: {} } } } }) })
    : fetch(OFFRE, { method: 'DELETE', headers: owner });

const browser = await puppeteer.launch({ executablePath: process.env.CHROME ?? '/usr/bin/google-chrome', headless: true, args: ['--no-sandbox'] });
const erreurs = [];
try {
  // Ben : deux coffres, une tontine démarrée aujourd'hui (cotisation due), une invitation de Clé.
  await reussir(ben, 'clientCreerCoffre', { reference: reference(), nom: 'Voyage à Pointe-Noire', categorie: 'VOYAGE', objectif: 40000, bloque: false });
  await reussir(ben, 'clientCreerCoffre', { reference: reference(), nom: 'Études des enfants', categorie: 'ETUDES', bloque: false });
  const compte = await reussir(ben, 'clientCompte');
  const voyage = compte.liste_coffres.find((k) => k.categorie === 'VOYAGE');
  await reussir(ben, 'clientAlimenterCoffre', { reference: reference(), coffre_id: voyage.id, montant: 12000 });
  const t = await reussir(awa, 'clientCreerTontine', { reference: reference(), nom: 'Tontine des voisines', description: null, montant_cotisation: 5000, frequence: 'HEBDOMADAIRE', nb_membres: 3, mode_ordre: 'FIXE' });
  for (const c of [ben, dan]) {
    await reussir(c, 'clientRejoindreTontine', { code: t.code_invitation, accepte_reglement: true });
    await reussir(awa, 'clientDeciderMembre', { tontine_id: t.id, uid: c.uid, accepter: true });
  }
  for (const c of [awa, ben, dan]) await reussir(c, 'clientVerserGarantie', { tontine_id: t.id });
  await reussir(awa, 'clientDemarrerTontine', { tontine_id: t.id, date_debut: jour() });
  const t2 = await reussir(cle, 'clientCreerTontine', { reference: reference(), nom: 'Amis du quartier', description: null, montant_cotisation: 10000, frequence: 'MENSUELLE', nb_membres: 5, mode_ordre: 'FIXE' });
  await reussir(cle, 'clientInviterTontine', { tontine_id: t2.id, telephone: `+242${ben.numero}` });
  ok('Ben : 2 coffres, une cotisation due, une invitation');

  const b = await ouvrirApp_(browser, ben, { prefixe: 'accueil', erreurs });
  await b.visible('Tontine des voisines', 30000);
  await pause(1500);
  await b.capture('ben-1-haut');
  await b.app.evaluate(() => window.scrollBy(0, 600));
  await b.app.mouse.move(200, 600);
  await b.app.mouse.wheel({ deltaY: 700 });
  await pause(900);
  await b.capture('ben-2-bas');

  const a = await ouvrirApp_(browser, awa, { prefixe: 'accueil', erreurs });
  await a.visible('Bonjour Awa', 30000);
  await pause(1500);
  await a.capture('awa-1');
  ok('captures : tests-e2e/captures/accueil-*.png');
  if (erreurs.length) console.log('Erreurs console :', erreurs.join(' | '));
} finally {
  await restaurerOffre();
  await browser.close();
}
