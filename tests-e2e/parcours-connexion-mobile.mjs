// Parcours « connexion des clients sans SMS » (décision du 09/12/2026), joué contre les émulateurs
// comme l'application :
// - création du compte : numéro + mot de passe + test « je ne suis pas un robot » ;
// - connexion par mot de passe : robot refusé, essais comptés, pause de 15 minutes au 5e ;
// - mot de passe oublié : date de naissance (et numéro de pièce une fois l'identité vérifiée) ;
// - changement du mot de passe ;
// - Google : connexion, puis inscription avec le numéro et le test anti-robot ; numéro déjà pris ;
// - autres moyens de connexion refusés (personnel, compte e-mail créé à la main) ;
// - journal d'audit et traces de connexion.
// Prérequis : émulateurs démarrés, seeds exécutés, site en mode émulateur (BASE_URL).

import { exigerEmulateurs } from './garde.mjs';
import {
  appeler,
  appelerPublic,
  AUTH,
  connexionGoogle,
  connexionMotDePasse,
  creerCompte,
  echouer,
  FIRESTORE,
  formulaireInscription,
  json,
  lettres,
  MOT_DE_PASSE,
  nouvelAppareil,
  ok,
  ouvrirSession,
  owner,
  reussir,
  suffixe,
  TURNSTILE,
  verifier,
} from './outils-client.mjs';

await exigerEmulateurs(process.env.BASE_URL ?? 'http://localhost:5173');

const NOM = `CNX${lettres(suffixe)}`;
const numero = `+24206${suffixe}7`;
const connexion = (telephone, mot_de_passe, turnstile = TURNSTILE) => appelerPublic('clientConnexion', { telephone, mot_de_passe, turnstile });
const message = (r) => r.erreur?.message ?? '';

// ---------- Création du compte ----------
const formulaire = { ...formulaireInscription(NOM, 'Lina'), telephone: numero, mot_de_passe: MOT_DE_PASSE, turnstile: TURNSTILE };
verifier(/robot/.test(message(await appelerPublic('clientCreerCompte', { ...formulaire, turnstile: 'robot' }))), 'robot accepté à l’inscription');
const lina = await creerCompte(numero, formulaireInscription(NOM, 'Lina'));
const dejaConnecte = await appeler(lina, 'clientCreerCompte', formulaire);
verifier(dejaConnecte.erreur?.status === 'FAILED_PRECONDITION', `création en étant connecté : ${JSON.stringify(dejaConnecte)}`);
ok(`compte de Lina créé (${numero}) avec le test anti-robot ; un robot est refusé ; pas de 2ᵉ création en étant connecté`);

// ---------- Connexion par mot de passe ----------
verifier(/robot/.test(message(await connexion(numero, MOT_DE_PASSE, 'robot'))), 'robot accepté à la connexion');
verifier(/pas un robot/.test(message(await connexion(numero, MOT_DE_PASSE, ''))), 'connexion sans test anti-robot');
verifier(message(await connexion('+242069999990', MOT_DE_PASSE)) === 'Numéro ou mot de passe incorrect.', 'numéro inconnu : message neutre');
await connexionMotDePasse(numero);
for (let reste = 4; reste >= 1; reste--) {
  const r = await connexion(numero, 'Mauvais123');
  verifier(message(r).includes(`Encore ${reste} essai`), `essai faux : ${JSON.stringify(r)}`);
}
const suspendu = await connexion(numero, 'Mauvais123');
verifier(/Réessayez dans 15 minutes/.test(message(suspendu)), `5e essai : ${JSON.stringify(suspendu)}`);
const pendant = await connexion(numero, MOT_DE_PASSE);
verifier(pendant.erreur?.status === 'RESOURCE_EXHAUSTED' && /minute/.test(message(pendant)), `bon mot de passe pendant la pause : ${JSON.stringify(pendant)}`);
// Fin de la pause (on avance l'horloge du compte plutôt que d'attendre 15 minutes).
const finPause = await fetch(`${FIRESTORE}/securite_clients/${lina.uid}?updateMask.fieldPaths=mdp_bloque_jusqu`, {
  method: 'PATCH', headers: owner, body: JSON.stringify({ fields: { mdp_bloque_jusqu: { integerValue: String(Date.now() - 1000) } } }),
});
verifier(finPause.ok, `fin de pause : ${finPause.status}`);
await connexionMotDePasse(numero);
ok('connexion : robot refusé, numéro inconnu sans indice ; 4 erreurs comptées, pause de 15 minutes au 5e (même avec le bon mot de passe), puis connexion');

