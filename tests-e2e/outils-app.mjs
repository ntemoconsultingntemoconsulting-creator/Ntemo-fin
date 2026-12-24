// Pilotage de l'application Flutter (web, émulateurs) par son arbre d'accessibilité, pour les
// parcours dans la vraie interface : connexion par mot de passe, code PIN, boutons, champs, captures.
import fs from 'node:fs';
import { MOT_DE_PASSE } from './outils-client.mjs';

export const OUT = new URL('./captures/', import.meta.url).pathname;
fs.mkdirSync(OUT, { recursive: true });
export const pause = (ms) => new Promise((r) => setTimeout(r, ms));

/** Ouvre l'application dans un contexte neuf, connecte le client (numéro, mot de passe) puis saisit son code PIN. */
export async function ouvrirApp(browser, client, { app: APP = process.env.APP_URL ?? 'http://127.0.0.1:5180', prefixe = 'app', erreurs = [] } = {}) {
  const app = await (await browser.createBrowserContext()).newPage();
  await app.setViewport({ width: 412, height: 860 });
  const bruit = (t) => t.includes('WebGL') || t.includes('keyboard_binding') || t.includes('status of 501');
  app.on('console', (m) => m.type() === 'error' && !bruit(m.text()) && erreurs.push(`${client.prenom} : ${m.text().slice(0, 300)}`));
  app.on('pageerror', (e) => !bruit(String(e)) && erreurs.push(`${client.prenom} : ${String(e).slice(0, 300)}`));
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
  // exact : libellé identique (sinon, il suffit qu'il commence par le texte donné).
  // Attend jusqu'à 10 s : l'arbre d'accessibilité est parfois exposé un peu après l'affichage.
  const bouton = async (libelle, rang = 1, exact = false) => {
    for (let essai = 0; essai < 20; essai++) {
      let n = 0;
      for (const h of await app.$$('flt-semantics[role=button], flt-semantics[role=checkbox], flt-semantics[role=tab], flt-semantics[flt-tappable]')) {
        const t = await h.evaluate((e) => (e.getAttribute('aria-label') || e.textContent || '').trim());
        if ((t === libelle || (!exact && t.startsWith(libelle))) && ++n === rang) return h;
      }
      if (essai === 9) await accessibilite();
      // Plus bas dans la page : Flutter n'expose que ce qui est proche de l'écran. On fait défiler,
      // comme le ferait le client.
      if (essai === 4 || essai === 14) {
        await app.mouse.move(206, 430);
        await app.mouse.wheel({ deltaY: 600 });
      }
      await pause(500);
    }
    throw new Error(`bouton introuvable : ${libelle}`);
  };
  const clic = async (libelle, rang, exact) => {
    await (await bouton(libelle, rang, exact)).evaluate((e) => { e.scrollIntoView({ block: 'center' }); e.click(); });
    await pause(600);
  };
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
  const capture = (nom) => app.screenshot({ path: `${OUT}${prefixe}-${nom}.png` });
  // Pavé du code PIN : chaque chiffre est un bouton (libellé exact).
  const pin = async (code = client.preuve.pin) => {
    for (const c of code) {
      const h = await app.waitForSelector(`::-p-xpath(//flt-semantics[@role="button" and (normalize-space(.)="${c}" or @aria-label="${c}")])`, { timeout: 10000 });
      await h.evaluate((e) => e.click());
      await pause(150);
    }
    await pause(1200);
  };
  // Bouton d'envoi d'un formulaire protégé par Turnstile : la clé de test de Cloudflare réussit
  // seule, en une ou deux secondes ; tant que le jeton n'est pas arrivé, l'application le dit.
  const apresRobot = async (bouton, attendu, timeout = 30000) => {
    for (let essai = 0; essai < 15; essai++) {
      await clic(bouton, 1, true);
      const r = await app
        .waitForFunction(
          (ok) => {
            const t = [...document.querySelectorAll('flt-semantics')].map((e) => `${e.textContent} ${e.getAttribute('aria-label') ?? ''}`).join(' ');
            // « …que vous n’êtes pas un robot » : message de l'application, jeton pas encore arrivé.
            if (ok.split('|').some((x) => t.includes(x))) return 'ok';
            return t.includes('n’êtes pas un robot') ? 'robot' : false;
          },
          { timeout },
          attendu,
        )
        .then((h) => h.jsonValue());
      if (r === 'ok') return;
      await pause(1500);
    }
    throw new Error(`vérification anti-robot jamais obtenue (${bouton})`);
  };
  const seConnecterApresRobot = () => apresRobot('Se connecter', 'Saisissez votre code PIN|Choisissez votre code PIN');
  // Ouverture (ou retour après rechargement) : l'application demande le code PIN.
  // Après un rechargement, l'application met une dizaine de secondes à revenir : on réactive
  // l'arbre d'accessibilité tant qu'il n'est pas là (activé trop tôt, il ne l'est pas).
  const deverrouiller = async () => {
    for (let i = 0; i < 20; i++) {
      if (await visible('Saisissez votre code PIN', 3000).then(() => true, () => false)) break;
      await accessibilite();
    }
    await visible('Saisissez votre code PIN', 5000);
    await accessibilite();
    await pin();
  };

  // « load » et non « networkidle0 » : les pages d'accueil s'animent sans arrêt, Chrome ne déclare jamais
  // le réseau inactif. La suite attend un texte visible.
  await app.goto(APP, { waitUntil: 'load', timeout: 120000 });
  // L'application Flutter démarre après le chargement de la page : on attend son point d'accessibilité.
  await app.waitForSelector('flt-semantics-placeholder', { timeout: 120000 });
  await pause(2500);
  await accessibilite();
  await visible('Épargnez selon vos objectifs');
  await clic('Commencer');
  // « Commencer » ouvre la création du compte ; le lien vers la connexion est sous le titre.
  await accessibilite();
  await clic('Déjà un compte ? Se connecter');
  await accessibilite();
  await visible('MODE TEST', 10000);
  await saisir('Votre numéro', client.numero);
  await saisir('Mot de passe', client.motDePasse ?? MOT_DE_PASSE);
  await seConnecterApresRobot();
  // Nouvel appareil (le navigateur) : le code PIN choisi à l'inscription est demandé.
  await deverrouiller();
  await visible(`Bonjour ${client.prenom}`);
  await pause(1500);
  await accessibilite();
  return { app, visible, clic, saisir, capture, accessibilite, pin, deverrouiller, apresRobot };
}

