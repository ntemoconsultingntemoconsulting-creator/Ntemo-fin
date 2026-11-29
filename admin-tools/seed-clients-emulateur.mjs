#!/usr/bin/env node
/**
 * Remplit les ÉMULATEURS avec des clients et des dossiers KYC de démonstration (étape 4),
 * en attendant l'application mobile. Les pièces sont de fausses images marquées « SPÉCIMEN ».
 * Refuse de s'exécuter hors émulateurs.
 *
 *   node admin-tools/seed-emulateur.mjs           (comptes du personnel)
 *   node admin-tools/seed-clients-emulateur.mjs   (EMF de démo, clients, dossiers, pièces)
 */
process.env.FIRESTORE_EMULATOR_HOST ??= '127.0.0.1:8080';
process.env.FIREBASE_STORAGE_EMULATOR_HOST ??= '127.0.0.1:9199';

const { initializeApp } = await import('firebase-admin/app');
const { getFirestore, FieldValue, Timestamp } = await import('firebase-admin/firestore');
const { getStorage } = await import('firebase-admin/storage');

const PROJET = process.env.GOOGLE_CLOUD_PROJECT ?? 'project-11ec6340-9952-4350-aed';
initializeApp({ projectId: PROJET, storageBucket: `${PROJET}.firebasestorage.app` });
const db = getFirestore();
const bucket = getStorage().bucket();

const jour = (decalageJours) => {
  const d = new Date();
  d.setUTCDate(d.getUTCDate() + decalageJours);
  return d.toISOString().slice(0, 10);
};
const ilYa = (heures) => Timestamp.fromMillis(Date.now() - heures * 3_600_000);
const meta = { updated_at: FieldValue.serverTimestamp(), updated_by: 'seed', audit_id: 'seed' };

// ---------- EMF et plafonds ----------
for (const [code, sigle, nom] of [
  ['emf-demo', 'EMF Démo', 'Mutuelle de Démonstration'],
  ['emf-autre', 'EMF Autre', 'Caisse d’Épargne Autre'],
]) {
  const ref = db.doc(`emf/${code}`);
  if (!(await ref.get()).exists) {
    await ref.set({
      code, raison_sociale: nom, sigle, numero_agrement_cobac: `COBAC-${code}`, ville: 'Brazzaville',
      adresse: null, telephone: null, email: null, statut: 'ACTIF',
      parametres: { seuil_retrait_double_validation: 500000, delai_retrait_anticipe_jours: 7, frais_retrait_anticipe_pct: 0, heure_cloture_journee: '18:00' },
      created_at: FieldValue.serverTimestamp(), created_by: 'seed', ...meta,
    });
  }
  const plafonds = { 1: [200000, 100000, 100000, 200000, 500000, 5], 2: [2000000, 500000, 500000, 1000000, 5000000, 20], 3: [10000000, 2000000, 2000000, 5000000, 20000000, 50] };
  for (const [n, v] of Object.entries(plafonds)) {
    await db.doc(`emf/${code}/plafonds_kyc/${n}`).set({
      niveau: Number(n), solde_max: v[0], depot_max_operation: v[1], retrait_max_operation: v[2],
      cumul_max_jour: v[3], cumul_max_mois: v[4], nb_operations_max_jour: v[5], ...meta,
    });
  }
}

