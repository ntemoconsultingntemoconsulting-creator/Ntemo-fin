// Parcours « application mobile → administration » (lot mobile 1) : un client s'inscrit et dépose son
// dossier d'identité en faisant EXACTEMENT les appels de l'application Flutter (création du compte par
// numéro et mot de passe, fonctions clientEmfDisponibles / clientCreerCompte / clientSoumettreKyc,
// photos dans Storage). Le
// gestionnaire de l'EMF le voit ensuite dans le vrai portail web et valide le dossier ; le client
// lit alors la décision, comme l'application qui écoute sa fiche en direct.
// Prérequis : émulateurs démarrés, seed-emulateur.mjs puis seed-clients-emulateur.mjs exécutés, site
// lancé avec npm run dev:emulateurs. BASE_URL pour changer l'adresse.
import puppeteer from 'puppeteer-core';
import { exigerEmulateurs } from './garde.mjs';
import { appelerPublic, creerCompte, MOT_DE_PASSE, TURNSTILE } from './outils-client.mjs';

const BASE = process.env.BASE_URL ?? 'http://localhost:5173';
await exigerEmulateurs(BASE);
const P = 'project-11ec6340-9952-4350-aed';
const AUTH = 'http://127.0.0.1:9099';
const FONCTIONS = `http://127.0.0.1:5001/${P}/africa-south1`;
const FIRESTORE = `http://127.0.0.1:8080/v1/projects/${P}/databases/(default)/documents`;
const STORAGE = `http://127.0.0.1:9199/v0/b/${P}.firebasestorage.app/o`;
const OUT = new URL('./captures/', import.meta.url).pathname;
await import('node:fs/promises').then((fs) => fs.mkdir(OUT, { recursive: true }));

const resultats = [];
const ok = (m) => resultats.push(`✔ ${m}`);
const verifier = (condition, message) => {
  if (!condition) throw new Error(message);
};
const json = async (r) => ({ statut: r.status, corps: await r.json().catch(() => ({})) });

