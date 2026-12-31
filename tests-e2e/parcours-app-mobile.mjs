// Parcours de la VRAIE application Flutter (version web, mode émulateur) jusqu'au portail EMF :
// création du compte (numéro, mot de passe, identité, « je ne suis pas un robot »), code PIN, dossier
// d'identité avec 3 photos ; le gestionnaire confirme le numéro et valide dans le portail web ;
// l'application, restée ouverte, affiche aussitôt le niveau 2 et le compte d'épargne.
// Complète parcours-mobile-client.mjs (mêmes appels, faits sans l'interface, plus les cas d'erreur).
//
// Prérequis : émulateurs + seeds (comme les autres parcours), site lancé avec npm run dev:emulateurs,
// et l'application lancée dans mobile/ :
//   flutter run -d web-server --web-port 5180 --dart-define=EMULATEURS=true
// BASE_URL : le portail (défaut http://localhost:5173) ; APP_URL : l'application (défaut http://127.0.0.1:5180).
import fs from 'node:fs';
import puppeteer from 'puppeteer-core';
import { exigerEmulateurs } from './garde.mjs';

const BASE = process.env.BASE_URL ?? 'http://localhost:5173';
const APP = process.env.APP_URL ?? 'http://127.0.0.1:5180';
await exigerEmulateurs(BASE);
const P = 'project-11ec6340-9952-4350-aed';
const OUT = new URL('./captures/', import.meta.url).pathname;
fs.mkdirSync(OUT, { recursive: true });

const resultats = [];
const ok = (m) => {
  resultats.push(`✔ ${m}`);
  console.log(`✔ ${m}`);
};
const pause = (ms) => new Promise((r) => setTimeout(r, ms));
const browser = await puppeteer.launch({ executablePath: process.env.CHROME ?? '/usr/bin/google-chrome', headless: true, args: ['--no-sandbox'] });
const erreurs = [];

// ---------- Pilotage d'une application Flutter web (arbre d'accessibilité) ----------
const app = await browser.newPage();
await app.setViewport({ width: 412, height: 860 });
// Assertions du moteur Flutter en debug provoquées par les événements clavier simulés : sans objet.
const bruit = (t) => t.includes('WebGL') || t.includes('keyboard_binding') || t.includes('status of 501');
app.on('console', (m) => m.type() === 'error' && !bruit(m.text()) && erreurs.push(`app : ${m.text().slice(0, 300)}`));
app.on('pageerror', (e) => !bruit(String(e)) && erreurs.push(`app : ${String(e).slice(0, 300)}`));

const accessibilite = async () => {
  await app.evaluate(() => document.querySelector('flt-semantics-placeholder')?.click());
  await pause(500);
};
const visible = (t, timeout = 20000) =>
  app.waitForFunction(
    (x) => [...document.querySelectorAll('flt-semantics')].some((e) => (e.textContent || '').includes(x) || (e.getAttribute('aria-label') || '').includes(x)),
    { timeout },
    t,
  );