// ---------- Fausses pièces (SVG) ----------
const echapper = (t) => String(t).replace(/&/g, '&amp;').replace(/</g, '&lt;');
function carte({ titre, lignes, couleur = '#0b3d9c' }) {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="640" height="400" viewBox="0 0 640 400">
  <rect width="640" height="400" rx="24" fill="#f4f7fc" stroke="${couleur}" stroke-width="6"/>
  <rect width="640" height="64" rx="24" fill="${couleur}"/><rect y="40" width="640" height="24" fill="${couleur}"/>
  <text x="32" y="42" font-family="sans-serif" font-size="24" font-weight="bold" fill="#fff">${echapper(titre)}</text>
  <rect x="32" y="96" width="150" height="190" rx="10" fill="#c9d3e6"/>
  <circle cx="107" cy="160" r="38" fill="#8a9bbd"/><rect x="57" y="210" width="100" height="60" rx="30" fill="#8a9bbd"/>
  ${lignes.map((l, i) => `<text x="210" y="${120 + i * 36}" font-family="sans-serif" font-size="20" fill="#1c2433">${echapper(l)}</text>`).join('')}
  <text x="320" y="370" font-family="sans-serif" font-size="56" font-weight="bold" fill="#d33" opacity="0.35" text-anchor="middle" transform="rotate(-12 320 370)">SPÉCIMEN</text>
</svg>`;
}
function selfie(prenom) {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="400" height="400" viewBox="0 0 400 400">
  <rect width="400" height="400" fill="#e8eef8"/><circle cx="200" cy="160" r="80" fill="#8a9bbd"/>
  <rect x="90" y="260" width="220" height="140" rx="70" fill="#8a9bbd"/>
  <text x="200" y="385" font-family="sans-serif" font-size="22" text-anchor="middle" fill="#1c2433">Selfie : ${echapper(prenom)}</text>
  <text x="200" y="60" font-family="sans-serif" font-size="40" font-weight="bold" fill="#d33" opacity="0.35" text-anchor="middle">SPÉCIMEN</text>
</svg>`;
}
async function deposer(chemin, svg) {
  await bucket.file(chemin).save(Buffer.from(svg, 'utf8'), { contentType: 'image/svg+xml' });
  return chemin;
}

// ---------- Clients et dossiers ----------
const CLIENTS = [
  { uid: 'client-jean', emf: 'emf-demo', prenoms: 'Jean', nom: 'MOUKALA', naissance: '1988-04-12', tel: '+242 06 123 45 67', ville: 'Brazzaville', quartier: 'Poto-Poto', profession: 'Commerçant', niveau: 1,
    dossier: { niveau: 2, piece: 'CNI', numero: 'CG-1988-445566', delivrance: jour(-900), expiration: jour(2000), heures: 30 } },
  { uid: 'client-grace', emf: 'emf-demo', prenoms: 'Grâce', nom: 'NKOUKA', naissance: '1995-09-03', tel: '+242 05 222 33 44', ville: 'Brazzaville', quartier: 'Bacongo', profession: 'Enseignante', niveau: 1,
    dossier: { niveau: 2, piece: 'PASSEPORT', numero: 'OA0099887', delivrance: jour(-3700), expiration: jour(-20), heures: 6 } },
  { uid: 'client-mireille', emf: 'emf-demo', prenoms: 'Mireille', nom: 'BOUKAKA', naissance: jour(-365 * 17 - 30), tel: '+242 06 777 88 99', ville: 'Pointe-Noire', quartier: 'Tié-Tié', profession: 'Élève', niveau: 1,
    dossier: { niveau: 2, piece: 'CNI', numero: 'CG-2009-112233', delivrance: jour(-200), expiration: jour(3000), heures: 3 } },
  { uid: 'client-paul', emf: 'emf-demo', prenoms: 'Paul', nom: 'MAKAYA', naissance: '1979-01-20', tel: '+242 06 555 00 11', ville: 'Brazzaville', quartier: 'Moungali', profession: 'Entrepreneur', niveau: 2, compte: 'EMFD-000102',
    dossier: { niveau: 3, piece: 'PASSEPORT', numero: 'OA0011223', delivrance: jour(-400), expiration: jour(3200), heures: 50 } },
  { uid: 'client-sarah', emf: 'emf-demo', prenoms: 'Sarah', nom: 'LOEMBA', naissance: '1992-06-30', tel: '+242 05 444 12 12', ville: 'Brazzaville', quartier: 'Ouenzé', profession: 'Infirmière', niveau: 2, compte: 'EMFD-000087' },
  { uid: 'client-pierre', emf: 'emf-demo', prenoms: 'Pierre', nom: 'NGOMA', naissance: '2000-12-01', tel: '+242 06 999 01 02', ville: 'Dolisie', quartier: null, profession: 'Étudiant', niveau: 1 },
  { uid: 'client-autre', emf: 'emf-autre', prenoms: 'Albert', nom: 'AUTRE-EMF', naissance: '1985-05-05', tel: '+242 06 000 99 88', ville: 'Brazzaville', quartier: null, profession: 'Chauffeur', niveau: 1,
    dossier: { niveau: 2, piece: 'CNI', numero: 'CG-1985-000001', delivrance: jour(-100), expiration: jour(3000), heures: 10 } },
];

