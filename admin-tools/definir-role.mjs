#!/usr/bin/env node
/**
 * Attribue des rôles à un membre du personnel (custom claims Firebase + fiche personnel/{uid}).
 * Sert surtout à créer le PREMIER super administrateur ; ensuite, l'écran « Personnel et rôles »
 * passera par une Cloud Function qui fait la même chose.
 *
 * Authentification, au choix :
 *   - Recommandé, sans fichier de clé : vos identifiants Google via gcloud
 *       gcloud auth application-default login
 *       gcloud auth application-default set-quota-project <ID_PROJET>
 *   - Ou une clé de compte de service désignée par GOOGLE_APPLICATION_CREDENTIALS (jamais commitée).
 *
 * Exemples :
 *   node definir-role.mjs --projet <ID_PROJET> --email admin@ntemo.cg --roles SUPER_ADMIN --prenoms Fortune --nom OKOMBI
 *   node definir-role.mjs --email gestion@emf.cg --roles GESTIONNAIRE_EMF,VALIDEUR_EMF --emf emf-pilote --prenoms … --nom …
 *   node definir-role.mjs --email x@ntemo.cg --desactiver
 */
import { parseArgs } from 'node:util';
import { initializeApp, applicationDefault } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { getFirestore, FieldValue } from 'firebase-admin/firestore';

const ROLES = [
  'SUPER_ADMIN',
  'ADMIN_NTEMO',
  'SUPPORT_NTEMO',
  'COMMERCIAL_NTEMO',
  'GESTIONNAIRE_EMF',
  'VALIDEUR_EMF',
  'CONFORMITE_EMF',
  'AUDITEUR',
];
const ROLES_EMF = ['GESTIONNAIRE_EMF', 'VALIDEUR_EMF', 'CONFORMITE_EMF'];
const ROLES_NTEMO = ['SUPER_ADMIN', 'ADMIN_NTEMO', 'SUPPORT_NTEMO', 'COMMERCIAL_NTEMO'];

const { values: a } = parseArgs({
  options: {
    projet: { type: 'string' },
    email: { type: 'string' },
    roles: { type: 'string' },
    emf: { type: 'string' },
    nom: { type: 'string' },
    prenoms: { type: 'string' },
    fonction: { type: 'string' },
    desactiver: { type: 'boolean', default: false },
  },
});

function echec(message) {
  console.error(`Erreur : ${message}`);
  process.exit(1);
}

if (!a.email) echec('--email est obligatoire');
// Avec des identifiants utilisateur (gcloud), l'ID du projet n'est pas déductible : il faut le donner.
const projectId = a.projet ?? process.env.GOOGLE_CLOUD_PROJECT;
if (!projectId) echec('--projet est obligatoire (ID du projet Firebase, ex. project-11ec…)');

initializeApp({ credential: applicationDefault(), projectId });
const auth = getAuth();
const db = getFirestore();
const email = a.email.trim().toLowerCase();

async function journaliser(action, uid, apres) {
  await db.collection('journal_audit').add({
    horodatage: FieldValue.serverTimestamp(),
    acteur_type: 'OUTIL_ADMIN',
    acteur_id: process.env.USER ?? 'inconnu',
    action,
    objet_type: 'PERSONNEL',
    objet_id: uid,
    valeur_apres: apres,
  });
}

if (a.desactiver) {
  const u = await auth.getUserByEmail(email);
  await auth.updateUser(u.uid, { disabled: true });
  await auth.setCustomUserClaims(u.uid, {});
  await auth.revokeRefreshTokens(u.uid);
  await db.doc(`personnel/${u.uid}`).set(
    { statut: 'DESACTIVE', roles: [], updated_at: FieldValue.serverTimestamp() },
    { merge: true },
  );
  await journaliser('PERSONNEL_DESACTIVE', u.uid, { statut: 'DESACTIVE' });
  console.log(`Compte ${email} désactivé et sessions révoquées.`);
  process.exit(0);
}

const roles = (a.roles ?? '').split(',').map((r) => r.trim()).filter(Boolean);
if (roles.length === 0) echec('--roles est obligatoire (ex. SUPER_ADMIN)');
const inconnus = roles.filter((r) => !ROLES.includes(r));
if (inconnus.length) echec(`rôle(s) inconnu(s) : ${inconnus.join(', ')}. Valides : ${ROLES.join(', ')}`);

const estEmf = roles.some((r) => ROLES_EMF.includes(r));
const estNtemo = roles.some((r) => ROLES_NTEMO.includes(r));
if (estEmf && estNtemo) echec('une même personne ne peut pas cumuler des rôles NTÊMO et EMF (cloisonnement)');
if (estEmf && !a.emf) echec('--emf est obligatoire pour un rôle EMF');
if (!estEmf && a.emf) echec('--emf ne s’utilise qu’avec un rôle EMF');

let utilisateur;
let cree = false;
try {
  utilisateur = await auth.getUserByEmail(email);
} catch (e) {
  if (e.code !== 'auth/user-not-found') throw e;
  if (!a.nom || !a.prenoms) echec('--nom et --prenoms sont obligatoires pour un nouveau compte');
  utilisateur = await auth.createUser({
    email,
    emailVerified: false,
    displayName: `${a.prenoms} ${a.nom}`,
  });
  cree = true;
}

const claims = { roles, emf_id: estEmf ? a.emf : null };
await auth.setCustomUserClaims(utilisateur.uid, claims);
// Les jetons déjà émis gardent les anciens rôles jusqu'à leur expiration (1 h) : on force la reconnexion.
await auth.revokeRefreshTokens(utilisateur.uid);
if (utilisateur.disabled) await auth.updateUser(utilisateur.uid, { disabled: false });

const fiche = {
  email,
  organisation: estEmf ? 'EMF' : roles.includes('AUDITEUR') ? 'EXTERNE' : 'NTEMO',
  emf_id: claims.emf_id,
  roles,
  statut: 'ACTIF',
  updated_at: FieldValue.serverTimestamp(),
  ...(a.nom && { nom: a.nom }),
  ...(a.prenoms && { prenoms: a.prenoms }),
  ...(a.fonction && { fonction: a.fonction }),
  ...(cree && { created_at: FieldValue.serverTimestamp() }),
};
await db.doc(`personnel/${utilisateur.uid}`).set(fiche, { merge: true });
await journaliser(cree ? 'PERSONNEL_CREE' : 'ROLES_MODIFIES', utilisateur.uid, claims);

console.log(`${cree ? 'Compte créé' : 'Compte mis à jour'} : ${email} (uid ${utilisateur.uid})`);
console.log(`Rôles : ${roles.join(', ')}${claims.emf_id ? ` · EMF ${claims.emf_id}` : ''}`);
if (cree) {
  const lien = await auth.generatePasswordResetLink(email);
  console.log('\nLien pour que la personne choisisse son mot de passe (à transmettre de façon sûre) :');
  console.log(lien);
}