const toucher = (h) => h.evaluate((e) => { e.scrollIntoView({ block: 'center' }); e.click(); });
// exact : libellé identique (sinon, il suffit qu'il commence par le texte donné).
const bouton = async (libelle, rang = 1, exact = false) => {
  let n = 0;
  for (const h of await app.$$('flt-semantics[role=button], flt-semantics[role=checkbox], flt-semantics[role=menuitem], flt-semantics[flt-tappable]')) {
    const t = await h.evaluate((e) => (e.textContent || e.getAttribute('aria-label') || '').trim());
    if ((t === libelle || (!exact && t.startsWith(libelle))) && ++n === rang) return h;
  }
  throw new Error(`bouton introuvable : ${libelle}${rang > 1 ? ` n° ${rang}` : ''}`);
};
const clic = async (libelle, rang, exact) => {
  await toucher(await bouton(libelle, rang, exact));
  await pause(400);
};
// Saisie par insertion de texte : les frappes simulées de « / » ou « - » déclenchent une assertion
// du moteur web en debug.
const taper = async (texte) => {
  for (const c of texte) {
    await app.keyboard.sendCharacter(c);
    await pause(10);
  }
};
const saisir = async (libelle, valeur) => {
  const h = await app.waitForSelector(`input[aria-label^="${libelle}"]`, { timeout: 10000 });
  await h.evaluate((e) => e.scrollIntoView({ block: 'center' }));
  await h.click();
  await pause(150);
  await taper(valeur);
  await pause(200);
};
const saisirDate = async (jjmmaaaa) => {
  await pause(700);
  const d = await app.waitForSelector('input[aria-label*="date" i]');
  await d.click();
  await d.evaluate((e) => e.setSelectionRange(e.value.length, e.value.length));
  for (let i = 0; i < 12; i++) await app.keyboard.press('Backspace');
  await taper(jjmmaaaa);
  await clic('OK');
};
const capture = (nom) => app.screenshot({ path: `${OUT}${nom}.png` });
// Formulaire protégé par Turnstile : la clé de test de Cloudflare réussit seule en une ou deux
// secondes ; tant que le jeton n'est pas arrivé, l'application affiche « …pas un robot ».
const apresRobot = async (libelle, attendu) => {
  for (let essai = 0; essai < 15; essai++) {
    await clic(libelle);
    const r = await app
      .waitForFunction(
        (ok) => {
          const t = [...document.querySelectorAll('flt-semantics')].map((e) => `${e.textContent} ${e.getAttribute('aria-label') ?? ''}`).join(' ');
          if (t.includes(ok)) return 'ok';
          return t.includes('n’êtes pas un robot') ? 'robot' : false;
        },
        { timeout: 30000 },
        attendu,
      )
      .then((h) => h.jsonValue());
    if (r === 'ok') return;
    await pause(1500);
  }
  throw new Error(`vérification anti-robot jamais obtenue (${libelle})`);
};
// Pavé du code PIN : chaque chiffre est un bouton (libellé exact).
const pin = async (code) => {
  for (const c of code) {
    const h = await app.waitForSelector(`::-p-xpath(//flt-semantics[@role="button" and (normalize-space(.)="${c}" or @aria-label="${c}")])`, { timeout: 10000 });
    await h.evaluate((e) => e.click());
    await pause(150);
  }
  await pause(1200);
};

// Photos de test (PNG) dessinées dans un onglet à part.
const outil = await browser.newPage();
const photo = async (nom, titre, couleur) => {
  const b64 = await outil.evaluate((t, c) => {
    const k = document.createElement('canvas');
    k.width = 640;
    k.height = 400;
    const g = k.getContext('2d');
    g.fillStyle = c;
    g.fillRect(0, 0, 640, 400);
    g.fillStyle = '#fff';
    g.font = 'bold 34px sans-serif';
    g.fillText(t, 30, 200);
    return k.toDataURL('image/png').split(',')[1];
  }, titre, couleur);
  const chemin = `${OUT}app-${nom}.png`;
  fs.writeFileSync(chemin, Buffer.from(b64, 'base64'));
  return chemin;
};

const suffixe = String(Date.now()).slice(-7);
const NOM = `APPWEB${suffixe.slice(-5).replace(/\d/g, (c) => 'ABCDEFGHIJ'[c])}`;
const photos = [await photo('recto', `CNI ${NOM} recto`, '#1e4fa8'), await photo('verso', 'CNI verso', '#2e9e3a'), await photo('selfie', 'Selfie Awa', '#8a4fd0')];
await app.bringToFront();