for (const c of CLIENTS) {
  const dossierId = c.dossier ? `dossier-${c.uid}` : null;
  await db.doc(`utilisateurs/${c.uid}`).set({
    emf_id: c.emf, telephone: c.tel, email: null, nom: c.nom, prenoms: c.prenoms, date_naissance: c.naissance, sexe: null,
    adresse: null, ville: c.ville, quartier: c.quartier, profession: c.profession, langue: 'fr',
    niveau_kyc: c.niveau, statut: c.compte ? 'ACTIF' : 'EN_INSCRIPTION',
    compte_epargne: c.compte ? { numero: c.compte, ouvert_le: ilYa(24 * 60), ouvert_par: 'seed' } : null,
    dernier_dossier_kyc: null, created_at: ilYa(24 * 90), ...meta,
  });
  if (!c.dossier) continue;
  const d = c.dossier;
  const dossierChemin = `kyc/${c.emf}/${c.uid}/${dossierId}`;
  const lignesPiece = [`NOM : ${c.nom}`, `PRÉNOMS : ${c.prenoms}`, `NÉ(E) LE : ${c.naissance.split('-').reverse().join('/')}`, `N° : ${d.numero}`, `EXPIRE LE : ${d.expiration.split('-').reverse().join('/')}`];
  const documents = [
    { type: 'PIECE_RECTO', chemin: await deposer(`${dossierChemin}/recto.svg`, carte({ titre: d.piece === 'CNI' ? 'RÉPUBLIQUE DU CONGO · CARTE D’IDENTITÉ' : 'RÉPUBLIQUE DU CONGO · PASSEPORT', lignes: lignesPiece })) },
    { type: 'PIECE_VERSO', chemin: await deposer(`${dossierChemin}/verso.svg`, carte({ titre: 'VERSO', lignes: [`Délivrée le ${d.delivrance.split('-').reverse().join('/')}`, `Lieu : ${c.ville}`, `Profession : ${c.profession}`], couleur: '#2e9e3a' })) },
    { type: 'SELFIE', chemin: await deposer(`${dossierChemin}/selfie.svg`, selfie(c.prenoms)) },
  ];
  await db.doc(`dossiers_kyc/${dossierId}`).set({
    utilisateur_id: c.uid, emf_id: c.emf, niveau_demande: d.niveau, type_piece: d.piece, numero_piece: d.numero,
    date_delivrance: d.delivrance, date_expiration: d.expiration, documents,
    statut: 'SOUMIS', motif: null, revu_par: null, revu_le: null, soumis_le: ilYa(d.heures), ...meta,
  });
}

// Un ancien dossier déjà refusé, pour l'historique de Sarah.
await db.doc('dossiers_kyc/dossier-sarah-ancien').set({
  utilisateur_id: 'client-sarah', emf_id: 'emf-demo', niveau_demande: 2, type_piece: 'CNI', numero_piece: 'CG-1992-778899',
  date_delivrance: jour(-1500), date_expiration: jour(1500), documents: [], statut: 'REFUSE',
  motif: 'Pièce illisible ou incomplète', revu_par: 'seed', revu_le: ilYa(24 * 70), soumis_le: ilYa(24 * 71), ...meta,
});