// ---------- Mot de passe oublié ----------
const oubli = (modif) =>
  appelerPublic('clientReinitialiserMotDePasse', { telephone: numero, date_naissance: '1990-06-15', nouveau: 'Papaye2027', turnstile: TURNSTILE, ...modif });
verifier(/robot/.test(message(await oubli({ turnstile: 'robot' }))), 'robot accepté pour le mot de passe oublié');
verifier(/ne correspondent à aucun compte/.test(message(await oubli({ date_naissance: '1991-06-15' }))), 'mauvaise date acceptée');
verifier(/facile/.test(message(await oubli({ nouveau: 'azerty123' }))), 'mot de passe faible accepté');
const reinit = await oubli({});
verifier(reinit.resultat?.jeton, `réinitialisation : ${JSON.stringify(reinit)}`);
await ouvrirSession(reinit.resultat.jeton);
verifier(message(await connexion(numero, MOT_DE_PASSE)).startsWith('Numéro ou mot de passe incorrect'), 'l’ancien mot de passe marche encore');
const session = await connexionMotDePasse(numero, 'Papaye2027');
ok('mot de passe oublié : robot, mauvaise date de naissance et mot de passe faible refusés ; nouveau mot de passe, l’ancien ne marche plus');

// Après 5 erreurs d'identité : seule l'agence peut débloquer.
const tom = await creerCompte(`+24205${suffixe}7`, formulaireInscription(NOM, 'Tom'));
for (let i = 0; i < 5; i++) await appelerPublic('clientReinitialiserMotDePasse', { telephone: `+24205${suffixe}7`, date_naissance: '2000-01-01', nouveau: 'Papaye2027', turnstile: TURNSTILE });
const agence = await appelerPublic('clientReinitialiserMotDePasse', { telephone: `+24205${suffixe}7`, date_naissance: '1990-06-15', nouveau: 'Papaye2027', turnstile: TURNSTILE });
verifier(/agence/.test(message(agence)), `après 5 erreurs : ${JSON.stringify(agence)}`);
verifier(tom.uid, 'compte de Tom');
ok('5 erreurs d’identité : même la bonne date ne suffit plus, « rendez-vous dans votre agence »');

// ---------- Déblocage à l'agence ----------
// Tom se présente avec sa pièce. Son identité a été vérifiée : le numéro présenté doit être celui
// du dossier validé (on lui en donne un directement dans l'émulateur).
const ecrire = (chemin, champs) =>
  fetch(`${FIRESTORE}/${chemin}?${Object.keys(champs).map((k) => `updateMask.fieldPaths=${k}`).join('&')}`, {
    method: 'PATCH', headers: owner, body: JSON.stringify({ fields: Object.fromEntries(Object.entries(champs).map(([k, v]) => [k, { stringValue: v }])) }),
  });
