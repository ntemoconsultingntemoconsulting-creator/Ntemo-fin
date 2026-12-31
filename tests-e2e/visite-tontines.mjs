// Visite de la création d'une tontine dans l'application client (web, émulateurs) : formulaire
// (cotisation saisie, règles calculées), puis page de la tontine avec son code d'invitation.
// Une capture par écran, pour la revue de l'interface. Prérequis : comme visite-app.mjs.
// Captures : tests-e2e/captures/tontines-*.png
import puppeteer from 'puppeteer-core';
import { exigerEmulateurs } from './garde.mjs';
import { ouvrirApp, pause } from './outils-app.mjs';
import { clientVerifie, FIRESTORE, json, owner } from './outils-client.mjs';

await exigerEmulateurs(process.env.BASE_URL ?? 'http://localhost:5173');
// L'offre gratuite de démonstration ne permet pas de créer une tontine : on l'ouvre le temps de la
// visite (comme parcours-tontines-app.mjs), puis on la remet en état.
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
  const client = await clientVerifie('067', 'Lina');
  const a = await ouvrirApp(browser, client, { prefixe: 'tontines', erreurs });
  const ecran = async (nom, attendre) => {
    if (attendre) await a.visible(attendre, 15000);
    await pause(900);
    await a.capture(nom);
    console.log(`✔ ${nom}${erreurs.length ? ` (${erreurs.length} erreur(s) dans la page)` : ''}`);
  };

  await a.visible('Solde total épargné');
  await a.clic('Tontines', 1, true);
  await a.accessibilite();
  await ecran('01-vide', 'Aucune tontine');

  await a.clic('Créer une tontine', 1, true);
  await a.accessibilite();
  await a.saisir('Nom de la tontine', 'Tontine de la famille');
  await a.saisir('Cotisation par tour', '15000');
  await a.clic('Un membre de plus');
  await ecran('02-creation', 'Règles appliquées');

  await a.clic('Créer la tontine', 1, true);
  await a.accessibilite();
  await ecran('03-detail', 'Code d’invitation');
} finally {
  await restaurerOffre();
}
console.log(erreurs.length ? `Erreurs dans la page :\n${erreurs.join('\n')}` : 'Aucune erreur dans la page.');
await browser.close();