// ---------- Réclamations de démonstration (étape 8) ----------
const RECLAMATIONS = [
  { id: 'rec-retard', client: 'client-sarah', emf: 'emf-demo', nom: 'Sarah LOEMBA', tel: '+242 05 444 12 12', categorie: 'OPERATION', priorite: 'HAUTE',
    objet: 'Retrait débité mais argent non reçu', description: 'J’ai retiré 25 000 FCFA vers mon MTN avant-hier, mon solde a baissé mais je n’ai rien reçu.',
    statut: 'EN_COURS', heures: 60, assigne: true },
  { id: 'rec-escaladee', client: 'client-jean', emf: 'emf-demo', nom: 'Jean MOUKALA', tel: '+242 06 123 45 67', categorie: 'COMPTE_KYC', priorite: 'NORMALE',
    objet: 'Compte toujours au niveau 1', description: 'J’ai envoyé ma carte d’identité il y a une semaine et mon compte n’est pas encore validé.',
    statut: 'ESCALADEE_EMF', heures: 20, assigne: true, motif: 'Merci de vérifier où en est le dossier KYC de ce client.' },
  { id: 'rec-autre-emf', client: 'client-autre', emf: 'emf-autre', nom: 'Albert AUTRE-EMF', tel: '+242 06 000 99 88', categorie: 'OPERATION', priorite: 'NORMALE',
    objet: 'Dépôt en double', description: 'Mon dépôt apparaît deux fois.', statut: 'ESCALADEE_EMF', heures: 10, assigne: true, motif: 'Vérifier le doublon.' },
  { id: 'rec-resolue', client: 'client-pierre', emf: 'emf-demo', nom: 'Pierre NGOMA', tel: '+242 06 999 01 02', categorie: 'ABONNEMENT', priorite: 'NORMALE',
    objet: 'Comment changer d’offre ?', description: 'Je voudrais passer à l’offre Standard.', statut: 'RESOLUE', heures: 100, resoluApres: 5, assigne: true,
    resolution: 'Explications données : le changement se fait dans Paramètres > Abonnement.' },
];
for (const r of RECLAMATIONS) {
  const cree = ilYa(r.heures);
  await db.doc(`reclamations/${r.id}`).set({
    numero: `REC-DEMO-${r.id.slice(4, 8).toUpperCase()}`, utilisateur_id: r.client, emf_id: r.emf, client_nom: r.nom, client_telephone: r.tel,
    categorie: r.categorie, priorite: r.priorite, objet: r.objet, description: r.description, reference_operation: null, canal: 'TELEPHONE',
    statut: r.statut, assigne_a: r.assigne ? 'support-demo' : null, assigne_nom: r.assigne ? 'Sarah SUPPORT' : null,
    escaladee_le: r.motif ? ilYa(r.heures - 2) : null, motif_escalade: r.motif ?? null, reponse_emf: null,
    resolue_le: r.resoluApres ? ilYa(r.heures - r.resoluApres) : null, resolution: r.resolution ?? null,
    cree_par: 'support-demo', created_at: cree, updated_at: FieldValue.serverTimestamp(), updated_by: 'seed',
  });
  const fil = [
    { auteur_type: 'SUPPORT', auteur_nom: 'Sarah SUPPORT', contenu: 'Réclamation enregistrée (téléphone).', visibilite: 'PUBLIC', evenement: 'CREATION', h: r.heures },
    { auteur_type: 'SUPPORT', auteur_nom: 'Sarah SUPPORT', contenu: 'Prise en charge', visibilite: 'PUBLIC', evenement: 'PRENDRE_EN_CHARGE', h: r.heures - 1 },
  ];
  if (r.motif) fil.push({ auteur_type: 'SUPPORT', auteur_nom: 'Sarah SUPPORT', contenu: `Escaladée à l’EMF : ${r.motif}`, visibilite: 'EQUIPE', evenement: 'ESCALADER', h: r.heures - 2 });
  if (r.resolution) fil.push({ auteur_type: 'SUPPORT', auteur_nom: 'Sarah SUPPORT', contenu: `Résolue : ${r.resolution}`, visibilite: 'PUBLIC', evenement: 'RESOUDRE', h: r.heures - r.resoluApres });
  for (const [i, m] of fil.entries()) {
    const { h, ...reste } = m;
    await db.doc(`reclamations/${r.id}/messages/m${i}`).set({ ...reste, auteur_id: 'support-demo', cree_le: ilYa(h) });
  }
}

console.log(`✔ ${CLIENTS.length} clients, ${CLIENTS.filter((c) => c.dossier).length} dossiers à traiter, pièces déposées dans Storage, ${RECLAMATIONS.length} réclamations.`);
