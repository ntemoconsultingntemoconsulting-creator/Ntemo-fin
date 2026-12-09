// Parcours « sécurité du compte » de l'application mobile, joué contre les émulateurs comme
// l'application [SEC-01..06, CPT-03] :
// - code PIN choisi au premier passage (code trop simple refusé, pas de second choix) ;
// - ouverture par PIN : codes erronés comptés, compteur remis à zéro par le bon code ;
// - empreinte : clé propre à l'appareil, refusée si elle est fausse ;
// - nouvel appareil signalé ; liste des appareils et des connexions ; déconnexion à distance, puis
//   retour possible seulement après une nouvelle connexion (mot de passe) ;
// - changement du code ; 5 codes erronés → compte bloqué, retraits compris ;
// - réinitialisation : connexion récente, date de naissance et numéro de pièce ; traces au journal d'audit ;
// - securite_clients illisible par le client.
// Prérequis : émulateurs démarrés, seeds exécutés, site en mode émulateur (BASE_URL).

import { exigerEmulateurs } from './garde.mjs';
import { clientVerifie, connexionMotDePasse, echouer, FIRESTORE, json, nouvelAppareil, ok, owner, reference, reussir, solde, suffixe, verifier } from './outils-client.mjs';

await exigerEmulateurs(process.env.BASE_URL ?? 'http://localhost:5173');

const eve = await clientVerifie('067', 'Eve');
const A = eve.preuve.appareil_id;

// ---------- Premier passage ----------
let etat = await reussir(eve, 'clientEnregistrerAppareil', { appareil_id: A, nom: 'Téléphone Android', plateforme: 'android' });
verifier(etat.pin_defini && etat.pin_longueur === 4 && !etat.bloque && !etat.revoque && etat.connexion_recente, `état : ${JSON.stringify(etat)}`);
await echouer(eve, 'clientDefinirPin', { appareil_id: A, pin: '0000' }, /chiffres répétés/);
await echouer(eve, 'clientDefinirPin', { appareil_id: A, pin: '456789' }, /suites/);
await echouer(eve, 'clientDefinirPin', { appareil_id: A, pin: '7391' }, /déjà choisi/);
const lecture = await fetch(`${FIRESTORE}/securite_clients/${eve.uid}`, { headers: { authorization: `Bearer ${eve.jeton}` } });
verifier(lecture.status === 403, `securite_clients lisible par le client : ${lecture.status}`);
ok('code PIN choisi au premier passage ; « 0000 » et « 456789 » refusés ; pas de second choix ; empreinte du code illisible par le client');

// ---------- Ouverture par PIN ----------
await echouer(eve, 'clientDeverrouiller', { appareil_id: A, pin: '1111' }, /Il vous reste 4 essais/);
await echouer(eve, 'clientDeverrouiller', { appareil_id: A, pin: '1112' }, /Il vous reste 3 essais/);
await reussir(eve, 'clientDeverrouiller', { appareil_id: A, pin: '2580' });
await echouer(eve, 'clientDeverrouiller', { appareil_id: A, pin: '1111' }, /Il vous reste 4 essais/);
await reussir(eve, 'clientDeverrouiller', { appareil_id: A, pin: '2580' });
await echouer(eve, 'clientDeverrouiller', { appareil_id: nouvelAppareil(), pin: '2580' }, /Appareil non reconnu/);
ok('ouverture : codes erronés comptés (« il vous reste 4, puis 3 essais »), le bon code remet le compteur à zéro ; appareil inconnu refusé');

// ---------- Empreinte ----------
await echouer(eve, 'clientActiverBiometrie', { appareil_id: A, pin: '1111' }, /Il vous reste 4 essais/);
const { cle_biometrie: cle } = await reussir(eve, 'clientActiverBiometrie', { appareil_id: A, pin: '2580' });
verifier(typeof cle === 'string' && cle.length >= 40, `clé : ${cle}`);
await reussir(eve, 'clientDeverrouiller', { appareil_id: A, cle_biometrie: cle });
await echouer(eve, 'clientDeverrouiller', { appareil_id: A, cle_biometrie: `${cle.slice(0, -2)}xx` }, /saisissez votre code PIN/);
etat = await reussir(eve, 'clientEnregistrerAppareil', { appareil_id: A, nom: 'Téléphone Android', plateforme: 'android' });
verifier(etat.biometrie, 'empreinte activée sur cet appareil');
ok('empreinte activée avec le code PIN : la clé de l’appareil ouvre l’application ; une fausse clé renvoie au code PIN (sans compter d’essai)');

