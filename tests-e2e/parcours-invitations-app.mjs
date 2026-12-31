// Invitations par numéro dans la VRAIE application Flutter (version web, mode émulateur).
// Préparation par les appels de l'application (outils-client.mjs) : 4 clients vérifiés, une tontine
// en préparation créée par Ben. Contrôles du serveur, puis dans l'interface :
// - Ben invite Dan et Awa par leur numéro, puis annule l'invitation d'Awa ;
// - Dan voit l'invitation sur l'accueil et dans l'onglet Tontines, lit le règlement et accepte :
//   il est membre tout de suite, sans validation de Ben ;
// - Clé, invitée à son tour, refuse.
// Prérequis : comme parcours-app-mobile.mjs (application lancée sur le port 5180, APP_URL).
import fs from 'node:fs';
import puppeteer from 'puppeteer-core';
import { exigerEmulateurs } from './garde.mjs';
import { ouvrirApp as ouvrirApp_, pause } from './outils-app.mjs';
import { clientVerifie, echouer, FIRESTORE, json, ok, owner, reference, reussir, suffixe, verifier } from './outils-client.mjs';

const BASE = process.env.BASE_URL ?? 'http://localhost:5173';
const APP = process.env.APP_URL ?? 'http://127.0.0.1:5180';
await exigerEmulateurs(BASE);
const OUT = new URL('./captures/', import.meta.url).pathname;
fs.mkdirSync(OUT, { recursive: true });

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
const lisible = (n) => `+242 ${n.slice(0, 2)} ${n.slice(2, 5)} ${n.slice(5, 7)} ${n.slice(7)}`;

