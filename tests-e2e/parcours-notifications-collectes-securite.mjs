// Notifications des collectes et alertes de sécurité, dans la VRAIE application Flutter (version web,
// mode émulateur). Les émulateurs n'envoient pas de push : on vérifie les notifications gardées par
// le serveur, la liste, l'ouverture de l'écran visé et le message affiché application ouverte.
// Collectes : Awa trésorière, Ben validateur, Clé et Dan contributeurs (Dan anonyme).
// Sécurité : nouvel appareil, code PIN changé, alerte ouverte sur l'écran « Sécurité du compte ».
// Prérequis : comme parcours-app-mobile.mjs (application lancée sur le port 5180, APP_URL).
import puppeteer from 'puppeteer-core';
import { exigerEmulateurs } from './garde.mjs';
import { ouvrirApp as ouvrir, OUT, pause } from './outils-app.mjs';
import { clientVerifie, FIRESTORE, json, nouvelAppareil, ok, owner, reference, reussir, verifier } from './outils-client.mjs';

const BASE = process.env.BASE_URL ?? 'http://localhost:5173';
const APP = process.env.APP_URL ?? 'http://127.0.0.1:5180';
await exigerEmulateurs(BASE);

const [awa, ben, cle, dan] = [await clientVerifie('061', 'Awa'), await clientVerifie('052', 'Ben'), await clientVerifie('063', 'Clé'), await clientVerifie('054', 'Dan')];
const TITRE = 'Mariage de Grâce et Paul';

/** Notifications gardées pour ce client (lecture directe, comme le serveur). */
async function notifications(qui) {
  const r = await json(await fetch(`${FIRESTORE}/utilisateurs/${qui.uid}/notifications?pageSize=100`, { headers: owner }));
  return (r.corps.documents ?? []).map((d) => ({
    id: d.name.split('/').pop(), type: d.fields.type?.stringValue, titre: d.fields.titre?.stringValue, corps: d.fields.corps?.stringValue, lue: d.fields.lue?.booleanValue,
  }));
}
/** Attend la n-ième notification de ce type pour ce client. */
async function attendre(qui, type, n = 1, delai = 30000) {
  for (const fin = Date.now() + delai; Date.now() < fin; await pause(500)) {
    const l = (await notifications(qui)).filter((x) => x.type === type);
    if (l.length >= n) return l;
  }
  throw new Error(`${qui.prenom} : ${n} notification(s) ${type} attendue(s)`);
}
const sansMontant = (n) => verifier(!/FCFA|\d{3} \d{3}/.test(n.corps), `montant dans « ${n.corps} »`);

const browser = await puppeteer.launch({ executablePath: process.env.CHROME ?? '/usr/bin/google-chrome', headless: true, args: ['--no-sandbox'] });
const erreurs = [];
const ouvrirApp = (client) => ouvrir(browser, client, { app: APP, prefixe: 'notif-collectes', erreurs });

