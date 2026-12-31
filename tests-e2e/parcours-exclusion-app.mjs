// Parcours « prélèvement automatique et exclusion » dans la vraie application (Flutter web,
// émulateurs). La tontine est montée par les appels de l'application, puis son calendrier est reculé
// (tour 1 impayé par Dan, seuil ramené à 1 retard). Dans l'interface :
// - Ben active le prélèvement automatique : accord expliqué, puis code PIN ;
// - Awa, la créatrice, voit « Retards répétés », confirme l'exclusion de Dan ; le cycle passe à 3 tours ;
// - Dan voit qu'il est exclu, sans bouton de paiement.
// Prérequis : émulateurs, seeds, portail (BASE_URL) et application (APP_URL) en mode émulateur.
import puppeteer from 'puppeteer-core';
import { exigerEmulateurs } from './garde.mjs';
import { ouvrirApp as ouvrirApp_ } from './outils-app.mjs';
import { clientVerifie, FIRESTORE, jour, json, ok, owner, reference, reussir, solde, verifier } from './outils-client.mjs';

const BASE = process.env.BASE_URL ?? 'http://localhost:5173';
await exigerEmulateurs(BASE);

const [awa, ben, cle, dan] = [await clientVerifie('061', 'Awa'), await clientVerifie('052', 'Ben'), await clientVerifie('063', 'Clé'), await clientVerifie('054', 'Dan')];
const requete = await json(await fetch(`${FIRESTORE}:runQuery`, {
  method: 'POST', headers: owner,
  body: JSON.stringify({ structuredQuery: { from: [{ collectionId: 'offres' }], where: { fieldFilter: { field: { fieldPath: 'code' }, op: 'EQUAL', value: { stringValue: 'GRATUIT' } } }, limit: 1 } }),
}));
const offre = requete.corps.find?.((x) => x.document)?.document ?? null;
const OFFRE = offre ? `http://127.0.0.1:8080/v1/${offre.name}` : `${FIRESTORE}/offres/test-gratuit-exclusion-app`;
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
const ouvrirApp = (client) => ouvrirApp_(browser, client, { prefixe: 'exclusion', erreurs });
const NOM = 'Tontine du marché';

try {
  const t0 = await reussir(awa, 'clientCreerTontine', {
    reference: reference(), nom: NOM, description: null, montant_cotisation: 10000, frequence: 'HEBDOMADAIRE', nb_membres: 4, mode_ordre: 'FIXE',
  });
  for (const c of [ben, cle, dan]) {
    await reussir(c, 'clientRejoindreTontine', { code: t0.code_invitation, accepte_reglement: true });
    await reussir(awa, 'clientDeciderMembre', { tontine_id: t0.id, uid: c.uid, accepter: true });
  }
  for (const c of [awa, ben, cle, dan]) await reussir(c, 'clientVerserGarantie', { tontine_id: t0.id });
  await reussir(awa, 'clientDemarrerTontine', { tontine_id: t0.id, date_debut: jour() });
  for (const c of [awa, cle]) await reussir(c, 'clientCotiser', { tontine_id: t0.id });
  ok(`« ${NOM} » démarrée (4 membres) ; Awa et Clé ont payé le tour 1, Ben et Dan pas encore`);

  // ---------- Ben active le prélèvement automatique ----------
  const b = await ouvrirApp(ben);
  await b.clic('Tontines', 1, true);
  await b.clic(NOM);
  await b.visible('Prélèvement automatique');
  await b.capture('01-interrupteur');
  await b.clic('Prélèvement automatique');
  await b.visible('Prélever mes cotisations automatiquement ?');
  await b.capture('02-accord');
  await b.clic('Activer', 1, true);
  await b.visible('Saisissez votre code PIN pour donner votre accord');
  await b.pin();
  await b.visible('Prélèvement automatique activé');
  await b.capture('03-active');
  verifier((await solde(ben)) === 30000, `tour 1 prélevé aussitôt : ${await solde(ben)}`);
  ok('Ben : interrupteur « Prélèvement automatique », accord expliqué (sans autre confirmation, rappel la veille, nouvel essai pendant la grâce), code PIN, activé ; le tour 1 est prélevé aussitôt');

  // ---------- Retards : calendrier reculé de 3 jours, seuil à 1 ----------
  const r = await fetch(`${FIRESTORE}/tontines/${t0.id}?updateMask.fieldPaths=date_debut&updateMask.fieldPaths=nb_retards_avant_exclusion`, {
    method: 'PATCH', headers: owner, body: JSON.stringify({ fields: { date_debut: { stringValue: jour(-3) }, nb_retards_avant_exclusion: { integerValue: '1' } } }),
  });
  verifier(r.ok, 'recul du calendrier');

  // ---------- Awa exclut Dan ----------
  const a = await ouvrirApp(awa);
  await a.clic('Tontines', 1, true);
  await a.clic(NOM);
  await a.visible('Retards répétés');
  await a.visible('Tour 2 sur 4');
  await a.capture('04-retards-repetes');
  await a.clic(`Exclure ${dan.prenom}`);
  await a.visible(`Exclure ${dan.prenom}`);
  await a.visible('son tour sera retiré du cycle');
  await a.capture('05-confirmation');
  await a.clic('Exclure', 1, true);
  await a.visible('est exclu de la tontine');
  await a.visible('Exclu');
  await a.capture('06-exclu');
  ok('Awa : section « Retards répétés », confirmation qui explique les conséquences, Dan exclu et marqué « Exclu »');

  // ---------- Dan voit qu'il est exclu ----------
  const d = await ouvrirApp(dan);
  await d.clic('Tontines', 1, true);
  await d.clic(NOM);
  await d.visible('Tour 2 sur 3');
  await d.visible('Vous êtes exclu de la tontine');
  await d.visible('il ne reste rien à vous rendre');
  const page = await d.app.evaluate(() => [...document.querySelectorAll('flt-semantics')].map((e) => `${e.textContent} ${e.getAttribute('aria-label') ?? ''}`).join(' '));
  verifier(!page.includes('Payer ma cotisation') && !page.includes('Verser ma garantie') && !page.includes('Prélèvement automatique'), 'ni paiement, ni garantie, ni prélèvement pour l’exclu');
  await d.capture('07-vue-exclu');
  ok('Dan : le cycle compte 3 tours au lieu de 4, « Vous êtes exclu de la tontine », sa garantie déjà utilisée pour son retard (rien à rendre), plus de bouton de paiement ni de prélèvement');

  verifier(!erreurs.length, `erreurs console : ${erreurs.join(' | ')}`);
  console.log('\nParcours prélèvement automatique et exclusion dans l’application : OK');
} finally {
  await restaurerOffre();
  await browser.close();
}
