// Visite des coffres dans l'application client (web, émulateurs) : création d'un coffre avec objectif
// et date (épargne mensuelle conseillée), détail, ajout d'argent, liste. Une capture par écran, pour la
// revue de l'interface. Prérequis : comme visite-app.mjs. Captures : tests-e2e/captures/coffres-*.png
import puppeteer from 'puppeteer-core';
import { exigerEmulateurs } from './garde.mjs';
import { ouvrirApp, pause } from './outils-app.mjs';
import { clientVerifie } from './outils-client.mjs';

await exigerEmulateurs(process.env.BASE_URL ?? 'http://localhost:5173');
const browser = await puppeteer.launch({ executablePath: process.env.CHROME ?? '/usr/bin/google-chrome', headless: true, args: ['--no-sandbox'] });
const erreurs = [];
const client = await clientVerifie('068', 'Ines');
const a = await ouvrirApp(browser, client, { prefixe: 'coffres', erreurs });
const ecran = async (nom, attendre) => {
  if (attendre) await a.visible(attendre, 15000);
  await pause(900);
  await a.capture(nom);
  console.log(`✔ ${nom}${erreurs.length ? ` (${erreurs.length} erreur(s) dans la page)` : ""}`);
};

await a.visible('Solde total épargné');
await a.clic('Coffres', 1, true);
await a.accessibilite();
await ecran('01-vide', 'Épargnez pour vos projets');

await a.clic('Créer mon premier coffre', 1, true);
await a.accessibilite();
await a.saisir('Nom du coffre', 'Terrain à Kintélé');
await a.clic('Études', 1, true);
await a.saisir('Objectif', '500000');
await a.clic('Choisir', 1, true);
await pause(800);
await a.clic('OK', 1, true);
await a.accessibilite();
await ecran('02-creation', 'Soit environ');

await a.clic('Créer le coffre', 1, true);
await a.accessibilite();
await ecran('03-detail-nouveau', 'Coffre créé');

await a.clic('Ajouter', 1, true);
await a.accessibilite();
await a.saisir('Montant', '5000');
await a.clic('Continuer', 1, true);
await a.accessibilite();
await ecran('04-recapitulatif', 'Mis de côté');
await a.clic('Confirmer', 1, true);
await a.accessibilite();
await ecran('05-termine', 'Argent mis de côté');
await a.clic('Terminé', 1, true);
await a.accessibilite();
await ecran('06-detail');

// Saisie trop forte : l'erreur doit être visible sans défiler.
await a.clic('Retirer', 1, true);
await a.accessibilite();
await a.saisir('Montant', '900000');
await a.clic('Continuer', 1, true);
await ecran('07-retrait-erreur', 'Le coffre contient');

// Liste des coffres, puis « Épargner » depuis l'accueil : choix du coffre et montant rapide.
await a.clic('Retour', 1, true);
await a.clic('Retour', 1, true);
await ecran('08-liste', 'Épargné dans vos coffres');
await a.clic('Accueil', 1, true);
await a.clic('Épargner', 1, true);
await a.accessibilite();
await ecran('09-epargner', 'Pris sur votre épargne disponible');
await a.clic('10\u202f000 FCFA', 1, true);
await a.clic('Continuer', 1, true);
await ecran('10-epargner-recapitulatif', 'Mis de côté');
await a.clic('Confirmer', 1, true);
await ecran('11-epargner-termine', 'Argent mis de côté');

console.log(erreurs.length ? `Erreurs dans la page :\n${erreurs.join('\n')}` : 'Aucune erreur dans la page.');
await browser.close();
