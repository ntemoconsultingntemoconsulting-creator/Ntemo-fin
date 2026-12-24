// Dépôt et retrait mobile money dans la vraie interface de l'application (simulateur d'opérateur) :
// montant saisi ou choisi parmi les montants rapides, opérateur du numéro confirmé, récapitulatif
// (frais, montant crédité ou débité), validation, puis suivi jusqu'à la confirmation.
// Captures dans tests-e2e/captures/argent-app-*.png.
// Prérequis : émulateurs, seeds, portail (BASE_URL) et application (APP_URL) en mode émulateur.
import puppeteer from 'puppeteer-core';
import { exigerEmulateurs } from './garde.mjs';
import { ouvrirApp as ouvrirApp_, pause } from './outils-app.mjs';
import { clientVerifie, ok, reference, reussir, solde, verifier } from './outils-client.mjs';

const BASE = process.env.BASE_URL ?? 'http://localhost:5173';
await exigerEmulateurs(BASE);

// Awa : numéro MTN (06) ; Ben : numéro Airtel (05). Chacun a 50 000 FCFA d'épargne.
const [awa, ben] = [await clientVerifie('061', 'Awa'), await clientVerifie('052', 'Ben')];
const browser = await puppeteer.launch({ executablePath: process.env.CHROME ?? '/usr/bin/google-chrome', headless: true, args: ['--no-sandbox'] });
const erreurs = [];
const ouvrirApp = (client) => ouvrirApp_(browser, client, { prefixe: 'argent-app', erreurs });
const milliers = (n) => String(n).replace(/\B(?=(\d{3})+(?!\d))/g, '\u202f');

try {
  // ---------- Awa dépose 12 500 FCFA depuis MTN ----------
  const a = await ouvrirApp(awa);
  await a.clic('Déposer', 1, true);
  await a.visible('Montant à déposer');
  await a.visible('MTN Mobile Money');
  await a.saisir('Montant en FCFA', '12500');
  await pause(500);
  await a.capture('01-depot-montant');
  await a.clic('Continuer', 1, true);
  await a.visible('Crédité sur votre épargne');
  await a.visible('Gratuit');
  await a.capture('02-depot-recapitulatif');
  await a.clic('Confirmer', 1, true);
  await a.visible('Validez sur votre téléphone');
  await a.capture('03-depot-validation');
  await a.clic('Valider', 1, true);
  await a.visible('Dépôt reçu', 30000);
  await a.capture('04-depot-recu');
  verifier((await solde(awa)) === 62500, `solde d'Awa après dépôt : ${await solde(awa)}`);
  ok('Awa : dépôt de 12 500 FCFA depuis MTN — montant groupé, récapitulatif gratuit, validation sur le téléphone (simulateur), « Dépôt reçu » ; solde 62 500 FCFA');

  // ---------- Ben retire 10 000 FCFA vers Airtel (montant rapide, code PIN) ----------
  // Avant : 5 000 FCFA mis dans un coffre, pour un historique à plusieurs familles.
  await reussir(ben, 'clientCreerCoffre', { reference: reference(), nom: 'Voyage', categorie: 'VOYAGE', bloque: false });
  const coffre = (await reussir(ben, 'clientCompte')).liste_coffres[0];
  await reussir(ben, 'clientAlimenterCoffre', { reference: reference(), coffre_id: coffre.id, montant: 5000 });
  const b = await ouvrirApp(ben);
  await b.clic('Retirer', 1, true);
  await b.visible('Montant à retirer');
  await b.visible('Airtel Money');
  await b.visible('Disponible');
  await b.clic(`${milliers(10000)} FCFA`, 1, true);
  await pause(500);
  await b.capture('05-retrait-montant-rapide');
  await b.clic('Continuer', 1, true);
  await b.visible('Débité de votre épargne');
  await b.capture('06-retrait-recapitulatif');
  await b.clic('Confirmer', 1, true);
  await b.visible('Saisissez votre code PIN pour confirmer');
  await b.pin();
  await b.visible('Validez sur votre téléphone', 30000);
  await b.clic('Valider', 1, true);
  await b.visible('Retrait payé', 30000);
  await b.capture('07-retrait-paye');
  const apres = await solde(ben);
  verifier(apres <= 35000 && apres > 25000, `solde de Ben après retrait : ${apres}`);
  ok(`Ben : retrait de 10 000 FCFA vers Airtel — montant rapide, récapitulatif avec frais, code PIN, « Retrait payé » ; solde ${apres} FCFA`);

  // ---------- Historique : groupé par jour, filtre ----------
  await b.clic('Terminé', 1, true);
  await b.clic('Historique', 1, true);
  await b.visible('AUJOURD’HUI');
  await b.visible('Retraits');
  await b.visible('Coffres');
  await pause(800);
  await b.capture('08-historique');
  await b.clic('Retraits', 1, true);
  await pause(800);
  await b.visible('Retrait mobile money');
  await b.capture('09-historique-retraits');
  ok('Ben : historique groupé par jour (« Aujourd’hui »), filtres Dépôts / Retraits / Coffres, filtre « Retraits » appliqué');

  await pause(300);
  ok('captures : tests-e2e/captures/argent-app-*.png');
  if (erreurs.length) console.log('Erreurs console :', erreurs.join(' | '));
} finally {
  await browser.close();
}
