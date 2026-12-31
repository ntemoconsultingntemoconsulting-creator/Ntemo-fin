// Visite de l'application client (web, émulateurs) : une capture par écran principal, pour la revue
// de l'interface. Ce n'est pas un test : il ne vérifie que la présence des écrans.
// Prérequis : émulateurs, seeds, site du portail en mode émulateur (BASE_URL), application sur APP_URL.
// Captures : tests-e2e/captures/visite-*.png
import puppeteer from 'puppeteer-core';
import { exigerEmulateurs } from './garde.mjs';
import { ouvrirApp, pause } from './outils-app.mjs';
import { clientVerifie } from './outils-client.mjs';

await exigerEmulateurs(process.env.BASE_URL ?? 'http://localhost:5173');
const browser = await puppeteer.launch({ executablePath: process.env.CHROME ?? '/usr/bin/google-chrome', headless: true, args: ['--no-sandbox'] });
const erreurs = [];
const client = await clientVerifie('069', 'Nadia');
const a = await ouvrirApp(browser, client, { prefixe: 'visite', erreurs });

const retour = async () => {
  await a.app.evaluate(() => {
    const b = [...document.querySelectorAll('flt-semantics[role=button]')].find((e) => /^(Retour|Back)$/.test((e.getAttribute('aria-label') || e.textContent || '').trim()));
    b ? b.click() : history.back();
  });
  await pause(1200);
  await a.accessibilite();
};
const ecran = async (nom, attendre) => {
  if (attendre) await a.visible(attendre, 15000).catch(() => console.log(`  (« ${attendre} » non trouvé sur ${nom})`));
  await pause(900);
  await a.capture(nom);
  console.log(`✔ ${nom}`);
};

await ecran('01-accueil', 'Solde total épargné');
for (const [onglet, nom, attendu] of [
  ['Coffres', '02-coffres', 'Mes coffres'],
  ['Tontines', '03-tontines', 'Mes tontines'],
  ['Collectes', '04-collectes', 'Aucune collecte'],
  ['Profil', '05-profil', 'Se déconnecter'],
]) {
  // Le Profil n'est plus dans la barre du bas : il s'ouvre par l'avatar de l'accueil.
  if (onglet === 'Profil') {
    await a.clic('Accueil', 1, true);
    await a.clic('Ouvrir le profil');
  } else {
    // Libellé exact : la grille « Mes activités » de l'accueil a aussi une carte « Coffres… ».
    await a.clic(onglet, 1, true);
  }
  await a.accessibilite();
  await ecran(nom, attendu);
}
for (const [entree, nom] of [
  ['Historique des opérations', '08-historique'],
  ['Vérification d’identité', '09-identite'],
  ['Sécurité du compte', '10-securite'],
]) {
  await a.clic(entree);
  await a.accessibilite();
  await ecran(nom);
  await retour();
}
await a.clic('Accueil', 1, true);
await a.accessibilite();
for (const [entree, nom] of [['Déposer', '06-deposer'], ['Retirer', '07-retirer']]) {
  await a.clic(entree, 1, true);
  await a.accessibilite();
  await ecran(nom, 'Continuer');
  await retour();
}
console.log(erreurs.length ? `Erreurs dans la page :\n${erreurs.join('\n')}` : 'Aucune erreur dans la page.');
await browser.close();