const browser = await puppeteer.launch({ executablePath: process.env.CHROME ?? '/usr/bin/google-chrome', headless: true, args: ['--no-sandbox'] });
const erreurs = [];
try {
  const quartier = await reussir(ben, 'clientCreerTontine', {
    nom: 'Tontine du quartier', description: 'Pour la rentrée scolaire', montant_cotisation: 10000, frequence: 'MENSUELLE', nb_membres: 4, mode_ordre: 'FIXE', reference: reference(),
  });
  await reussir(ben, 'clientVerserGarantie', { tontine_id: quartier.id });
  ok(`préparation : « Tontine du quartier » créée par Ben, garantie versée`);

  // ---------- Serveur : règles des invitations ----------
  const inconnu = `06${suffixe}9`; // numéro sans compte NTÊMO
  const avecCompte = await reussir(ben, 'clientInviterTontine', { tontine_id: quartier.id, telephone: cle.numero });
  const sansCompte = await reussir(ben, 'clientInviterTontine', { tontine_id: quartier.id, telephone: inconnu });
  verifier(avecCompte.invitations.length === 1 && sansCompte.invitations.length === 2, `invitations : ${JSON.stringify(sansCompte.invitations)}`);
  verifier(Object.keys(avecCompte).sort().join() === Object.keys(sansCompte).sort().join(), 'réponses de même forme');
  await reussir(ben, 'clientAnnulerInvitation', { tontine_id: quartier.id, telephone: inconnu });
  await reussir(ben, 'clientAnnulerInvitation', { tontine_id: quartier.id, telephone: cle.numero });
  ok('Ben invite un numéro avec compte et un numéro sans compte : même réponse, rien ne trahit qui a un compte ; il annule les deux');
  await echouer(ben, 'clientInviterTontine', { tontine_id: quartier.id, telephone: ben.numero }, /propre numéro/);
  await echouer(dan, 'clientInviterTontine', { tontine_id: quartier.id, telephone: awa.numero }, 'PERMISSION_DENIED');
  await echouer(dan, 'clientRepondreInvitation', { tontine_id: quartier.id, accepter: true, accepte_reglement: true }, /n’existe plus/);
  ok('refusés : s’inviter soi-même, inviter sans être le créateur, accepter une invitation qu’on n’a pas reçue');

  // ---------- Pilotage de l'application ----------
  const ouvrirApp = (client) => ouvrirApp_(browser, client, { app: APP, prefixe: 'invitations-app', erreurs });
  // Le premier caractère tapé se perd parfois : on relit le champ et on recommence si besoin.
  const saisirNumero = async (x, numero) => {
    for (let essai = 0; essai < 3; essai++) {
      await x.saisir('Numéro de la personne', numero);
      const valeur = await x.app.$eval('input[aria-label^="Numéro de la personne"]', (e) => e.value.replace(/\s/g, ''));
      if (valeur === numero) return;
      const h = await x.app.$('input[aria-label^="Numéro de la personne"]');
      await h.click({ clickCount: 3 });
      for (let i = 0; i < 15; i++) await x.app.keyboard.press('Backspace');
    }
    throw new Error(`numéro mal saisi : ${numero}`);
  };

  // ---------- Ben : inviter Dan et Awa, annuler Awa ----------
  const b = await ouvrirApp(ben);
  await b.clic('Tontines', 1, true);
  await b.clic('Tontine du quartier');
  await b.visible('Inviter par numéro');
  await b.capture('01-inviter-par-numero');
  await saisirNumero(b, dan.numero);
  await b.clic('Inviter', 1, true);
  await b.visible(`Invitation envoyée au ${lisible(dan.numero)}`);
  await saisirNumero(b, awa.numero);
  await b.clic('Inviter', 1, true);
  await b.visible('Invitations (2)');
  await b.capture('02-invitations-en-attente');
  ok('Ben saisit le numéro de Dan puis celui d’Awa : « Invitation envoyée », « Invitations (2) » en attente de réponse');
  await b.clic(`Annuler l’invitation au ${lisible(awa.numero)}`);
  await b.visible('Annuler l’invitation ?');
  await b.clic('Annuler l’invitation', 1, true);
  await b.visible(`Invitation au ${lisible(awa.numero)} annulée`);
  await b.visible('Invitations (1)');
  const vueAwa = await reussir(awa, 'clientTontines');
  verifier(vueAwa.invitations.length === 0, `Awa ne voit plus l’invitation : ${JSON.stringify(vueAwa.invitations)}`);
  ok('Ben annule l’invitation d’Awa (avec confirmation) : Awa ne la voit plus');

  // ---------- Dan : voir l'invitation, accepter ----------
  const invitationDan = (await reussir(dan, 'clientTontines')).invitations;
  verifier(invitationDan.length === 1 && invitationDan[0].id === quartier.id, `invitation de Dan : ${JSON.stringify(invitationDan)}`);
  const createur = invitationDan[0].createur_nom;
  const d = await ouvrirApp(dan);
  await d.visible('Invitation à une tontine');
  await d.capture('03-accueil-invitation');
  ok(`Dan, connecté : l’accueil affiche « Invitation à une tontine » (${createur} vous invite dans Tontine du quartier)`);
  await d.clic('Tontines', 1, true);
  await d.visible('Invitations (1)');
  await d.capture('04-liste-invitations');
  await d.clic(`${createur} vous invite dans Tontine du quartier`);
  await d.visible('Règlement');
  await d.visible('Accepter et rejoindre');
  await d.capture('05-invitation-reglement');
  await d.clic('J’ai lu le règlement');
  await d.clic('Accepter et rejoindre');
  await d.visible('Verser ma garantie');
  await d.capture('06-membre');
  const q = (await reussir(dan, 'clientTontines')).tontines.find((t) => t.id === quartier.id);
  verifier(q?.est_membre && q.moi.garantie_a_verser === 10000, `Dan membre : ${JSON.stringify(q)}`);
  const vueBen = (await reussir(ben, 'clientTontines')).tontines.find((t) => t.id === quartier.id);
  verifier(vueBen.invitations.length === 0 && vueBen.membres.length === 2, `côté Ben : ${JSON.stringify({ invitations: vueBen.invitations, membres: vueBen.membres.length })}`);
  ok('Dan lit le règlement, l’accepte et rejoint : membre tout de suite, garantie de 10 000 FCFA à verser ; l’invitation disparaît chez Ben');

  // ---------- Clé : refuser ----------
  await reussir(ben, 'clientInviterTontine', { tontine_id: quartier.id, telephone: cle.numero });
  const c = await ouvrirApp(cle);
  await c.clic('Tontines', 1, true);
  await c.visible('Invitations (1)');
  await c.clic(`${createur} vous invite dans Tontine du quartier`);
  await c.clic('Refuser', 1, true);
  await c.visible('Refuser l’invitation ?');
  await c.capture('07-refuser');
  await c.clic('Refuser', 1, true);
  await c.visible('Invitation refusée');
  await pause(500);
  const vueCle = await reussir(cle, 'clientTontines');
  verifier(vueCle.invitations.length === 0 && vueCle.tontines.length === 0, `Clé après refus : ${JSON.stringify(vueCle)}`);
  const finBen = (await reussir(ben, 'clientTontines')).tontines.find((t) => t.id === quartier.id);
  verifier(finBen.invitations.length === 0 && finBen.membres.length === 2, 'Clé n’est pas membre, plus d’invitation');
  ok('Clé, invitée à son tour, refuse (avec confirmation) : « Invitation refusée », elle n’est pas membre');

  verifier(erreurs.length === 0, `erreurs dans l’application :\n${erreurs.join('\n')}`);
} finally {
  await restaurerOffre();
  await browser.close();
}
console.log(`\nParcours des invitations dans l’application : tout est conforme (captures dans ${OUT}).`);
