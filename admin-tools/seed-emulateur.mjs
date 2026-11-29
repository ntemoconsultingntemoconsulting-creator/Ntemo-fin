#!/usr/bin/env node
/**
 * Remplit les ÉMULATEURS locaux avec des comptes de démonstration (un par rôle).
 * Refuse de s'exécuter si les émulateurs ne sont pas ciblés : impossible de toucher au projet en ligne.
 *
 *   firebase emulators:start --only auth,firestore     (à la racine du projet)
 *   node admin-tools/seed-emulateur.mjs
 *
 * Mot de passe de tous les comptes : demo1234 (uniquement valable dans l'émulateur).
 */
process.env.FIRESTORE_EMULATOR_HOST ??= '127.0.0.1:8080';
process.env.FIREBASE_AUTH_EMULATOR_HOST ??= '127.0.0.1:9099';

const { initializeApp } = await import('firebase-admin/app');
const { getAuth } = await import('firebase-admin/auth');
const { getFirestore, FieldValue } = await import('firebase-admin/firestore');

if (!process.env.FIRESTORE_EMULATOR_HOST || !process.env.FIREBASE_AUTH_EMULATOR_HOST) {
  console.error('Émulateurs non ciblés : arrêt par sécurité.');
  process.exit(1);
}

const PROJET = process.env.GOOGLE_CLOUD_PROJECT ?? 'project-11ec6340-9952-4350-aed';
initializeApp({ projectId: PROJET });
const auth = getAuth();
const db = getFirestore();

// Repartir de zéro : on vide la base de l'ÉMULATEUR (point d'accès propre à l'émulateur, qui
// n'existe pas en ligne). Sans cela, ce que les parcours de test ont créé resterait d'une fois sur l'autre.
const vidage = await fetch(`http://${process.env.FIRESTORE_EMULATOR_HOST}/emulator/v1/projects/${PROJET}/databases/(default)/documents`, { method: 'DELETE' });
if (!vidage.ok) {
  console.error(`Impossible de vider la base de l'émulateur (${vidage.status}).`);
  process.exit(1);
}
console.log('✔ Base de l’émulateur vidée.');

const COMPTES = [
  { email: 'superadmin@demo.local', prenoms: 'Sophie', nom: 'SUPER', roles: ['SUPER_ADMIN'] },
  { email: 'admin@demo.local', prenoms: 'Alain', nom: 'ADMIN', roles: ['ADMIN_NTEMO'] },
  { email: 'support@demo.local', prenoms: 'Sarah', nom: 'SUPPORT', roles: ['SUPPORT_NTEMO'] },
  { email: 'commercial@demo.local', prenoms: 'Cédric', nom: 'COMMERCIAL', roles: ['COMMERCIAL_NTEMO'] },
  { email: 'gestionnaire@demo.local', prenoms: 'Grâce', nom: 'GESTION', roles: ['GESTIONNAIRE_EMF', 'VALIDEUR_EMF'], emf: 'emf-demo' },
  { email: 'valideur@demo.local', prenoms: 'Victor', nom: 'VALIDEUR', roles: ['VALIDEUR_EMF'], emf: 'emf-demo' },
  { email: 'conformite@demo.local', prenoms: 'Carine', nom: 'CONFORMITE', roles: ['CONFORMITE_EMF'], emf: 'emf-demo' },
  { email: 'gestionnaire-autre@demo.local', prenoms: 'Olivier', nom: 'AUTRE', roles: ['GESTIONNAIRE_EMF'], emf: 'emf-autre' },
  { email: 'auditeur@demo.local', prenoms: 'Paul', nom: 'AUDIT', roles: ['AUDITEUR'] },
];

for (const c of COMPTES) {
  let u;
  try {
    u = await auth.getUserByEmail(c.email);
  } catch {
    u = await auth.createUser({ email: c.email, password: 'demo1234', displayName: `${c.prenoms} ${c.nom}` });
  }
  await auth.setCustomUserClaims(u.uid, { roles: c.roles, emf_id: c.emf ?? null });
  await db.doc(`personnel/${u.uid}`).set({
    email: c.email,
    nom: c.nom,
    prenoms: c.prenoms,
    organisation: c.emf ? 'EMF' : c.roles.includes('AUDITEUR') ? 'EXTERNE' : 'NTEMO',
    emf_id: c.emf ?? null,
    roles: c.roles,
    statut: 'ACTIF',
    updated_at: FieldValue.serverTimestamp(),
  });
  console.log(`✔ ${c.email.padEnd(26)} ${c.roles.join(', ')}${c.emf ? ` · ${c.emf}` : ''}`);
}
console.log('\nMot de passe : demo1234 (émulateur uniquement). Interface des émulateurs : http://127.0.0.1:4000');