// ---------- Ce que fait l'application ----------
async function connexionPersonnel(email) {
  const r = await json(await fetch(`${AUTH}/identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=emulateur`, {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email, password: 'demo1234', returnSecureToken: true }),
  }));
  return { uid: r.corps.localId, jeton: r.corps.idToken };
}
async function appeler(qui, nom, data = {}) {
  const r = await json(await fetch(`${FONCTIONS}/${nom}`, {
    method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${qui.jeton}` }, body: JSON.stringify({ data }),
  }));
  return r.corps.error ? { erreur: r.corps.error } : { resultat: r.corps.result };
}
async function deposerPhoto(qui, chemin, png) {
  const r = await fetch(`${STORAGE}?uploadType=media&name=${encodeURIComponent(chemin)}`, {
    method: 'POST', headers: { 'content-type': 'image/png', authorization: `Firebase ${qui.jeton}` }, body: png,
  });
  return r.status;
}
const lireDoc = async (qui, chemin) => json(await fetch(`${FIRESTORE}/${chemin}`, { headers: { authorization: `Bearer ${qui.jeton}` } }));
const champ = (doc, nom) => {
  const v = doc.fields?.[nom];
  return v?.stringValue ?? (v?.integerValue !== undefined ? Number(v.integerValue) : v?.mapValue ? v.mapValue.fields : v?.nullValue === null ? null : v);
};

// ---------- Navigateur : fausses photos (canvas) et portail EMF ----------
const browser = await puppeteer.launch({ executablePath: process.env.CHROME ?? '/usr/bin/google-chrome', headless: true, args: ['--no-sandbox'] });
const outil = await browser.newPage();
const photo = async (titre, couleur) =>
  Buffer.from(
    await outil.evaluate(
      (t, c) => {
        const cv = document.createElement('canvas');
        cv.width = 480;
        cv.height = 300;
        const g = cv.getContext('2d');
        g.fillStyle = c;
        g.fillRect(0, 0, 480, 300);
        g.fillStyle = '#fff';
        g.font = 'bold 28px sans-serif';
        g.fillText(t, 24, 150);
        return cv.toDataURL('image/png').split(',')[1];
      },
      titre,
      couleur,
    ),
    'base64',
  );

const suffixe = String(Date.now()).slice(-7);
// Nom propre à chaque essai : un essai interrompu laisse son client dans « Dossiers à traiter ».
const NOM = `MOBILE${suffixe.replace(/\d/g, (c) => 'ABCDEFGHIJ'[c])}`;
const numero = `+24206${suffixe}`;

const emf = await appelerPublic('clientEmfDisponibles');
verifier(emf.resultat?.emf?.some((e) => e.id === 'emf-demo'), `EMF disponibles : ${JSON.stringify(emf)}`);
verifier(!JSON.stringify(emf.resultat).includes('parametres'), 'les paramètres internes des EMF ne doivent pas sortir');
ok(`avant toute connexion, liste des EMF ouverts aux inscriptions : ${emf.resultat.emf.map((e) => e.sigle).join(', ')} (informations publiques seulement)`);

const formulaire = {
  emf_id: 'emf-demo', nom: NOM.toLowerCase(), prenoms: 'nadia', date_naissance: '1994-03-08', sexe: 'F', ville: 'Brazzaville', quartier: 'Bacongo',
  profession: 'Commerçante', code_parrainage: 'grac10', acceptations: { CGU: 'demo-cgu-v1', CONFIDENTIALITE: 'demo-confidentialite-v1' },
  telephone: numero, mot_de_passe: MOT_DE_PASSE, turnstile: TURNSTILE,
};
const creer = (modif) => appelerPublic('clientCreerCompte', { ...formulaire, ...modif });
const mineur = await creer({ date_naissance: '2012-01-01' });
verifier(mineur.erreur?.message?.includes('18 ans'), `mineur : ${JSON.stringify(mineur)}`);
const sansCgu = await creer({ acceptations: { CGU: 'demo-cgu-v1', CONFIDENTIALITE: 'inexistant' } });
verifier(sansCgu.erreur?.status === 'FAILED_PRECONDITION', `CGU : ${JSON.stringify(sansCgu)}`);
ok('création du compte refusée pour un mineur, et pour une version des conditions qui n’est pas publiée');

const robot = await creer({ turnstile: 'robot' });
verifier(/robot/.test(robot.erreur?.message ?? ''), `robot : ${JSON.stringify(robot)}`);
const sansVerification = await creer({ turnstile: undefined });
verifier(/pas un robot/.test(sansVerification.erreur?.message ?? ''), `sans vérification : ${JSON.stringify(sansVerification)}`);
const faible = await creer({ mot_de_passe: 'azerty123' });
verifier(/facile/.test(faible.erreur?.message ?? ''), `mot de passe faible : ${JSON.stringify(faible)}`);
const fixe = await creer({ telephone: '+242221234567' });
verifier(/MTN ou Airtel/.test(fixe.erreur?.message ?? ''), `numéro fixe : ${JSON.stringify(fixe)}`);
ok('refusé : test « je ne suis pas un robot » échoué ou absent, mot de passe trop facile, numéro qui n’est pas un mobile');

const client = await creerCompte(numero, formulaire);
const deuxFois = await creer({ nom: 'AUTRE' });
verifier(deuxFois.erreur?.status === 'ALREADY_EXISTS', `même numéro : ${JSON.stringify(deuxFois)}`);
const fiche = await lireDoc(client, `utilisateurs/${client.uid}`);
verifier(champ(fiche.corps, 'nom') === NOM && champ(fiche.corps, 'prenoms') === 'Nadia' && champ(fiche.corps, 'niveau_kyc') === 1, `fiche : ${JSON.stringify(fiche.corps)}`);
verifier(champ(fiche.corps, 'telephone') === `+242 06 ${suffixe.slice(0, 3)} ${suffixe.slice(3, 5)} ${suffixe.slice(5)}`, `téléphone : ${champ(fiche.corps, 'telephone')}`);
verifier(fiche.corps.fields.telephone_confirme?.booleanValue === false && champ(fiche.corps, 'fournisseur_connexion') === 'TELEPHONE', `numéro à confirmer : ${JSON.stringify(fiche.corps.fields)}`);
const securite = await fetch(`${FIRESTORE}/securite_clients/${client.uid}`, { headers: { authorization: `Bearer ${client.jeton}` } });
verifier(securite.status === 403, `empreinte du mot de passe lisible par le client : ${securite.status}`);
ok(`compte créé et connecté (${NOM} Nadia, niveau 1, numéro à confirmer par l’EMF, parrainée par GRAC10) ; le même numéro ne crée pas un 2ᵉ compte ; empreinte du mot de passe illisible`);

const depot = await appeler(client, 'clientDeposer', { reference: `t${suffixe}`, montant: 5000 });
verifier(depot.erreur?.status === 'FAILED_PRECONDITION', `dépôt avant la vérification : ${JSON.stringify(depot)}`);
ok('aucune opération d’argent tant que l’EMF n’a pas vérifié l’identité et confirmé le numéro');

const triche = await fetch(`${FIRESTORE}/utilisateurs/${client.uid}?updateMask.fieldPaths=niveau_kyc`, {
  method: 'PATCH', headers: { 'content-type': 'application/json', authorization: `Bearer ${client.jeton}` },
  body: JSON.stringify({ fields: { niveau_kyc: { integerValue: '3' } } }),
});
verifier(triche.status === 403, `le client ne doit pas modifier sa fiche : ${triche.status}`);
const gestionnaire = await connexionPersonnel('gestionnaire@demo.local');
const personnel = await appeler(gestionnaire, 'clientEmfDisponibles');
verifier(!personnel.erreur, 'liste publique, même pour le personnel');
const personnelInscrit = await appeler(gestionnaire, 'clientInscrire', formulaire);
verifier(personnelInscrit.erreur?.status === 'PERMISSION_DENIED', `personnel : ${JSON.stringify(personnelInscrit)}`);
ok('le client ne peut pas monter lui-même son niveau (403), et un compte du personnel ne peut pas s’inscrire comme client');

const dossierId = `dossier-mobile-${suffixe}`;
const dossierChemin = `kyc/emf-demo/${client.uid}/${dossierId}`;
const documents = [];
for (const [type, fichier, titre, couleur] of [
  ['PIECE_RECTO', 'recto.png', `CNI · ${NOM} Nadia · recto`, '#1e4fa8'],
  ['PIECE_VERSO', 'verso.png', 'CNI · verso', '#2e9e3a'],
  ['SELFIE', 'selfie.png', 'Selfie de Nadia', '#8a4fd0'],
]) {
  const statut = await deposerPhoto(client, `${dossierChemin}/${fichier}`, await photo(titre, couleur));
  verifier(statut === 200, `photo ${fichier} : ${statut}`);
  documents.push({ type, chemin: `${dossierChemin}/${fichier}` });
}
const intrus = await creerCompte(`+24205${suffixe}`, { ...formulaire, nom: 'INTRUS', code_parrainage: null });
verifier((await deposerPhoto(intrus, `${dossierChemin}/intrus.png`, await photo('intrus', '#000'))) === 403, 'un autre client ne doit pas déposer dans ce dossier');
ok('3 photos déposées dans Storage par le client ; un autre client ne peut pas écrire dans son dossier');

const dossier = { dossier_id: dossierId, niveau_demande: 2, type_piece: 'CNI', numero_piece: `CG-1994-${suffixe}`, date_delivrance: '2023-05-02', date_expiration: '2033-05-01', documents };
const incomplet = await appeler(client, 'clientSoumettreKyc', { ...dossier, documents: documents.slice(0, 2) });
verifier(incomplet.erreur?.message?.includes('selfie'), `incomplet : ${JSON.stringify(incomplet)}`);
const soumis = await appeler(client, 'clientSoumettreKyc', dossier);
verifier(soumis.resultat?.statut === 'SOUMIS', `dossier : ${JSON.stringify(soumis)}`);
const encore = await appeler(client, 'clientSoumettreKyc', { ...dossier, dossier_id: `${dossierId}-b`, documents: documents.map((d) => ({ ...d, chemin: d.chemin.replace(`/${dossierId}/`, `/${dossierId}-b/`) })) });
verifier(encore.erreur?.message?.includes('déjà en cours'), `second dossier : ${JSON.stringify(encore)}`);
ok('dossier KYC envoyé (refusé tant qu’il manque le selfie) ; un second dossier est refusé tant que le premier est en examen');

// ---------- Portail EMF (web) ----------
const page = await (await browser.createBrowserContext()).newPage();
await page.setViewport({ width: 1280, height: 900 });
const erreurs = [];
page.on('console', (m) => m.type() === 'error' && erreurs.push(m.text()));
page.on('pageerror', (e) => erreurs.push(String(e)));
const texteVisible = (t, timeout = 15000) => page.waitForFunction((x) => document.body.innerText.replace(/[  ]/g, ' ').includes(x), { timeout }, t);
await page.goto(`${BASE}/connexion`, { waitUntil: 'domcontentloaded' });
await page.waitForSelector('input[type=email]');
await page.type('input[type=email]', 'gestionnaire@demo.local');
await page.type('input[type=password]', 'demo1234');
await page.click('button[type=submit]');
await page.waitForFunction(() => document.body.innerText.includes('Bonjour'), { timeout: 15000 });
await page.goto(`${BASE}/emf/clients`, { waitUntil: 'domcontentloaded' });
await texteVisible(`Nadia ${NOM}`);
const bouton = await page.waitForSelector(`::-p-xpath(//tr[.//strong[normalize-space()="Nadia ${NOM}"]]//button[normalize-space()="Examiner"] | //tr[.//strong[normalize-space()="Nadia ${NOM}"]]//a[normalize-space()="Examiner"])`);
await bouton.evaluate((b) => b.click());
await texteVisible(`Dossier KYC de Nadia ${NOM}`);
await page.waitForFunction(() => [...document.querySelectorAll('.document-kyc img')].filter((i) => i.complete && i.naturalWidth > 0).length === 3, { timeout: 15000 });
await page.screenshot({ path: `${OUT}mobile-01-dossier-dans-le-portail.png`, fullPage: true });
ok(`portail EMF : Nadia ${NOM} est dans « Dossiers à traiter », avec ses 3 photos envoyées depuis l’application`);

await page.$$eval('.liste-verifications input[type=checkbox]', (cs) => cs.forEach((c) => !c.checked && c.click()));
const compte = `EMFD-M${suffixe}`;
await page.type('::-p-xpath(//label[contains(normalize-space(),"N° du compte d’épargne")]/following-sibling::input)', compte);
const valider = await page.waitForSelector('::-p-xpath(//button[normalize-space()="Valider le dossier"])');
await valider.evaluate((b) => b.click());
await texteVisible(`Dossier validé : Nadia ${NOM} passe au niveau 2 et son compte ${compte} est enregistré.`);
ok(`le gestionnaire coche les vérifications, dont « le numéro est bien celui du client », et valide le dossier : niveau 2, compte ${compte}`);

// ---------- Retour dans l'application : la fiche du client a changé ----------
let apres;
for (let i = 0; i < 20; i++) {
  apres = (await lireDoc(client, `utilisateurs/${client.uid}`)).corps;
  if (champ(apres, 'niveau_kyc') === 2) break;
  await new Promise((r) => setTimeout(r, 500));
}
const decision = (await lireDoc(client, `dossiers_kyc/${dossierId}`)).corps;
verifier(champ(apres, 'niveau_kyc') === 2 && champ(apres, 'compte_epargne')?.numero?.stringValue === compte, `fiche après décision : ${JSON.stringify(apres.fields)}`);
verifier(champ(decision, 'statut') === 'VALIDE' && decision.fields.telephone_confirme?.booleanValue === true, `dossier après décision : ${JSON.stringify(decision.fields)}`);
verifier(apres.fields.telephone_confirme?.booleanValue === true, 'numéro confirmé sur la fiche');
ok(`l’application lit la décision : dossier VALIDE, niveau 2, compte ${compte}, statut ${champ(apres, 'statut')}`);

await browser.close();
console.log(resultats.join('\n'));
console.log(erreurs.length ? `\nErreurs console :\n${[...new Set(erreurs)].join('\n')}` : '\nAucune erreur console.');
process.exitCode = erreurs.length ? 1 : 0;