verifier((await ecrire(`dossiers_kyc/dossier-e2e-${tom.uid}`, { utilisateur_id: tom.uid, emf_id: 'emf-demo', numero_piece: 'CG-1990-445566', statut: 'VALIDE' })).ok, 'dossier de Tom');
verifier((await ecrire(`utilisateurs/${tom.uid}`, { dernier_dossier_kyc: `dossier-e2e-${tom.uid}` })).ok, 'fiche de Tom');
const personnel = async (email) => {
  const r = await json(await fetch(`${AUTH}/identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=emulateur`, {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email, password: 'demo1234', returnSecureToken: true }),
  }));
  verifier(r.corps.idToken, `connexion de ${email}`);
  return { uid: r.corps.localId, jeton: r.corps.idToken };
};
const gestionnaire = await personnel('gestionnaire@demo.local');
const demande = { uid: tom.uid, numero_piece: 'CG 1990 445566', date_naissance: '1990-06-15', note: 'CNI originale vue au guichet' };
const etat = await reussir(gestionnaire, 'emfEtatBlocagesClient', { uid: tom.uid });
verifier(etat.identite_bloquee && etat.echecs_identite === 5, `état avant : ${JSON.stringify(etat)}`);
await echouer(await personnel('valideur@demo.local'), 'emfDebloquerClient', demande, /gestionnaire et la conformité/);
await echouer(await personnel('gestionnaire-autre@demo.local'), 'emfDebloquerClient', demande, /introuvable ou inaccessible/);
await echouer(await personnel('gestionnaire-autre@demo.local'), 'emfEtatBlocagesClient', { uid: tom.uid }, /introuvable ou inaccessible/);
await echouer(gestionnaire, 'emfDebloquerClient', { ...demande, date_naissance: '1990-06-16' }, /date de naissance/);
await echouer(gestionnaire, 'emfDebloquerClient', { ...demande, numero_piece: 'CG-1990-445567' }, /dossier validé/);
await echouer(gestionnaire, 'emfDebloquerClient', { ...demande, numero_piece: '' }, /numéro de la pièce/);
const apres = await reussir(gestionnaire, 'emfDebloquerClient', demande);
verifier(!apres.identite_bloquee && apres.echecs_identite === 0, `état après : ${JSON.stringify(apres)}`);
await echouer(gestionnaire, 'emfDebloquerClient', demande, /pas bloqué/);
const tomReinit = await appelerPublic('clientReinitialiserMotDePasse', {
  telephone: `+24205${suffixe}7`, date_naissance: '1990-06-15', numero_piece: 'CG-1990-445566', nouveau: 'Papaye2027', turnstile: TURNSTILE,
});
verifier(tomReinit.resultat?.jeton, `Tom réinitialise son mot de passe : ${JSON.stringify(tomReinit)}`);
const journalDeblocage = await json(await fetch(`${FIRESTORE}:runQuery`, {
  method: 'POST', headers: owner,
  body: JSON.stringify({ structuredQuery: { from: [{ collectionId: 'journal_audit' }], where: { fieldFilter: { field: { fieldPath: 'objet_id' }, op: 'EQUAL', value: { stringValue: tom.uid } } } } }),
}));
const entree = journalDeblocage.corps.map((x) => x.document?.fields).find((f) => f?.action?.stringValue === 'CLIENT_DEBLOQUE_AGENCE');
verifier(entree?.acteur_id?.stringValue === gestionnaire.uid && entree.emf_id?.stringValue === 'emf-demo', `journal : ${JSON.stringify(entree)}`);
verifier(entree.valeur_apres.mapValue.fields.piece_presentee.stringValue === '…566', 'numéro de pièce non masqué dans le journal');
ok('déblocage à l’agence : valideur et autre EMF refusés ; date ou pièce différentes du dossier refusées ; débloqué, journalisé (pièce masquée), puis Tom réinitialise lui-même son mot de passe');

// ---------- Changement du mot de passe ----------
await echouer(session, 'clientChangerMotDePasse', { ancien: 'Mauvais123', nouveau: 'Goyave2028' }, /actuel incorrect/);
await echouer(session, 'clientChangerMotDePasse', { ancien: 'Papaye2027', nouveau: 'court' }, /8 caractères/);
await reussir(session, 'clientChangerMotDePasse', { ancien: 'Papaye2027', nouveau: 'Goyave2028' });
await connexionMotDePasse(numero, 'Goyave2028');
ok('changement du mot de passe : l’actuel est exigé, le nouveau doit être assez fort');