// ---------- Nouvel appareil, déconnexion à distance ----------
const numero = `+242${eve.numero}`;
const tablette = await connexionMotDePasse(numero);
const B = nouvelAppareil();
etat = await reussir(tablette, 'clientEnregistrerAppareil', { appareil_id: B, nom: 'Tablette', plateforme: 'android' });
verifier(etat.pin_defini && !etat.biometrie, `tablette : ${JSON.stringify(etat)}`);
await reussir(tablette, 'clientDeverrouiller', { appareil_id: B, pin: '2580' });
let vue = await reussir(eve, 'clientSecurite', { appareil_id: A });
verifier(vue.appareils.length === 2 && vue.appareils[0].actuel && vue.appareils[0].id === A && vue.appareils[1].nom === 'Tablette', `appareils : ${JSON.stringify(vue.appareils)}`);
const types = vue.connexions.map((c) => c.type);
for (const t of ['NOUVEL_APPAREIL', 'OUVERTURE_PIN', 'OUVERTURE_BIOMETRIE', 'ECHEC_PIN', 'BIOMETRIE_ACTIVEE', 'PIN_CREE']) verifier(types.includes(t), `connexion ${t} absente : ${types}`);
verifier(vue.connexions[0].type === 'OUVERTURE_PIN' && vue.connexions[0].appareil === 'Tablette' && !vue.connexions[0].actuel, `dernière connexion : ${JSON.stringify(vue.connexions[0])}`);
ok('connexion sur une tablette : signalée (« Nouvel appareil ») ; « Sécurité du compte » liste les 2 appareils et les dernières connexions');

await echouer(eve, 'clientDeconnecterAppareil', { appareil_id: A, cible: A }, /Se déconnecter/);
await reussir(eve, 'clientDeconnecterAppareil', { appareil_id: A, cible: B });
await echouer(tablette, 'clientDeverrouiller', { appareil_id: B, pin: '2580' }, /a été déconnecté/);
const deconnecte = await echouer(tablette, 'clientRetirer', { reference: reference(), montant: 1000, pin: '2580', appareil_id: B }, 'UNAUTHENTICATED');
verifier(deconnecte.details?.raison === 'APPAREIL_DECONNECTE', `raison : ${JSON.stringify(deconnecte)}`);
etat = await reussir(tablette, 'clientEnregistrerAppareil', { appareil_id: B, nom: 'Tablette', plateforme: 'android' });
verifier(etat.revoque, 'la session d’avant la déconnexion reste refusée');
await new Promise((r) => setTimeout(r, 1100)); // auth_time est à la seconde
const tablette2 = await connexionMotDePasse(numero);
etat = await reussir(tablette2, 'clientEnregistrerAppareil', { appareil_id: B, nom: 'Tablette', plateforme: 'android' });
verifier(!etat.revoque, `après une nouvelle connexion : ${JSON.stringify(etat)}`);
await reussir(tablette2, 'clientDeverrouiller', { appareil_id: B, pin: '2580' });
vue = await reussir(eve, 'clientSecurite', { appareil_id: A });
verifier(vue.connexions.some((c) => c.type === 'APPAREIL_DECONNECTE') && vue.connexions.some((c) => c.type === 'RECONNEXION'), 'traces de la déconnexion et de la reconnexion');
ok('déconnexion de la tablette à distance : plus rien n’y passe (« Cet appareil a été déconnecté ») jusqu’à une nouvelle connexion avec le mot de passe');

// ---------- Changement du code ----------
await echouer(eve, 'clientChangerPin', { appareil_id: A, ancien: '1111', nouveau: '7391' }, /Il vous reste 4 essais/);
await echouer(eve, 'clientChangerPin', { appareil_id: A, ancien: '2580', nouveau: '9999' }, /chiffres répétés/);
etat = await reussir(eve, 'clientChangerPin', { appareil_id: A, ancien: '2580', nouveau: '739146' });
verifier(etat.pin_longueur === 6, `nouveau code : ${JSON.stringify(etat)}`);
await echouer(eve, 'clientDeverrouiller', { appareil_id: A, pin: '2580' }, /Code PIN incorrect/);
await reussir(eve, 'clientDeverrouiller', { appareil_id: A, pin: '739146' });
eve.preuve.pin = '739146';
ok('changement du code PIN (ancien code exigé) : passage à 6 chiffres ; l’ancien code ne marche plus');

