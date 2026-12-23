// Notifications dans la VRAIE application Flutter (version web, mode émulateur). Les émulateurs
// n'envoient pas de notification push : on vérifie les notifications gardées par le serveur, la
// cloche, la liste, et le message qui s'affiche quand une notification arrive application ouverte.
// - Ben invite Dan : Dan est prévenu (déclencheur), le voit à la cloche, ouvre l'invitation depuis la
//   liste et accepte ; Ben est prévenu.
// - Ben a l'application ouverte quand Awa demande à rejoindre avec le code : un message « Nouvelle
//   demande » s'affiche, « Voir » ouvre la tontine ; Ben accepte, Awa est prévenue.
// Prérequis : comme parcours-app-mobile.mjs (application lancée sur le port 5180, APP_URL).
import fs from 'node:fs';
import puppeteer from 'puppeteer-core';
import { exigerEmulateurs } from './garde.mjs';
import { ouvrirApp as ouvrirApp_, pause } from './outils-app.mjs';
import { clientVerifie, FIRESTORE, json, ok, owner, reference, reussir, verifier } from './outils-client.mjs';

const BASE = process.env.BASE_URL ?? 'http://localhost:5173';
const APP = process.env.APP_URL ?? 'http://127.0.0.1:5180';
await exigerEmulateurs(BASE);
const OUT = new URL('./captures/', import.meta.url).pathname;
fs.mkdirSync(OUT, { recursive: true });

// ---------- Préparation ----------
const [awa, ben, dan] = [await clientVerifie('061', 'Awa'), await clientVerifie('052', 'Ben'), await clientVerifie('054', 'Dan')];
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

/** Notifications gardées pour ce client (lecture directe, comme le serveur). */
async function notifications(qui) {
  const r = await json(await fetch(`${FIRESTORE}/utilisateurs/${qui.uid}/notifications?pageSize=100`, { headers: owner }));
  return (r.corps.documents ?? []).map((d) => ({
    id: d.name.split('/').pop(),
    type: d.fields.type?.stringValue,
    titre: d.fields.titre?.stringValue,
    corps: d.fields.corps?.stringValue,
    lue: d.fields.lue?.booleanValue,
  }));
}
/** Attend une notification de ce type (le déclencheur de l'invitation part après la réponse). */
async function attendreNotification(qui, type, delai = 30000) {
  for (const fin = Date.now() + delai; Date.now() < fin; await pause(500)) {
    const n = (await notifications(qui)).find((x) => x.type === type);
    if (n) return n;
  }
  throw new Error(`${qui.prenom} : pas de notification ${type}`);
}

const browser = await puppeteer.launch({ executablePath: process.env.CHROME ?? '/usr/bin/google-chrome', headless: true, args: ['--no-sandbox'] });
const erreurs = [];
try {
  const quartier = await reussir(ben, 'clientCreerTontine', {
    nom: 'Tontine du quartier', montant_cotisation: 10000, frequence: 'MENSUELLE', nb_membres: 4, mode_ordre: 'FIXE', reference: reference(),
  });
  ok('préparation : « Tontine du quartier » créée par Ben');

  // ---------- Serveur : invitation → Dan prévenu ----------
  await reussir(ben, 'clientInviterTontine', { tontine_id: quartier.id, telephone: dan.numero });
  const invitation = await attendreNotification(dan, 'TONTINE_INVITATION');
  verifier(invitation.corps.includes('« Tontine du quartier »') && !invitation.lue && !/FCFA/.test(invitation.corps), JSON.stringify(invitation));
  ok(`Ben invite Dan : Dan reçoit « ${invitation.titre} : ${invitation.corps} » (sans montant)`);

  const ouvrirApp = (client) => ouvrirApp_(browser, client, { app: APP, prefixe: 'notifications-app', erreurs });

  // ---------- Dan : la cloche, la liste, l'invitation ----------
  const d = await ouvrirApp(dan);
  // L'invitation, et l'alerte « nouvel appareil » de cette connexion par le navigateur.
  await d.visible('Notifications, 2 non lues');
  await d.capture('01-cloche');
  await d.clic('Notifications, 2 non lues');
  await d.visible('Non lue. Invitation à une tontine');
  await d.capture('02-liste');
  ok('Dan, connecté : la cloche annonce « 2 non lues » (l’invitation et l’alerte de cette connexion) ; la liste montre l’invitation, marquée non lue');
  await d.clic('Non lue. Invitation à une tontine');
  await d.visible('Accepter et rejoindre');
  await d.capture('03-invitation-ouverte');
  // L'appel part en arrière-plan (fonction parfois froide dans l'émulateur) : on attend qu'il aboutisse.
  let lue = false;
  for (let i = 0; i < 40 && !lue; i++, await pause(500)) lue = (await notifications(dan)).find((x) => x.id === invitation.id)?.lue === true;
  verifier(lue, 'notification marquée lue');
  ok('Dan touche la notification : l’invitation s’ouvre, la notification est marquée lue');
  await d.clic('J’ai lu le règlement');
  await d.clic('Accepter et rejoindre');
  await d.visible('Verser ma garantie');
  const acceptee = await attendreNotification(ben, 'TONTINE_INVITATION_ACCEPTEE');
  verifier(acceptee.corps.startsWith(`${dan.prenom} `) && acceptee.corps.includes('a rejoint'), JSON.stringify(acceptee));
  ok(`Dan accepte : Ben reçoit « ${acceptee.corps} »`);

  // ---------- Ben, application ouverte : demande d'Awa en direct ----------
  const b = await ouvrirApp(ben);
  await b.visible('Notifications, 2 non lues');
  await reussir(awa, 'clientRejoindreTontine', { code: quartier.code_invitation, accepte_reglement: true });
  await b.visible('Nouvelle demande', 30000);
  await b.capture('04-message-en-direct');
  ok('Ben a l’application ouverte quand Awa demande à rejoindre : le message « Nouvelle demande » s’affiche aussitôt');
  await b.visible('Notifications, 3 non lues');
  await b.clic('Voir', 1, true);
  await b.visible('Demandes à valider (1)');
  await b.capture('05-demande-depuis-message');
  ok('« Voir » ouvre la tontine : « Demandes à valider (1) » ; la cloche est passée à 3 non lues');
  await b.clic(`Accepter ${awa.nom}`);
  await b.visible('fait partie de la tontine');
  const membre = await attendreNotification(awa, 'TONTINE_DEMANDE_ACCEPTEE');
  ok(`Ben accepte Awa : Awa reçoit « ${membre.titre} : ${membre.corps} »`);

  // ---------- Lues et non lues ----------
  let n = [];
  for (let i = 0; i < 40; i++, await pause(500)) {
    n = await notifications(ben);
    if (n.filter((x) => !x.lue && !x.type.startsWith('SECURITE_')).length === 1) break;
  }
  verifier(n.filter((x) => !x.lue && !x.type.startsWith('SECURITE_')).length === 1, `Ben : une seule non lue hors sécurité (l’invitation acceptée) : ${JSON.stringify(n)}`);
  ok('la demande ouverte depuis le message est marquée lue ; il reste chez Ben l’invitation acceptée, non lue (hors alertes de sécurité)');

  verifier(erreurs.length === 0, `erreurs dans l’application :\n${erreurs.join('\n')}`);
} finally {
  await restaurerOffre();
  await browser.close();
}
console.log(`\nParcours des notifications dans l’application : tout est conforme (captures dans ${OUT}).`);