try {
  // ---------- Application : création du compte ----------
  // « load » et non « networkidle0 » : les pages d'accueil s'animent sans arrêt, Chrome ne déclare jamais
  // le réseau inactif. La suite attend un texte visible.
  await app.goto(APP, { waitUntil: 'load', timeout: 120000 });
  // L'application Flutter démarre après le chargement de la page : on attend son point d'accessibilité.
  await app.waitForSelector('flt-semantics-placeholder', { timeout: 120000 });
  await pause(2500);
  await accessibilite();
  // Pages d'accueil (après l'écran de lancement de 5 secondes), puis « Commencer » mène à la création
  // du compte. Le parcours lit l'écran en mode accessibilité : dans ce mode, les pages ne défilent pas
  // seules (le défilement est vérifié par les tests Flutter).
  await visible('Épargnez selon vos objectifs');
  await clic('Commencer');
  await visible('Créez votre');
  await pause(1500);
  await accessibilite();
  await visible('Continuer avec Google', 30000);
  // Garde : l'application doit être en mode émulateur, sinon rien n'est envoyé.
  try {
    await visible('MODE TEST', 10000);
  } catch {
    console.error(`✘ ${APP} n’est pas l’application en mode émulateur (--dart-define=EMULATEURS=true) : parcours annulé.`);
    process.exit(2);
  }
  const numero = `06${suffixe}`;
  // Inscription en trois étapes ; l'établissement et l'identité complète viendront avec le dossier d'identité.
  // Étape 1 : numéro, prénom, date de naissance.
  await visible('Étape 1 sur 3');
  await saisir('Numéro de téléphone', numero);
  await saisir('Prénom', 'awa grâce');
  await clic('Choisir la date');
  await saisirDate('08/03/1994');
  await capture('app-01-inscription-etape-1');
  await clic('Continuer', 1, true);
  // Étape 2 : mot de passe.
  await visible('Étape 2 sur 3', 15000);
  await accessibilite();
  await saisir('Mot de passe', 'Mangue2026');
  await saisir('Confirmez le mot de passe', 'Mangue2026');
  await clic('Continuer', 1, true);
  // Étape 3 : numéro relu, conditions et test anti-robot.
  await visible('Étape 3 sur 3', 15000);
  await accessibilite();
  await clic('J’accepte : Conditions');
  await clic('J’accepte : Politique');
  await capture('app-01-inscription');
  // Le test « je ne suis pas un robot » (clé de test Cloudflare) réussit seul en une ou deux secondes.
  // Sans SMS, le client relit son numéro avant l'envoi.
  await apresRobot('Créer mon compte', 'Vérifiez votre numéro');
  await capture('app-01a-numero-a-verifier');
  await clic('Oui, c’est mon numéro');
  ok(`compte créé dans l’application en trois étapes : +242 ${numero} relu par le client, mot de passe, prénom, date de naissance, conditions acceptées, test anti-robot passé`);
  // Premier passage : choix du code PIN (une suite est refusée), puis confirmation.
  await visible('Choisissez votre code PIN', 30000);
  await accessibilite();
  await pin('1234');
  await visible('évitez les suites');
  await capture('app-01b-code-pin');
  await pin('7391');
  await visible('Confirmez votre code PIN');
  await pin('7391');
  ok('premier passage : code PIN choisi (« 1234 » refusé : suite trop facile), puis confirmé');
  await visible('Bonjour Awa');
  await visible('Ouvrez votre compte d’épargne');
  await pause(800);
  await capture('app-02-accueil-niveau-1');
  ok('accueil d’Awa Grâce (niveau 1, sans établissement) : il invite à ouvrir son compte d’épargne');

  // ---------- Dossier d'identité ----------
  await accessibilite();
  await clic('Ouvrir', 1, true);
  await visible('Vérifier mon identité (niveau 2)');
  await pause(500);
  await accessibilite();
  // Étape 1 : établissement et identité complète ; le prénom et la date de naissance sont repris.
  // La liste des établissements vient du serveur : une carte par établissement ouvert.
  const cartesEmf = () => app.evaluate(() => [...document.querySelectorAll('flt-semantics[role=button]')].map((e) => (e.getAttribute('aria-label') || e.textContent || '').trim()));
  await app.waitForFunction(() => [...document.querySelectorAll('flt-semantics[role=button]')].some((e) => (e.getAttribute('aria-label') || e.textContent || '').trim().startsWith('EMF Démo')), { timeout: 30000 });
  const proposes = (await cartesEmf()).filter((t) => t.startsWith('EMF '));
  if (proposes.some((t) => t.startsWith('EMF Intégration'))) throw new Error(`établissement en intégration proposé : ${proposes}`);
  ok(`établissements proposés : ${proposes.map((t) => t.split(',')[0]).join(', ')} (EMF Intégration masqué)`);
  await clic('EMF Démo');
  await saisir('Nom', NOM.toLowerCase());
  await clic('Femme');
  await saisir('Quartier', 'Moungali');
  await capture('app-02b-identite-informations');
  await clic('Continuer', 1, true);
  // Étape 2 : la pièce et les photos.
  await visible('Étape 2 sur 2');
  await accessibilite();
  await saisir('Numéro de la pièce', `cg-1994-${suffixe}`);
  await clic('Choisir', 2); // « Expire le » (le premier « Choisir » : délivrance, facultative)
  await saisirDate('01/05/2033');
  for (const [i, fichier] of photos.entries()) {
    const cible = await bouton('Ajouter');
    const [selecteur] = await Promise.all([
      app.waitForFileChooser({ timeout: 15000 }),
      (async () => {
        await toucher(cible);
        await pause(700);
        if (i < 2) await clic('Choisir dans la galerie'); // le selfie ouvre directement l'appareil photo
      })(),
    ]);
    await selecteur.accept([fichier]);
    await pause(1500);
    await accessibilite();
  }
  await capture('app-03-dossier-rempli');
  await clic('Envoyer mon dossier');
  await visible('Dossier en cours d’examen', 30000);
  await capture('app-04-dossier-en-examen');
  ok('dossier envoyé depuis l’application (EMF Démo, identité complète, CNI, recto, verso, selfie) : « Dossier en cours d’examen »');

  // ---------- Portail EMF : le gestionnaire valide ----------
  const portail = await (await browser.createBrowserContext()).newPage();
  await portail.setViewport({ width: 1280, height: 900 });
  portail.on('pageerror', (e) => erreurs.push(`portail : ${String(e)}`));
  portail.on('console', (m) => m.type() === 'error' && erreurs.push(`portail : ${m.text()}`));
  const texte = (t) => portail.waitForFunction((x) => document.body.innerText.replace(/[  ]/g, ' ').includes(x), { timeout: 15000 }, t);
  await portail.goto(`${BASE}/connexion`, { waitUntil: 'domcontentloaded' });
  await portail.waitForSelector('input[type=email]');
  await portail.type('input[type=email]', 'gestionnaire@demo.local');
  await portail.type('input[type=password]', 'demo1234');
  await portail.click('button[type=submit]');
  await portail.waitForFunction(() => document.body.innerText.includes('Bonjour'), { timeout: 15000 });
  await portail.goto(`${BASE}/emf/clients`, { waitUntil: 'domcontentloaded' });
  const client = `Awa Grâce ${NOM}`;
  await texte(client);
  const examiner = await portail.waitForSelector(`::-p-xpath(//tr[.//strong[normalize-space()="${client}"]]//*[self::button or self::a][normalize-space()="Examiner"])`);
  await examiner.evaluate((b) => b.click());
  await texte(`Dossier KYC de ${client}`);
  await portail.waitForFunction(() => [...document.querySelectorAll('.document-kyc img')].filter((i) => i.complete && i.naturalWidth > 0).length === 3, { timeout: 15000 });
  await portail.$$eval('.liste-verifications input[type=checkbox]', (cs) => cs.forEach((c) => !c.checked && c.click()));
  const compte = `EMFD-A${suffixe}`;
  await portail.type('::-p-xpath(//label[contains(normalize-space(),"N° du compte d’épargne")]/following-sibling::input)', compte);
  await (await portail.waitForSelector('::-p-xpath(//button[normalize-space()="Valider le dossier"])')).evaluate((b) => b.click());
  await texte(`Dossier validé : ${client} passe au niveau 2 et son compte ${compte} est enregistré.`);
  ok(`portail EMF : le gestionnaire voit les 3 photos envoyées par l’application et valide (compte ${compte})`);

  // ---------- Retour dans l'application, restée ouverte : décision affichée en direct ----------
  await app.bringToFront();
  await accessibilite();
  await visible('NIVEAU 2', 20000);
  await visible('Compte d’épargne ouvert', 5000);
  await capture('app-05-niveau-2');
  await clic('Retour');
  await pause(800);
  await accessibilite();
  await visible(`Compte d’épargne n° ${compte}`);
  await capture('app-06-accueil-compte-ouvert');
  ok(`l’application affiche la décision sans être rechargée : niveau 2, compte ${compte} sur l’accueil`);
} catch (e) {
  await capture('app-echec').catch(() => {});
  console.error(`✘ ${e.message}`);
  console.error(`  capture : ${OUT}app-echec.png`);
  await browser.close();
  process.exit(1);
}

await browser.close();
if (erreurs.length) {
  console.error(`\n${erreurs.length} erreur(s) console :\n${erreurs.join('\n')}`);
  process.exit(1);
}
console.log(`\n${resultats.length} étapes réussies, aucune erreur console.`);
