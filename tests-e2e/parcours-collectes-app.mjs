// Parcours « collectes » dans la vraie application (Flutter web, émulateurs) [COT-01..06] :
// - Awa crée une collecte dans l'application, avec Ben comme validateur, et voit le code à partager ;
// - Dan contribue avec ce code (montant, code PIN) ;
// - Awa demande un retrait (code PIN) ; Ben voit « retrait à valider » et l'approuve (code PIN) ;
//   l'argent arrive sur l'épargne d'Awa, moins la commission.
// Prérequis : comme parcours-app-mobile.mjs (application lancée sur le port 5180, APP_URL).

import puppeteer from 'puppeteer-core';
import { exigerEmulateurs } from './garde.mjs';
import { ouvrirApp as ouvrir, OUT, pause } from './outils-app.mjs';
import { clientVerifie, ok, reference, reussir, solde, verifier } from './outils-client.mjs';

const BASE = process.env.BASE_URL ?? 'http://localhost:5173';
const APP = process.env.APP_URL ?? 'http://127.0.0.1:5180';
await exigerEmulateurs(BASE);

const [awa, ben, cle, dan] = [await clientVerifie('061', 'Awa'), await clientVerifie('052', 'Ben'), await clientVerifie('063', 'Clé'), await clientVerifie('054', 'Dan')];
const TITRE = 'Mariage de Grâce et Paul';
const browser = await puppeteer.launch({ executablePath: process.env.CHROME ?? '/usr/bin/google-chrome', headless: true, args: ['--no-sandbox'] });
const erreurs = [];
const ouvrirApp = (client) => ouvrir(browser, client, { app: APP, prefixe: 'collectes-app', erreurs });
const collecte = async (qui) => (await reussir(qui, 'clientCollectes')).collectes.find((c) => c.titre === TITRE);

try {
  // ---------- Awa crée la collecte ----------
  const a = await ouvrirApp(awa);
  await a.clic('Collectes', 1, true);
  await a.visible('Aucune collecte pour l’instant');
  await a.clic('Créer une collecte');
  await a.accessibilite();
  await a.saisir('Titre', TITRE);
  await a.saisir('Numéro du validateur', ben.numero);
  await a.capture('01-creation');
  await a.clic('Créer la collecte');
  await a.visible('Collecte créée', 30000);
  const c = await collecte(awa);
  verifier(c?.role === 'TRESORIER' && c.validateur === ben.nom, `collecte créée : ${JSON.stringify(c)}`);
  await a.visible(c.code_invitation);
  await a.capture('02-creee-code');
  ok(`Awa crée « ${TITRE} » dans l’application, Ben validateur ; le code ${c.code_invitation} est affiché à partager`);

  // ---------- Dan contribue avec le code ----------
  const d = await ouvrirApp(dan);
  await d.clic('Collectes', 1, true);
  await d.clic('Contribuer avec un code');
  await d.accessibilite();
  await d.saisir('Code de la collecte', c.code_invitation.toLowerCase());
  await d.clic('Voir la collecte');
  await d.visible(TITRE);
  await d.accessibilite();
  await d.saisir('Montant de votre contribution', '15000');
  await d.capture('03-contribuer');
  await d.clic('Contribuer', 1, true);
  await d.visible('Saisissez votre code PIN');
  await d.pin();
  await d.visible('Merci ! Votre contribution', 30000);
  await d.capture('04-contribution-faite');
  verifier((await solde(dan)) === 35000, 'épargne de Dan débitée de 15 000');
  ok('Dan saisit le code, voit la collecte, contribue 15 000 avec son code PIN : « Merci ! Votre contribution… »');

  // ---------- Awa demande un retrait ----------
  await reussir(cle, 'clientContribuer', { code: c.code_invitation, reference: reference(), montant: 30000 });
  await a.clic('Retour', 1, true);
  await pause(2000);
  await a.accessibilite();
  await a.clic(TITRE);
  await a.visible('Demander un retrait');
  await a.clic('Demander un retrait');
  await a.accessibilite();
  await a.saisir('Montant versé sur votre épargne', '20000');
  await a.saisir('Motif', 'Location de la salle');
  await a.capture('05-demande-retrait');
  await a.clic('Envoyer au validateur');
  await a.pin();
  await a.visible(`Demande envoyée à ${ben.nom}`, 30000);
  ok('Awa demande un retrait de 20 000 (commission 200 affichée) et confirme avec son code PIN : la demande part chez Ben');

  // ---------- Ben approuve ----------
  const avant = await solde(awa);
  const b = await ouvrirApp(ben);
  await b.clic('Collectes', 1, true);
  await b.visible('1 retrait à valider');
  await b.capture('06-liste-a-valider');
  await b.clic(TITRE);
  await b.visible('Location de la salle');
  await b.capture('07-retrait-a-valider');
  await b.clic('Approuver', 1, true);
  await b.pin();
  await b.visible('Retrait approuvé.', 30000);
  await b.capture('08-retrait-approuve');
  const apres = await collecte(awa);
  verifier((await solde(awa)) === avant + 20000 && apres.solde === 45000 - 20200 && apres.retraits[0].statut === 'EXECUTE', `après l’approbation : ${JSON.stringify(apres)}`);
  ok('Ben voit « 1 retrait à valider », l’approuve avec son code PIN : 20 000 sur l’épargne d’Awa, 24 800 restent dans la collecte');

  verifier(erreurs.length === 0, `erreurs dans l’application :\n${erreurs.join('\n')}`);
} catch (e) {
  // Capture de chaque page ouverte pour comprendre l'échec.
  for (const [i, page] of (await browser.pages()).entries()) await page.screenshot({ path: `${OUT}collectes-app-echec-${i}.png` }).catch(() => {});
  throw e;
} finally {
  await browser.close();
}
console.log(`\nParcours collectes dans l’application : tout est conforme (captures dans ${OUT}).`);
