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
// Établissements fictifs, pour les essais locaux seulement. « EMF Essai » est un troisième choix ouvert
// dans l'application ; « EMF Intégration » est encore en intégration : l'application ne doit pas le proposer.
for (const [code, sigle, nom, ville = 'Brazzaville', statut = 'ACTIF'] of [
  ['emf-demo', 'EMF Démo', 'Mutuelle de Démonstration'],
  ['emf-autre', 'EMF Autre', 'Caisse d’Épargne Autre'],
  ['emf-essai', 'EMF Essai', 'Caisse d’Essai de Pointe-Noire', 'Pointe-Noire'],
  ['emf-integration', 'EMF Intégration', 'Mutuelle en Intégration', 'Dolisie', 'EN_ONBOARDING'],
]) {
  const ref = db.doc(`emf/${code}`);
  if (!(await ref.get()).exists) {
    await ref.set({
      code, raison_sociale: nom, sigle, numero_agrement_cobac: `COBAC-${code}`, ville,
      adresse: null, telephone: null, email: null, statut,
      parametres: { seuil_retrait_double_validation: 100000, delai_retrait_anticipe_jours: 7, frais_retrait_anticipe_pct: 0, heure_cloture_journee: '18:00' },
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
  // Grille des dépôts en espèces au guichet [CPT-04] : 100 FCFA jusqu'à 10 000, puis 1 % (200 à 2 000).
  for (const [id, ligne] of Object.entries({
    'especes-1': { mode: 'FIXE', valeur: 100, minimum: null, maximum: null, tranche_min: 1, tranche_max: 10000 },
    'especes-2': { mode: 'POURCENTAGE', valeur: 1, minimum: 200, maximum: 2000, tranche_min: 10001, tranche_max: null },
  })) {
    await db.doc(`emf/${code}/grilles_frais/${id}`).set({ type_operation: 'DEPOT_ESPECES', operateur: 'TOUS', payeur: 'CLIENT', actif: true, ...ligne, ...meta });
  }
  // Mobile money depuis l'application : dépôt gratuit, retrait à 1 % (100 à 2 500 FCFA).
  for (const [id, ligne] of Object.entries({
    'mm-depot': { type_operation: 'DEPOT_MM', mode: 'FIXE', valeur: 0, minimum: null, maximum: null, tranche_min: 1, tranche_max: null },
    'mm-retrait': { type_operation: 'RETRAIT_MM', mode: 'POURCENTAGE', valeur: 1, minimum: 100, maximum: 2500, tranche_min: 1, tranche_max: null },
  })) {
    await db.doc(`emf/${code}/grilles_frais/${id}`).set({ operateur: 'TOUS', payeur: 'CLIENT', actif: true, ...ligne, ...meta });
  }
}

// ---------- Documents légaux publiés (démonstration) : nécessaires à l'inscription depuis l'application ----------
// Seulement les champs admis par firestore.rules (documentLegalValide) : sinon le portail
// ne peut pas archiver ces versions quand on en publie une nouvelle.
for (const [type, titre] of [['CGU', 'Conditions générales d’utilisation'], ['CONFIDENTIALITE', 'Politique de confidentialité']]) {
  await db.doc(`documents_legaux/demo-${type.toLowerCase()}-v1`).set({
    type, version: '1.0', titre, statut: 'PUBLIE', date_effet: jour(-30),
    contenu: `${titre.toUpperCase()} – VERSION DE DÉMONSTRATION\n\nTexte fictif pour l’émulateur. Les vrais projets sont dans docs/juridique.`,
    ...meta,
  });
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

// Parrainage (KYC-09) : code de l'ambassadeur et ancienneté de l'inscription (jours).
const PARRAINAGES = {
  'client-jean': { code: 'GRAC10', jours: 60 },
  'client-sarah': { code: 'GRAC10', jours: 90 },
  'client-mireille': { code: 'GRAC10', jours: 5 },
  'client-paul': { code: 'PATR10', jours: 20 },
};
for (const [code, a] of Object.entries({
  GRAC10: { nom: 'MBEMBA', prenoms: 'Grâce', telephone: '+242 06 444 55 66', zone: 'Brazzaville Nord, paroisse Saint-Pierre', statut: 'ACTIF', prime_par_client: 500 },
  PATR10: { nom: 'OKEMBA', prenoms: 'Patrick', telephone: '+242 05 321 00 12', zone: 'Pointe-Noire, marché Tié-Tié', statut: 'ACTIF', prime_par_client: 500 },
  ALIN10: { nom: 'NZABA', prenoms: 'Aline', telephone: '+242 06 777 10 10', zone: 'Dolisie', statut: 'SUSPENDU', prime_par_client: 300 },
})) {
  await db.doc(`ambassadeurs/${code}`).set({ code, ...a, created_at: ilYa(24 * 120), ...meta });
}

// Connexion dans l'application : numéro + mot de passe « demo1234 » (empreinte scrypt, comme le
// serveur : serveur/src/securiteClient.ts). Le compte Firebase est créé à la première connexion.
const { randomBytes, scryptSync } = await import('node:crypto');
const empreinteMdp = (mdp) => {
  const sel = randomBytes(16).toString('hex');
  return { mdp_sel: sel, mdp_empreinte: scryptSync(mdp, Buffer.from(sel, 'hex'), 32, { N: 16384, r: 8, p: 1 }).toString('hex') };
};

for (const c of CLIENTS) {
  const dossierId = c.dossier ? `dossier-${c.uid}` : null;
  await db.doc(`telephones_clients/${c.tel.replace(/\s/g, '')}`).set({ uid: c.uid, cree_le: ilYa(24 * 90) });
  await db.doc(`securite_clients/${c.uid}`).set({ ...empreinteMdp('demo1234'), mdp_echecs: 0, mdp_bloque_jusqu: null }, { merge: true });
  await db.doc(`utilisateurs/${c.uid}`).set({
    emf_id: c.emf, telephone: c.tel, email: null, nom: c.nom, prenoms: c.prenoms, date_naissance: c.naissance, sexe: null,
    adresse: null, ville: c.ville, quartier: c.quartier, profession: c.profession, langue: 'fr',
    niveau_kyc: c.niveau, statut: c.compte ? 'ACTIF' : 'EN_INSCRIPTION',
    fournisseur_connexion: 'TELEPHONE', telephone_confirme: c.niveau >= 2,
    compte_epargne: c.compte ? { numero: c.compte, ouvert_le: ilYa(24 * 60), ouvert_par: 'seed' } : null,
    dernier_dossier_kyc: null, created_at: ilYa(24 * (PARRAINAGES[c.uid]?.jours ?? 90)),
    parrainage: PARRAINAGES[c.uid] ? { type: 'AMBASSADEUR', code: PARRAINAGES[c.uid].code } : null, ...meta,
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

// ---------- Listes de sanctions et PPE (KYC-06), entièrement fictives ----------
// Grâce NKOUKA : PPE (correspondance) ; Paul MAKAYA : sanctions, même date de naissance (correspondance forte) ;
// Pierre NGOMA : homonyme né à une autre date (écarté) ; Jean-Baptiste KOUMBA : aucun client correspondant.
for (const [id, e] of Object.entries({
  'ppe-grace-nkouka': { liste: 'PPE', nom_complet: 'Grâce NKOUKA', alias: [], date_naissance: null, nationalite: 'Congolaise', fonction: 'Conseillère municipale (démonstration)', source: 'Liste PPE nationale (démonstration)', reference: null },
  'sanctions-paul-makaya-1979-01-20': { liste: 'SANCTIONS', nom_complet: 'MAKAYA Paul', alias: ['Paolo Makaya'], date_naissance: '1979-01-20', nationalite: null, fonction: null, source: 'Liste fictive (démonstration)', reference: 'DEMO-001' },
  'sanctions-pierre-ngoma-1960-03-15': { liste: 'SANCTIONS', nom_complet: 'Pierre NGOMA', alias: [], date_naissance: '1960-03-15', nationalite: null, fonction: null, source: 'Liste fictive (démonstration)', reference: 'DEMO-002' },
  'sanctions-jean-baptiste-koumba': { liste: 'SANCTIONS', nom_complet: 'Jean-Baptiste KOUMBA', alias: [], date_naissance: null, nationalite: null, fonction: null, source: 'Liste fictive (démonstration)', reference: 'DEMO-003' },
})) {
  await db.doc(`listes_surveillance/${id}`).set({ ...e, actif: true, created_at: FieldValue.serverTimestamp(), ...meta });
}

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

// ---------- Tontines et collectes de démonstration (étape 6) ----------
// Même tirage au sort que l'application (web/src/services/moteurTontine.ts) : vérifiable.
function empreinte(texte) {
  let h = 0x811c9dc5;
  for (const c of new TextEncoder().encode(texte)) { h ^= c; h = Math.imul(h, 0x01000193) >>> 0; }
  return h;
}
function tirageAuSort(uids, graine) {
  const liste = [...uids].sort();
  let a = empreinte(`${graine}|${liste.join(',')}`) >>> 0;
  const alea = () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  for (let i = liste.length - 1; i > 0; i--) { const j = Math.floor(alea() * (i + 1)); [liste[i], liste[j]] = [liste[j], liste[i]]; }
  return liste;
}
const parUid = Object.fromEntries(CLIENTS.map((c) => [c.uid, c]));
const membre = (uid, rang) => ({ uid, nom: `${parUid[uid].prenoms} ${parUid[uid].nom}`, telephone: parUid[uid].tel, rang, statut: 'ACTIF' });

async function creerTontine(id, t, paiements) {
  await db.doc(`tontines/${id}`).set({ ...t, membres_uids: t.membres.map((m) => m.uid), created_at: ilYa(24 * 40) });
  for (const [i, p] of paiements.entries()) {
    await db.doc(`tontines/${id}/paiements/p${String(i).padStart(3, '0')}`).set({ ...p, operation_id: `demo-${id}-${i}` });
  }
}

// 1. Tontine Famille : tirage au sort, membre déjà servi en défaut, un retard payé, tour en cours.
{
  const graine = 'tontine-famille-2026';
  const ordre = tirageAuSort(['client-jean', 'client-sarah', 'client-paul', 'client-pierre', 'client-grace'], graine);
  const membres = ordre.map((uid, i) => membre(uid, i + 1));
  const debut = jour(-22);
  const dateTour = (n) => jour(-22 + (n - 1) * 7);
  const P = [];
  for (const m of membres) if (m.uid !== 'client-grace') P.push({ type: 'GARANTIE_DEPOT', tour: null, membre_uid: m.uid, montant: 10000, date: jour(-23) });
  for (const m of membres) P.push({ type: 'COTISATION', tour: 1, membre_uid: m.uid, montant: 10000, date: dateTour(1) });
  P.push({ type: 'VERSEMENT_TOUR', tour: 1, membre_uid: membres[0].uid, montant: 49500, date: jour(-21) });
  for (const [i, m] of membres.entries()) P.push({ type: 'COTISATION', tour: 2, membre_uid: m.uid, montant: 10000, date: i === 3 ? jour(-11) : dateTour(2) });
  P.push({ type: 'VERSEMENT_TOUR', tour: 2, membre_uid: membres[1].uid, montant: 49500, date: jour(-10) });
  // Tour 3 : le premier servi ne paie plus.
  for (const m of membres.slice(1)) P.push({ type: 'COTISATION', tour: 3, membre_uid: m.uid, montant: 10000, date: dateTour(3) });
  // Tour 4 (hier, délai de grâce en cours) : deux paiements.
  for (const m of membres.slice(1, 3)) P.push({ type: 'COTISATION', tour: 4, membre_uid: m.uid, montant: 10000, date: jour(-1) });
  await creerTontine('tontine-famille', {
    emf_id: 'emf-demo', nom: 'Tontine Famille', description: 'Entre proches, tout est plus simple !', createur_uid: 'client-jean', createur_nom: 'Jean MOUKALA',
    montant_cotisation: 10000, frequence: 'HEBDOMADAIRE', date_debut: debut, mode_ordre: 'TIRAGE', graine_tirage: graine,
    montant_garantie: 10000, taux_commission: 1, penalite_retard: 500, delai_grace_jours: 2, statut: 'EN_COURS', membres,
  }, P);
}

// 2. Tontine des commerçants : mensuelle, ordre fixe, en bonne santé.
{
  const membres = [membre('client-sarah', 1), membre('client-pierre', 2), membre('client-paul', 3), membre('client-jean', 4)];
  const P = membres.map((m) => ({ type: 'GARANTIE_DEPOT', tour: null, membre_uid: m.uid, montant: 25000, date: jour(-46) }));
  for (const [n, decalage] of [[1, -45], [2, -15]]) {
    for (const m of membres) P.push({ type: 'COTISATION', tour: n, membre_uid: m.uid, montant: 25000, date: jour(decalage) });
    P.push({ type: 'VERSEMENT_TOUR', tour: n, membre_uid: membres[n - 1].uid, montant: 99000, date: jour(decalage + 1) });
  }
  await creerTontine('tontine-commercants', {
    emf_id: 'emf-demo', nom: 'Tontine des commerçants de Poto-Poto', description: null, createur_uid: 'client-sarah', createur_nom: 'Sarah LOEMBA',
    montant_cotisation: 25000, frequence: 'MENSUELLE', date_debut: jour(-45), mode_ordre: 'FIXE', graine_tirage: null,
    montant_garantie: 25000, taux_commission: 1, penalite_retard: 1000, delai_grace_jours: 3, statut: 'EN_COURS', membres,
  }, P);
}

// 3. Tontine en recrutement.
await creerTontine('tontine-jeunes', {
  emf_id: 'emf-demo', nom: 'Tontine Jeunes actifs', description: 'Épargne pour projets', createur_uid: 'client-pierre', createur_nom: 'Pierre NGOMA',
  montant_cotisation: 5000, frequence: 'QUINZAINE', date_debut: jour(10), mode_ordre: 'TIRAGE', graine_tirage: null,
  montant_garantie: 5000, taux_commission: 1, penalite_retard: 250, delai_grace_jours: 2, statut: 'RECRUTEMENT', membres: [membre('client-pierre', 1)],
}, []);

// 4. Tontine d'un autre EMF (cloisonnement).
await creerTontine('tontine-autre', {
  emf_id: 'emf-autre', nom: 'Tontine Autre EMF', description: null, createur_uid: 'client-autre', createur_nom: 'Albert AUTRE-EMF',
  montant_cotisation: 5000, frequence: 'HEBDOMADAIRE', date_debut: jour(-7), mode_ordre: 'FIXE', graine_tirage: null,
  montant_garantie: 0, taux_commission: 1, penalite_retard: 0, delai_grace_jours: 2, statut: 'EN_COURS', membres: [membre('client-autre', 1)],
}, []);

// Collectes.
async function creerCollecte(id, c, contributions, retraits) {
  await db.doc(`collectes/${id}`).set({ ...c, created_at: ilYa(24 * 20) });
  for (const [i, x] of contributions.entries()) await db.doc(`collectes/${id}/contributions/c${i}`).set(x);
  for (const [i, x] of retraits.entries()) await db.doc(`collectes/${id}/retraits/r${i}`).set(x);
}
await creerCollecte('collecte-mariage', {
  emf_id: 'emf-demo', titre: 'Mariage de Jean et Sarah', description: 'Ensemble pour célébrer !', categorie: 'MARIAGE',
  createur_uid: 'client-paul', createur_nom: 'Paul MAKAYA', montant_objectif: 500000, date_cloture: jour(25), taux_commission: 1, statut: 'OUVERTE',
  tresorier: { uid: 'client-paul', nom: 'Paul MAKAYA' }, validateur: { uid: 'client-pierre', nom: 'Pierre NGOMA' },
  membres_uids: ['client-paul', 'client-pierre', 'client-jean', 'client-sarah'],
}, [
  { contributeur_uid: 'client-paul', nom: 'Paul MAKAYA', montant: 100000, date: jour(-18), anonyme: false },
  { contributeur_uid: 'client-pierre', nom: 'Pierre NGOMA', montant: 50000, date: jour(-15), anonyme: false },
  { contributeur_uid: null, nom: 'Anonyme', montant: 75000, date: jour(-10), anonyme: true },
  { contributeur_uid: null, nom: 'Tante Albertine (invitée)', montant: 25000, date: jour(-4), anonyme: false },
], [
  { montant: 80000, commission: 800, motif: 'Acompte pour la salle', beneficiaire: 'Salle des fêtes La Concorde', statut: 'EXECUTE', date: jour(-8),
    validations: [{ uid: 'client-paul', nom: 'Paul MAKAYA', role: 'TRESORIER', date: jour(-9) }, { uid: 'client-pierre', nom: 'Pierre NGOMA', role: 'VALIDATEUR', date: jour(-8) }] },
  { montant: 60000, commission: 600, motif: 'Traiteur', beneficiaire: 'Traiteur Mama Ngouabi', statut: 'VALIDE_TRESORIER', date: jour(-1),
    validations: [{ uid: 'client-paul', nom: 'Paul MAKAYA', role: 'TRESORIER', date: jour(-1) }] },
]);
await creerCollecte('collecte-deuil', {
  emf_id: 'emf-demo', titre: 'Soutien à la famille NGOMA', description: 'Deuil', categorie: 'DEUIL',
  createur_uid: 'client-sarah', createur_nom: 'Sarah LOEMBA', montant_objectif: null, date_cloture: jour(5), taux_commission: 1, statut: 'OUVERTE',
  tresorier: { uid: 'client-sarah', nom: 'Sarah LOEMBA' }, validateur: { uid: 'client-jean', nom: 'Jean MOUKALA' },
  membres_uids: ['client-sarah', 'client-jean'],
}, [{ contributeur_uid: 'client-jean', nom: 'Jean MOUKALA', montant: 20000, date: jour(-2), anonyme: false }], []);

// ---------- Comptes marchands et validations de démonstration (étape 7) ----------
await db.doc('emf/emf-demo/comptes_marchands/MTN').set({
  operateur: 'MTN', numero_marchand: '0650001122', nom_titulaire: 'Mutuelle de Démonstration', ref_secret_coffre: 'projects/ntemo/secrets/emf-demo-mtn',
  seuil_liquidite_bas: 1000000, seuil_liquidite_haut: 10000000, statut: 'ACTIF', ...meta,
});
// ---------- Facturation (étape 11) : conventions signées, identité de NTÊMO, TVA, règles de commission ----------
// Les conditions de la convention d'EMF Démo sont reprises telles quelles dans serveur/outils/seed-registre.ts.
await db.doc('emf/emf-demo/conventions/conv-emfd-2026').set({
  reference: 'CONV-EMFD-2026-01', date_debut: '2026-01-01', date_fin: null, part_ntemo_commission_pct: 40,
  licence_mode: 'MIXTE', licence_forfait_mensuel: 25000, licence_prix_par_client: 500, statut: 'SIGNEE',
  document_reference: 'Convention signée le 15/12/2025', notes: null, ...meta,
});
await db.doc('emf/emf-autre/conventions/conv-emfa-2026').set({
  reference: 'CONV-EMFA-2026-01', date_debut: '2026-03-01', date_fin: null, part_ntemo_commission_pct: 35,
  licence_mode: 'VOLUME', licence_forfait_mensuel: 0, licence_prix_par_client: 300, statut: 'SIGNEE',
  document_reference: null, notes: null, ...meta,
});
await db.doc('parametres_plateforme/societe').set({
  raison_sociale: 'NTÊMO Fin SAS (démonstration)', forme_juridique: 'SAS', adresse: '12, avenue de la Démonstration, Plateau',
  ville: 'Brazzaville', rccm: 'CG-BZV-01-2026-B12-DEMO', niu: 'M-DEMO-000000001', telephone: '+242 06 000 00 00',
  email: 'facturation@ntemo.example', coordonnees_bancaires: 'Banque de démonstration · RIB 30001 00001 00000000000 00',
  delai_paiement_jours: 30, ...meta,
});
await db.doc('parametres_plateforme/fiscalite').set({ taux_tva: 0.189, ...meta });
for (const [id, type] of [['regle-tontine', 'TOUR_TONTINE'], ['regle-collecte', 'RETRAIT_COLLECTE']]) {
  await db.doc(`regles_commission/${id}`).set({ emf_id: null, type, taux: 1, minimum: null, maximum: null, date_effet: '2026-01-01', date_fin: null, actif: true, ...meta });
}

const dansH = (h) => Timestamp.fromMillis(Date.now() + h * 3_600_000);
const VALIDATIONS = {
  'val-retrait-paul': {
    emf_id: 'emf-demo', type: 'RETRAIT_SEUIL', statut: 'EN_ATTENTE', montant: 750000,
    objet: { client_nom: 'Paul MAKAYA', client_uid: 'client-paul', operateur: 'MTN', numero_mobile_money: '+242 06 555 00 11' },
    demandeur: { type: 'CLIENT', uid: 'client-paul', nom: 'Paul MAKAYA' }, signatures_requises: 2, approbateurs: [], signatures: {},
    created_at: ilYa(3), expire_le: dansH(45),
  },
  'val-collecte-mariage': {
    emf_id: 'emf-demo', type: 'RETRAIT_COLLECTE', statut: 'EN_ATTENTE', montant: 150000,
    objet: { collecte_titre: 'Mariage de Jean et Sarah', collecte_id: 'collecte-mariage', beneficiaire: 'Orchestre Les Bantous', validations_groupe: ['Paul MAKAYA (trésorier)', 'Pierre NGOMA (validateur)'], motif: 'Animation musicale' },
    demandeur: { type: 'SYSTEME', uid: 'plateforme', nom: 'Plateforme NTÊMO Fin' }, signatures_requises: 1, approbateurs: [], signatures: {},
    created_at: ilYa(20), expire_le: dansH(28),
  },
  'val-expiree': {
    emf_id: 'emf-demo', type: 'RETRAIT_SEUIL', statut: 'EN_ATTENTE', montant: 300000,
    objet: { client_nom: 'Sarah LOEMBA', client_uid: 'client-sarah', operateur: 'AIRTEL', numero_mobile_money: '+242 05 444 12 12' },
    demandeur: { type: 'CLIENT', uid: 'client-sarah', nom: 'Sarah LOEMBA' }, signatures_requises: 2, approbateurs: [], signatures: {},
    created_at: ilYa(50), expire_le: ilYa(2),
  },
  'val-approuvee': {
    emf_id: 'emf-demo', type: 'REAPPRO_MARCHAND', statut: 'APPROUVEE', montant: 1500000, objet: { compte: 'MTN', motif: 'Solde sous le seuil bas' },
    demandeur: { type: 'PERSONNEL', uid: 'gestionnaire-demo', nom: 'Grâce GESTION' }, signatures_requises: 1,
    approbateurs: ['valideur-demo'], signatures: { 'valideur-demo': { nom: 'Victor VALIDEUR', le: ilYa(70) } },
    created_at: ilYa(72), expire_le: ilYa(24),
  },
  'val-autre-emf': {
    emf_id: 'emf-autre', type: 'RETRAIT_SEUIL', statut: 'EN_ATTENTE', montant: 900000,
    objet: { client_nom: 'Albert AUTRE-EMF', client_uid: 'client-autre', operateur: 'MTN', numero_mobile_money: '+242 06 000 99 88' },
    demandeur: { type: 'CLIENT', uid: 'client-autre', nom: 'Albert AUTRE-EMF' }, signatures_requises: 2, approbateurs: [], signatures: {},
    created_at: ilYa(1), expire_le: dansH(47),
  },
};
for (const [id, v] of Object.entries(VALIDATIONS)) await db.doc(`validations/${id}`).set({ ...v, ...meta });

// ---------- Alertes anti-blanchiment (étape 10), produites par le VRAI moteur de détection ----------
const { detecter, PARAMETRES_LBC_PAR_DEFAUT } = await import('../web/src/services/detectionLbc.ts');
const iso = (heuresAvant) => new Date(Date.now() - heuresAvant * 3_600_000).toISOString();
let numOp = 0;
const opLbc = (client, heures, type, montant, contrepartie = null) => ({ id: `op-lbc-${++numOp}`, client_uid: client, date: iso(heures), type, montant, contrepartie });
const OPERATIONS_LBC = [
  // Pierre : 3 dépôts juste sous 1 000 000 en 30 h, depuis 3 numéros (fractionnement).
  opLbc('client-pierre', 40, 'DEPOT', 900000, '+242 06 111 11 11'),
  opLbc('client-pierre', 25, 'DEPOT', 950000, '+242 05 222 22 22'),
  opLbc('client-pierre', 10, 'DEPOT', 920000, '+242 06 333 33 33'),
  // Sarah : 800 000 déposés puis retirés à 95 % en 20 h (aller-retour).
  opLbc('client-sarah', 30, 'DEPOT', 800000, '+242 05 444 12 12'),
  opLbc('client-sarah', 20, 'RETRAIT', 400000, '+242 05 444 12 12'),
  opLbc('client-sarah', 10, 'RETRAIT', 360000, '+242 06 987 65 43'),
  // Paul : un dépôt de 2 500 000 (montant élevé ; il est entrepreneur).
  opLbc('client-paul', 6, 'DEPOT', 2500000, '+242 06 555 00 11'),
  // Jean : 5 petits dépôts depuis 5 numéros en 5 jours (tiers multiples).
  ...['01', '02', '03', '04', '05'].map((x, i) => opLbc('client-jean', 120 - i * 24, 'DEPOT', 40000, `+242 06 700 00 ${x}`)),
  // Grâce : opérations ordinaires, aucune alerte attendue.
  opLbc('client-grace', 50, 'DEPOT', 50000, '+242 05 222 33 44'),
  opLbc('client-grace', 30, 'RETRAIT', 20000, '+242 05 222 33 44'),
];
const detectees = detecter(OPERATIONS_LBC, PARAMETRES_LBC_PAR_DEFAUT, new Date());
const parIdOp = Object.fromEntries(OPERATIONS_LBC.map((o) => [o.id, o]));
for (const [i, a] of detectees.entries()) {
  const id = `alerte-${a.regle.toLowerCase()}-${a.client_uid.replace('client-', '')}`;
  const enAnalyse = a.regle === 'TIERS_MULTIPLES';
  await db.doc(`alertes_lbc/${id}`).set({
    emf_id: 'emf-demo', regle: a.regle, client_uid: a.client_uid,
    client_nom: `${parUid[a.client_uid].prenoms} ${parUid[a.client_uid].nom}`,
    gravite: a.gravite, description: a.description, montant_total: a.montant_total, cle: a.cle,
    operations: a.operation_ids.map((oid) => { const o = parIdOp[oid]; return { id: o.id, date: o.date, type: o.type, montant: o.montant, contrepartie: o.contrepartie }; }),
    statut: enAnalyse ? 'EN_ANALYSE' : 'NOUVELLE', created_at: ilYa(5 - i * 0.5),
    ...(enAnalyse ? { analyste_uid: 'conformite-demo', analyste_nom: 'Carine CONFORMITE', evenement_id: 'e0' } : {}),
  });
  if (enAnalyse) {
    await db.doc(`alertes_lbc/${id}/historique/e0`).set({ type: 'PRISE_EN_CHARGE', contenu: 'Prise en charge de l’analyse.', auteur_uid: 'conformite-demo', auteur_nom: 'Carine CONFORMITE', le: ilYa(2) });
  }
}
// Une alerte déjà classée (historique) et une alerte d'un autre EMF (cloisonnement).
await db.doc('alertes_lbc/alerte-classee-ancienne').set({
  emf_id: 'emf-demo', regle: 'MONTANT_ELEVE', client_uid: 'client-sarah', client_nom: 'Sarah LOEMBA', gravite: 'MOYENNE',
  description: 'Dépôt de 2 100 000 FCFA (seuil 2 000 000 FCFA).', montant_total: 2100000, cle: 'MONTANT_ELEVE|ancien',
  operations: [{ id: 'op-ancien', date: iso(24 * 40), type: 'DEPOT', montant: 2100000, contrepartie: null }],
  statut: 'CLASSEE', analyste_uid: 'conformite-demo', analyste_nom: 'Carine CONFORMITE',
  motif_classement: 'Vente d’un terrain, acte notarié présenté en agence.', created_at: ilYa(24 * 40), cloturee_le: ilYa(24 * 39),
});
await db.doc('alertes_lbc/alerte-autre-emf').set({
  emf_id: 'emf-autre', regle: 'MONTANT_ELEVE', client_uid: 'client-autre', client_nom: 'Albert AUTRE-EMF', gravite: 'MOYENNE',
  description: 'Dépôt de 3 000 000 FCFA.', montant_total: 3000000, cle: 'x', operations: [], statut: 'NOUVELLE', created_at: ilYa(1),
});
console.log(`✔ Moteur anti-blanchiment : ${detectees.length} alertes détectées (${detectees.map((a) => `${a.regle} ${a.client_uid}`).join(', ')}).`);

// ---------- Historique du journal d'audit (12 semaines), pour l'espace d'audit et les rapports ----------
// Les vraies entrées sont écrites par l'application ; celles-ci retracent un historique plausible.
const uidDe = async (email) => (await db.collection('personnel').where('email', '==', email).limit(1).get()).docs[0]?.id ?? email;
const [uSuper, uAdmin, uGest, uValid, uConf, uCom] = await Promise.all(
  ['superadmin', 'admin', 'gestionnaire', 'valideur', 'conformite', 'commercial'].map((x) => uidDe(`${x}@demo.local`)),
);
const HISTORIQUE = [
  [80 * 24, uSuper, 'EMF_CREE', 'EMF', 'emf-demo', null, null, { sigle: 'EMF Démo', statut: 'EN_ONBOARDING' }],
  [79 * 24, uAdmin, 'EMF_PLAFONDS_MODIFIES', 'PLAFONDS_KYC', 'emf-demo', null, null, { niveau_1: { solde_max: 200000 } }],
  [75 * 24, uAdmin, 'OFFRE_CREEE', 'OFFRE', 'offre-epargne', null, null, { nom: 'Épargne NTÊMO' }],
  [70 * 24, uSuper, 'EMF_MODIFIE', 'EMF', 'emf-demo', null, { statut: 'EN_ONBOARDING' }, { statut: 'ACTIF' }],
  [62 * 24, uAdmin, 'DOCUMENT_PUBLIE', 'DOCUMENT_LEGAL', 'cgu-v1', null, null, { titre: 'Conditions générales', version: 1 }],
  [55 * 24, uGest, 'KYC_VALIDE', 'CLIENT_KYC', 'dossier-ancien-1', 'emf-demo', { niveau_kyc: 1 }, { niveau_kyc: 2 }],
  [48 * 24, uCom, 'AMBASSADEUR_AJOUTE', 'AMBASSADEUR', 'GRAC10', null, null, { prenoms: 'Grâce', zone: 'Brazzaville Nord' }],
  [41 * 24, uGest, 'KYC_REFUSE', 'CLIENT_KYC', 'dossier-ancien-2', 'emf-demo', { niveau_kyc: 1 }, { motif: 'Pièce illisible' }],
  [34 * 24, uConf, 'REGLES_LBC_MODIFIEES', 'REGLES_LBC', 'emf-demo', 'emf-demo', { MONTANT_ELEVE: 2000000 }, { MONTANT_ELEVE: 2500000 }],
  [27 * 24, uGest, 'VALIDATION_DEMANDEE', 'VALIDATION', 'valid-ancienne', 'emf-demo', null, { montant: 750000 }],
  [27 * 24 - 2, uValid, 'VALIDATION_APPROUVEE', 'VALIDATION', 'valid-ancienne', 'emf-demo', { statut: 'EN_ATTENTE' }, { statut: 'APPROUVEE' }],
  [20 * 24, uAdmin, 'COMMISSION_REGLE_MODIFIEE', 'REGLE_COMMISSION', 'retrait-mtn', null, { taux: 1.5 }, { taux: 1.2 }],
  [13 * 24, uGest, 'KYC_VALIDE', 'CLIENT_KYC', 'dossier-ancien-3', 'emf-demo', { niveau_kyc: 1 }, { niveau_kyc: 2 }],
  [6 * 24, uAdmin, 'FAQ_AJOUTEE', 'FAQ', 'faq-retrait', null, null, { question: 'Comment retirer mon épargne ?' }],
  [2 * 24, uGest, 'KYC_A_COMPLETER', 'CLIENT_KYC', 'dossier-ancien-4', 'emf-demo', null, { demande: 'Verso de la pièce' }],
];
for (const [i, [h, acteur, action, objetType, objetId, emfId, avant, apres]] of HISTORIQUE.entries()) {
  await db.doc(`journal_audit/seed-historique-${String(i).padStart(2, '0')}`).set({
    horodatage: ilYa(h), acteur_type: 'PERSONNEL', acteur_id: acteur, action, objet_type: objetType, objet_id: objetId,
    valeur_avant: avant, valeur_apres: apres, ...(emfId ? { emf_id: emfId } : {}),
  });
}

console.log(`✔ ${CLIENTS.length} clients, ${CLIENTS.filter((c) => c.dossier).length} dossiers à traiter, pièces déposées dans Storage, ${RECLAMATIONS.length} réclamations, 4 tontines, 2 collectes, ${Object.keys(VALIDATIONS).length} validations, ${HISTORIQUE.length} entrées d’historique du journal.`);
