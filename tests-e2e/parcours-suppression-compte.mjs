// Suppression du compte par le client (Profil → « Supprimer mon compte ») : obstacles, code PIN,
// effets (connexion impossible, fiche clôturée chez l'EMF, numéro libéré). Émulateurs uniquement.
import { exigerEmulateurs } from './garde.mjs';
import {
  AUTH, FIRESTORE, P, owner, ok, verifier, json, reussir, echouer, creerCompte, connexionMotDePasse,
  formulaireInscription, securiser, clientVerifie, suffixe, reference,
} from './outils-client.mjs';

await exigerEmulateurs(process.env.BASE_URL);
const lire = async (chemin) => json(await fetch(`${FIRESTORE}/${chemin}`, { headers: owner }));

// 1. Client avec de l'argent sur son épargne : refus, avec la raison et la liste des obstacles.
const riche = await clientVerifie('069', 'Riche');
await echouer(riche, 'clientSupprimerCompte', { ...riche.preuve, confirmation: 'SUPPRIMER' }, /retirez-le d’abord/);
const tout = await echouer(riche, 'clientSupprimerCompte', { ...riche.preuve, confirmation: 'SUPPRIMER' }, /FAILED_PRECONDITION/);
verifier(tout.details?.raison === 'OBSTACLES' && tout.details.obstacles.length >= 1, `obstacles : ${JSON.stringify(tout.details)}`);
ok('argent sur l’épargne : suppression refusée, obstacles listés');

// 2. Mot de confirmation et code PIN exigés.
const numero = `+24206${suffixe}7`;
const c = await securiser(await creerCompte(numero, formulaireInscription('SUPPR', 'Léa')));
await echouer(c, 'clientSupprimerCompte', { ...c.preuve, confirmation: 'oui' }, /Tapez SUPPRIMER/);
await echouer(c, 'clientSupprimerCompte', { appareil_id: c.preuve.appareil_id, pin: '9999', confirmation: 'SUPPRIMER' }, /essais/);
ok('mot « SUPPRIMER » et bon code PIN exigés');

// 3. Suppression : fiche clôturée et gardée, numéro libéré, sécurité effacée, connexion impossible.
await reussir(c, 'clientSupprimerCompte', { ...c.preuve, confirmation: 'supprimer' });
const fiche = await lire(`utilisateurs/${c.uid}`);
verifier(fiche.corps.fields?.statut?.stringValue === 'CLOTURE' && fiche.corps.fields?.suppression, `fiche : ${JSON.stringify(fiche.corps.fields?.statut)}`);
verifier((await lire(`telephones_clients/${encodeURIComponent(numero)}`)).statut === 404, 'numéro encore réservé');
verifier((await lire(`securite_clients/${c.uid}`)).statut === 404, 'sécurité non effacée');
const compteAuth = await json(await fetch(`${AUTH}/identitytoolkit.googleapis.com/v1/projects/${P}/accounts:lookup`, {
  method: 'POST', headers: owner, body: JSON.stringify({ localId: [c.uid] }),
}));
verifier(!compteAuth.corps.users?.length, 'compte de connexion encore présent');
const audit = await json(await fetch(`${FIRESTORE}:runQuery`, {
  method: 'POST', headers: owner,
  body: JSON.stringify({ structuredQuery: { from: [{ collectionId: 'journal_audit' }], where: { fieldFilter: { field: { fieldPath: 'acteur_id' }, op: 'EQUAL', value: { stringValue: c.uid } } } } }),
}));
verifier(audit.corps.some?.((x) => x.document?.fields?.action?.stringValue === 'CLIENT_COMPTE_SUPPRIME'), 'journal d’audit sans la suppression');
ok('compte supprimé : fiche clôturée gardée, numéro libéré, sécurité effacée, journalisé');

const connexion = await fetch(`http://127.0.0.1:5001/${P}/africa-south1/clientConnexion`, {
  method: 'POST', headers: { 'content-type': 'application/json' },
  body: JSON.stringify({ data: { telephone: numero, mot_de_passe: 'Mangue2026', turnstile: 'jeton-e2e' } }),
}).then((r) => r.json());
verifier(connexion.error, `connexion encore possible : ${JSON.stringify(connexion)}`);
ok('connexion refusée après suppression');

// 4. Le même numéro peut servir à une nouvelle inscription.
const nouveau = await creerCompte(numero, formulaireInscription('SUPPR', 'Léa'));
verifier(nouveau.uid && nouveau.uid !== c.uid, 'nouvelle inscription impossible');
await connexionMotDePasse(numero);
ok('nouvelle inscription avec le même numéro');
void reference;