// ---------- Google ----------
const email = `lina.${suffixe}@example.com`;
const google = await connexionGoogle(email);
const formGoogle = { ...formulaireInscription(NOM, 'Gaëlle'), turnstile: TURNSTILE };
verifier((await appeler(google, 'clientEmfDisponibles')).resultat?.emf, 'liste des EMF pour un compte Google sans fiche');
await echouer(google, 'clientInscrire', formGoogle, /Numéro de téléphone obligatoire/);
await echouer(google, 'clientInscrire', { ...formGoogle, telephone: `+24204${suffixe}7`, turnstile: 'robot' }, /robot/);
await echouer(google, 'clientInscrire', { ...formGoogle, telephone: numero }, /existe déjà pour ce numéro/);
await echouer(google, 'clientCompte', {}, /Terminez d’abord votre inscription/);
const inscrit = await reussir(google, 'clientInscrire', { ...formGoogle, telephone: `+24204${suffixe}7` });
verifier(inscrit.niveau_kyc === 1, `inscription Google : ${JSON.stringify(inscrit)}`);
await echouer(google, 'clientInscrire', { ...formGoogle, telephone: `+24204${suffixe}8` }, /déjà créé/);
const fiche = await json(await fetch(`${FIRESTORE}/utilisateurs/${google.uid}`, { headers: { authorization: `Bearer ${google.jeton}` } }));
const f = fiche.corps.fields;
verifier(f.fournisseur_connexion.stringValue === 'GOOGLE' && f.email.stringValue === email && f.telephone_confirme.booleanValue === false, `fiche Google : ${JSON.stringify(f)}`);
verifier(/compte Google/.test(message(await connexion(`+24204${suffixe}7`, MOT_DE_PASSE))), 'mot de passe sur un compte Google');
await echouer(google, 'clientChangerMotDePasse', { ancien: 'x', nouveau: 'Goyave2028' }, /Google/);
const securite = await reussir(google, 'clientEnregistrerAppareil', { appareil_id: nouvelAppareil(), nom: 'Téléphone de Gaëlle', plateforme: 'android' });
verifier(securite.connexion_recente && !securite.pin_defini, `sécurité après Google : ${JSON.stringify(securite)}`);
ok('Google : inscription avec le numéro et le test anti-robot (numéro déjà pris refusé) ; fiche « GOOGLE », numéro à confirmer ; pas de mot de passe NTÊMO');

// ---------- Autres moyens de connexion refusés ----------
const inscriptionEmail = await json(await fetch(`${AUTH}/identitytoolkit.googleapis.com/v1/accounts:signUp?key=emulateur`, {
  method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email: `robot.${suffixe}@example.com`, password: 'Robot12345', returnSecureToken: true }),
}));
const parEmail = { jeton: inscriptionEmail.corps.idToken };
await echouer(parEmail, 'clientInscrire', { ...formGoogle, telephone: `+24204${suffixe}9` }, /numéro et votre mot de passe, ou avec Google/);
await echouer(parEmail, 'clientCompte', {}, /numéro et votre mot de passe, ou avec Google/);
ok('un compte e-mail créé directement auprès de Firebase (sans le serveur ni le test anti-robot) ne peut rien faire');

// ---------- Traces ----------
const appareilLina = nouvelAppareil();
await reussir(session, 'clientEnregistrerAppareil', { appareil_id: appareilLina, nom: 'Téléphone de Lina', plateforme: 'android' });
const vue = await reussir(session, 'clientSecurite', { appareil_id: appareilLina });
const types = vue.connexions.map((c) => c.type);
for (const t of ['CONNEXION_MOT_DE_PASSE', 'ECHEC_MOT_DE_PASSE', 'CONNEXION_SUSPENDUE', 'ECHEC_IDENTITE', 'MOT_DE_PASSE_REINITIALISE', 'MOT_DE_PASSE_CHANGE']) {
  verifier(types.includes(t), `trace ${t} absente : ${types}`);
}
const journal = await json(await fetch(`${FIRESTORE}:runQuery`, {
  method: 'POST', headers: owner,
  body: JSON.stringify({ structuredQuery: { from: [{ collectionId: 'journal_audit' }], where: { fieldFilter: { field: { fieldPath: 'objet_id' }, op: 'EQUAL', value: { stringValue: lina.uid } } } } }),
}));
const actions = journal.corps.filter((x) => x.document).map((x) => x.document.fields.action.stringValue);
for (const a of ['CLIENT_INSCRIT', 'CLIENT_MOT_DE_PASSE_REINITIALISE', 'CLIENT_MOT_DE_PASSE_CHANGE']) verifier(actions.includes(a), `journal sans ${a} : ${actions}`);
ok('« Sécurité du compte » montre les connexions, erreurs, pause, réinitialisation et changement ; journal d’audit complet');

console.log('\nParcours connexion sans SMS : tout est conforme.');