// ---------- Blocage ----------
const avant = await solde(eve);
for (let i = 4; i >= 1; i--) await echouer(eve, 'clientRetirer', { reference: reference(), montant: 1000, pin: '000001' }, new RegExp(`reste ${i} essai`));
const blocage = await echouer(eve, 'clientRetirer', { reference: reference(), montant: 1000, pin: '000001' }, /compte est bloqué/);
verifier(blocage.details?.raison === 'PIN_BLOQUE', `raison : ${JSON.stringify(blocage)}`);
await echouer(eve, 'clientRetirer', { reference: reference(), montant: 1000 }, /bloqué après plusieurs codes/);
await echouer(eve, 'clientDeverrouiller', { appareil_id: A, cle_biometrie: cle }, /bloqué/);
await echouer(tablette2, 'clientDeverrouiller', { appareil_id: B, pin: '739146' }, /bloqué/);
verifier((await solde(eve)) === avant, 'rien retiré pendant les essais');
etat = await reussir(eve, 'clientEnregistrerAppareil', { appareil_id: A, nom: 'Téléphone Android', plateforme: 'android' });
verifier(etat.bloque, 'compte bloqué');
ok('5 codes erronés pendant un retrait : compte bloqué, même avec le bon code, l’empreinte ou un autre appareil ; rien retiré');

// ---------- Réinitialisation ----------
// Le portail range le dernier dossier validé sur la fiche ; clientVerifie ne le fait pas, on l'ajoute.
const dossierId = `dossier-tontine-067-${suffixe}`;
const maj = await fetch(`${FIRESTORE}/utilisateurs/${eve.uid}?updateMask.fieldPaths=dernier_dossier_kyc`, {
  method: 'PATCH', headers: owner, body: JSON.stringify({ fields: { dernier_dossier_kyc: { stringValue: dossierId } } }),
});
verifier(maj.ok, `fiche : ${maj.status}`);
const reconnecte = await connexionMotDePasse(numero);
await echouer(reconnecte, 'clientReinitialiserPin', { appareil_id: A, nouveau: '4826', date_naissance: '1991-06-15', numero_piece: `CG-067${suffixe}` }, /ne correspondent pas/);
await echouer(reconnecte, 'clientReinitialiserPin', { appareil_id: A, nouveau: '4826', date_naissance: '1990-06-15', numero_piece: 'CG-000' }, /ne correspondent pas/);
await echouer(reconnecte, 'clientReinitialiserPin', { appareil_id: A, nouveau: '1234', date_naissance: '1990-06-15', numero_piece: `CG-067${suffixe}` }, /suites/);
etat = await reussir(reconnecte, 'clientReinitialiserPin', { appareil_id: A, nouveau: '4826', date_naissance: '1990-06-15', numero_piece: ` cg 067${suffixe} ` });
verifier(etat.pin_defini && !etat.bloque && etat.pin_longueur === 4, `après réinitialisation : ${JSON.stringify(etat)}`);
const retrait = await reussir(reconnecte, 'clientRetirer', { reference: reference(), montant: 1000, pin: '4826', appareil_id: A });
verifier(retrait.operation_id, 'retrait possible avec le nouveau code');
ok('réinitialisation après une nouvelle connexion : date de naissance et numéro de pièce vérifiés (erreurs refusées), nouveau code ; compte débloqué');

const journal = await json(await fetch(`${FIRESTORE}:runQuery`, {
  method: 'POST', headers: owner,
  body: JSON.stringify({ structuredQuery: { from: [{ collectionId: 'journal_audit' }], where: { fieldFilter: { field: { fieldPath: 'objet_id' }, op: 'EQUAL', value: { stringValue: eve.uid } } } } }),
}));
const actions = journal.corps.filter((x) => x.document).map((x) => x.document.fields.action.stringValue);
for (const a of ['CLIENT_NOUVEL_APPAREIL', 'CLIENT_APPAREIL_DECONNECTE', 'CLIENT_PIN_CHANGE', 'CLIENT_COMPTE_BLOQUE_PIN', 'CLIENT_PIN_REINITIALISE']) {
  verifier(actions.includes(a), `journal d'audit sans ${a} : ${actions}`);
}
ok('journal d’audit : nouvel appareil, déconnexion à distance, changement de code, blocage et réinitialisation');

console.log('\nParcours sécurité du compte : tout est conforme.');