try {
  // ---------- Collectes (serveur) ----------
  let c = await reussir(awa, 'clientCreerCollecte', { reference: reference(), titre: TITRE, categorie: 'MARIAGE', afficher_montants: true, validateur_telephone: `+242${ben.numero}` });
  const [val] = await attendre(ben, 'COLLECTE_VALIDATEUR');
  sansMontant(val);
  ok(`Awa crée « ${TITRE} » avec Ben comme validateur : Ben reçoit « ${val.corps} »`);

  await reussir(cle, 'clientContribuer', { code: c.code_invitation, reference: reference(), montant: 30000 });
  await reussir(dan, 'clientContribuer', { code: c.code_invitation, reference: reference(), montant: 15000, anonyme: true });
  const contributions = await attendre(awa, 'COLLECTE_CONTRIBUTION', 2);
  verifier(contributions.some((n) => n.corps.startsWith(`${cle.prenom} `)), `contribution de Clé : ${JSON.stringify(contributions)}`);
  verifier(contributions.some((n) => n.corps.startsWith('Une contribution anonyme')) && !contributions.some((n) => n.corps.includes(dan.prenom)), 'contribution anonyme sans nom');
  contributions.forEach(sansMontant);
  ok('Clé contribue, Dan contribue en anonyme : Awa reçoit « Clé … a contribué » et « Une contribution anonyme… », sans montant ni nom de Dan');

  c = await reussir(awa, 'clientDemanderRetrait', { collecte_id: c.id, reference: reference(), montant: 10000, motif: 'Acompte de la salle' });
  const [aApprouver] = await attendre(ben, 'COLLECTE_RETRAIT_A_APPROUVER');
  ok(`Awa demande un retrait : Ben reçoit « ${aApprouver.corps} »`);

  // ---------- Ben : ouvrir la demande depuis la liste ----------
  const b = await ouvrirApp(ben);
  // Validateur, retrait à approuver, et l'alerte « nouvel appareil » de cette connexion par le navigateur.
  await b.visible('Notifications, 3 non lues');
  await b.clic('Notifications, 3 non lues');
  await b.visible('Non lue. Retrait à approuver');
  await b.capture('01-liste-validateur');
  await b.clic('Non lue. Retrait à approuver');
  await b.visible('Retrait à valider', 30000);
  await b.visible('Approuver');
  await b.capture('02-retrait-a-valider');
  ok('Ben touche « Retrait à approuver » : la collecte s’ouvre sur le retrait à valider (Refuser / Approuver)');

  await reussir(ben, 'clientDeciderRetrait', { collecte_id: c.id, retrait_id: c.retraits[0].id, approuver: false, motif: 'Montant à revoir' });
  const [refus] = await attendre(awa, 'COLLECTE_RETRAIT_REFUSE');
  verifier(refus.corps.includes(`par ${ben.nom}`), refus.corps);
  c = await reussir(awa, 'clientDemanderRetrait', { collecte_id: c.id, reference: reference(), montant: 8000, motif: 'Acompte de la salle' });
  const r2 = c.retraits.find((r) => r.statut === 'VALIDE_TRESORIER');
  await reussir(ben, 'clientDeciderRetrait', { collecte_id: c.id, retrait_id: r2.id, approuver: true });
  const [paye] = await attendre(awa, 'COLLECTE_RETRAIT_PAYE');
  sansMontant(paye);
  ok(`Ben refuse puis approuve un second retrait : Awa reçoit « ${refus.titre} » puis « ${paye.corps} »`);

  // ---------- Awa : message en direct, puis clôture ----------
  const a = await ouvrirApp(awa);
  await a.clic('Collectes', 1, true);
  await a.visible(TITRE);
  await reussir(cle, 'clientContribuer', { collecte_id: c.id, reference: reference(), montant: 5000 });
  await a.visible('Nouvelle contribution', 30000);
  await a.capture('03-message-contribution');
  ok('Awa a l’onglet Collectes ouvert quand Clé contribue de nouveau : le message « Nouvelle contribution » s’affiche aussitôt');

  await reussir(awa, 'clientCloturerCollecte', { collecte_id: c.id });
  for (const qui of [ben, cle, dan]) await attendre(qui, 'COLLECTE_CLOSE');
  verifier(!(await notifications(awa)).some((n) => n.type === 'COLLECTE_CLOSE'), 'la trésorière ne se notifie pas elle-même');
  ok('Awa clôt la collecte : Ben, Clé et Dan reçoivent « Collecte close » ; pas Awa');

  // ---------- Sécurité ----------
  const avant = (await notifications(awa)).filter((n) => n.type === 'SECURITE_NOUVEL_APPAREIL').length;
  await reussir(awa, 'clientEnregistrerAppareil', { appareil_id: nouvelAppareil(), nom: 'Téléphone inconnu', plateforme: 'android' });
  const nouveaux = await attendre(awa, 'SECURITE_NOUVEL_APPAREIL', avant + 1);
  verifier(nouveaux.some((n) => n.corps.startsWith('« Téléphone inconnu » vient de se connecter')), JSON.stringify(nouveaux));
  ok('un appareil « Téléphone inconnu » se connecte au compte d’Awa : alerte « Nouvel appareil connecté »');

  await a.visible('Nouvel appareil connecté', 30000);
  await a.capture('04-alerte-securite');
  await a.clic('Voir', 1, true);
  await a.visible('Sécurité du compte');
  await a.visible('Téléphone inconnu');
  await a.capture('05-ecran-securite');
  ok('Awa, application ouverte : le message « Nouvel appareil connecté » s’affiche ; « Voir » ouvre « Sécurité du compte », où l’appareil apparaît');

  await reussir(awa, 'clientChangerPin', { appareil_id: awa.preuve.appareil_id, ancien: awa.preuve.pin, nouveau: '1470' });
  awa.preuve.pin = '1470';
  const [pin] = await attendre(awa, 'SECURITE_PIN_CHANGE');
  await a.visible('Code PIN modifié', 30000);
  ok(`son code PIN change ailleurs : « ${pin.corps} », affiché aussi dans l’application`);

  verifier(erreurs.length === 0, `erreurs dans l’application :\n${erreurs.join('\n')}`);
} finally {
  await browser.close();
}
console.log(`\nNotifications des collectes et de la sécurité : tout est conforme (captures dans ${OUT}).`);
