import {
  collection,
  doc,
  getDoc,
  getDocs,
  orderBy,
  query,
  serverTimestamp,
  type Timestamp,
} from 'firebase/firestore';
import { FirebaseError } from 'firebase/app';
import { auth, db } from '../firebase/config';
import { ecrireAvecAudit } from './audit';

// ---------- Types (docs/analyse-modele-donnees.md, domaine A) ----------

export const STATUTS_EMF = ['EN_ONBOARDING', 'ACTIF', 'SUSPENDU', 'RESILIE'] as const;
export type StatutEmf = (typeof STATUTS_EMF)[number];

export const LIBELLES_STATUT_EMF: Record<StatutEmf, string> = {
  EN_ONBOARDING: 'En intégration',
  ACTIF: 'Actif',
  SUSPENDU: 'Suspendu',
  RESILIE: 'Résilié',
};

/** Réglages propres à chaque EMF [RG-04, RG-08, EMF-11]. */
export interface ParametresEmf {
  seuil_retrait_double_validation: number;
  delai_retrait_anticipe_jours: number;
  frais_retrait_anticipe_pct: number;
  heure_cloture_journee: string;
}

/** Champs saisis dans la fiche EMF. */
export interface FicheEmf {
  code: string;
  raison_sociale: string;
  sigle: string;
  numero_agrement_cobac: string;
  ville: string;
  adresse: string | null;
  telephone: string | null;
  email: string | null;
  statut: StatutEmf;
}

export interface Emf extends FicheEmf {
  parametres: ParametresEmf;
  created_at: Timestamp | null;
  created_by: string;
  updated_at: Timestamp | null;
  updated_by: string;
}

export const NIVEAUX_KYC = [1, 2, 3] as const;
export type NiveauKyc = (typeof NIVEAUX_KYC)[number];

export const DESCRIPTION_NIVEAUX: Record<NiveauKyc, string> = {
  1: 'Numéro de téléphone vérifié',
  2: 'Pièce d’identité validée',
  3: 'Vérification renforcée',
};

/** Plafonds d'un niveau de KYC [KYC-04, RG-03]. Montants entiers en FCFA. */
export interface PlafondsKyc {
  niveau: NiveauKyc;
  solde_max: number;
  depot_max_operation: number;
  retrait_max_operation: number;
  cumul_max_jour: number;
  cumul_max_mois: number;
  nb_operations_max_jour: number;
}

export const PARAMETRES_PAR_DEFAUT: ParametresEmf = {
  seuil_retrait_double_validation: 500_000,
  delai_retrait_anticipe_jours: 7,
  frais_retrait_anticipe_pct: 0,
  heure_cloture_journee: '18:00',
};

// ---------- Validation (mêmes contrôles que firestore.rules, avec des messages clairs) ----------

export const MOTIF_CODE_EMF = /^[a-z0-9][a-z0-9-]{1,30}$/;

/** Propose un code à partir du sigle : « MUCODEC Bacongo » → « mucodec-bacongo ». */
export function proposerCode(sigle: string): string {
  return sigle
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 31);
}

export function validerFiche(f: FicheEmf): Partial<Record<keyof FicheEmf, string>> {
  const e: Partial<Record<keyof FicheEmf, string>> = {};
  if (!MOTIF_CODE_EMF.test(f.code)) {
    e.code = '2 à 31 caractères : lettres minuscules, chiffres et tirets (ex. mucodec-bacongo).';
  }
  if (f.raison_sociale.trim().length < 2) e.raison_sociale = 'Obligatoire.';
  if (!f.sigle.trim()) e.sigle = 'Obligatoire.';
  if (!f.numero_agrement_cobac.trim()) e.numero_agrement_cobac = 'Obligatoire : un EMF partenaire doit être agréé par la COBAC.';
  if (!f.ville.trim()) e.ville = 'Obligatoire.';
  if (f.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(f.email)) e.email = 'Adresse e-mail invalide.';
  return e;
}

export function validerParametres(p: ParametresEmf): Partial<Record<keyof ParametresEmf, string>> {
  const e: Partial<Record<keyof ParametresEmf, string>> = {};
  if (!Number.isInteger(p.seuil_retrait_double_validation) || p.seuil_retrait_double_validation < 0) {
    e.seuil_retrait_double_validation = 'Montant entier positif en FCFA.';
  }
  if (!Number.isInteger(p.delai_retrait_anticipe_jours) || p.delai_retrait_anticipe_jours < 0 || p.delai_retrait_anticipe_jours > 365) {
    e.delai_retrait_anticipe_jours = 'Nombre de jours entre 0 et 365.';
  }
  if (!(p.frais_retrait_anticipe_pct >= 0 && p.frais_retrait_anticipe_pct <= 100)) {
    e.frais_retrait_anticipe_pct = 'Pourcentage entre 0 et 100.';
  }
  if (!/^([01][0-9]|2[0-3]):[0-5][0-9]$/.test(p.heure_cloture_journee)) {
    e.heure_cloture_journee = 'Heure au format HH:MM.';
  }
  return e;
}

export const CHAMPS_PLAFONDS = [
  'solde_max',
  'depot_max_operation',
  'retrait_max_operation',
  'cumul_max_jour',
  'cumul_max_mois',
  'nb_operations_max_jour',
] as const;
export type ChampPlafond = (typeof CHAMPS_PLAFONDS)[number];

/** Erreurs bloquantes, indexées par « niveau.champ ». */
export function validerPlafonds(plafonds: PlafondsKyc[]): Record<string, string> {
  const e: Record<string, string> = {};
  for (const p of plafonds) {
    for (const c of CHAMPS_PLAFONDS) {
      if (!Number.isInteger(p[c]) || p[c] < 0) e[`${p.niveau}.${c}`] = 'Entier positif.';
    }
    if (p.cumul_max_jour > p.cumul_max_mois) {
      e[`${p.niveau}.cumul_max_jour`] = 'Ne peut pas dépasser le cumul du mois.';
    }
  }
  return e;
}

/** Avertissements non bloquants : un niveau supérieur devrait permettre au moins autant. */
export function avertissementsPlafonds(plafonds: PlafondsKyc[]): string[] {
  const tries = [...plafonds].sort((a, b) => a.niveau - b.niveau);
  const messages: string[] = [];
  for (let i = 1; i < tries.length; i++) {
    for (const c of CHAMPS_PLAFONDS) {
      if (tries[i][c] < tries[i - 1][c]) {
        messages.push(`Le niveau ${tries[i].niveau} est plus restrictif que le niveau ${tries[i - 1].niveau} (${c}).`);
      }
    }
  }
  return messages;
}

// ---------- Lecture ----------

function base() {
  if (!db) throw new Error('Firebase non configuré');
  return db;
}

export async function listerEmf(): Promise<Emf[]> {
  const snap = await getDocs(query(collection(base(), 'emf'), orderBy('raison_sociale')));
  return snap.docs.map((d) => d.data() as Emf);
}

export async function lireEmf(code: string): Promise<Emf | null> {
  const snap = await getDoc(doc(base(), 'emf', code));
  return snap.exists() ? (snap.data() as Emf) : null;
}

export async function lirePlafonds(code: string): Promise<Partial<Record<NiveauKyc, PlafondsKyc>>> {
  const snap = await getDocs(collection(base(), 'emf', code, 'plafonds_kyc'));
  const resultat: Partial<Record<NiveauKyc, PlafondsKyc>> = {};
  for (const d of snap.docs) {
    const p = d.data() as PlafondsKyc;
    resultat[p.niveau] = p;
  }
  return resultat;
}

// ---------- Écriture (toujours avec journal d'audit) ----------

function nettoyerFiche(f: FicheEmf): FicheEmf {
  const vide = (v: string | null) => (v && v.trim() ? v.trim() : null);
  return {
    code: f.code,
    raison_sociale: f.raison_sociale.trim(),
    sigle: f.sigle.trim(),
    numero_agrement_cobac: f.numero_agrement_cobac.trim(),
    ville: f.ville.trim(),
    adresse: vide(f.adresse),
    telephone: vide(f.telephone),
    email: vide(f.email)?.toLowerCase() ?? null,
    statut: f.statut,
  };
}

export class CodeEmfDejaPris extends Error {}

export async function creerEmf(fiche: FicheEmf, parametres: ParametresEmf): Promise<void> {
  const ref = doc(base(), 'emf', fiche.code);
  if ((await getDoc(ref)).exists()) throw new CodeEmfDejaPris(fiche.code);
  const donnees = {
    ...nettoyerFiche(fiche),
    parametres,
    created_at: serverTimestamp(),
    created_by: auth?.currentUser?.uid,
  };
  await ecrireAvecAudit({
    action: 'EMF_CREE',
    objetType: 'EMF',
    objetId: fiche.code,
    apres: pourJournal({ ...fiche, parametres }),
    ecritures: [{ ref, donnees }],
  });
}

/** Ce qui est recopié dans le journal : les données métier, sans les champs techniques. */
function pourJournal(e: FicheEmf & { parametres: ParametresEmf }) {
  return { ...nettoyerFiche(e), parametres: e.parametres };
}

async function enregistrerEmf(action: string, actuel: Emf, suivant: Emf) {
  await ecrireAvecAudit({
    action,
    objetType: 'EMF',
    objetId: actuel.code,
    avant: pourJournal(actuel),
    apres: pourJournal(suivant),
    ecritures: [
      {
        ref: doc(base(), 'emf', actuel.code),
        donnees: {
          ...nettoyerFiche(suivant),
          parametres: suivant.parametres,
          created_at: actuel.created_at,
          created_by: actuel.created_by,
        },
      },
    ],
  });
}

export function modifierFiche(actuel: Emf, fiche: FicheEmf): Promise<void> {
  // Le code est l'identifiant (repris dans les droits du personnel EMF) : il ne change jamais.
  return enregistrerEmf('EMF_MODIFIE', actuel, { ...actuel, ...fiche, code: actuel.code });
}

export function modifierParametres(actuel: Emf, parametres: ParametresEmf): Promise<void> {
  return enregistrerEmf('EMF_PARAMETRES_MODIFIES', actuel, { ...actuel, parametres });
}

export async function enregistrerPlafonds(
  code: string,
  avant: Partial<Record<NiveauKyc, PlafondsKyc>>,
  plafonds: PlafondsKyc[],
): Promise<void> {
  await ecrireAvecAudit({
    action: 'EMF_PLAFONDS_MODIFIES',
    objetType: 'EMF_PLAFONDS_KYC',
    objetId: code,
    avant: NIVEAUX_KYC.map((n) => avant[n] ?? null),
    apres: plafonds,
    ecritures: plafonds.map((p) => ({
      ref: doc(base(), 'emf', code, 'plafonds_kyc', String(p.niveau)),
      donnees: { ...p },
    })),
  });
}

/** Message lisible pour une erreur d'écriture. */
export function messageErreurEcriture(e: unknown): string {
  if (e instanceof CodeEmfDejaPris) return `Le code « ${e.message} » est déjà utilisé par un autre EMF.`;
  if (e instanceof FirebaseError && e.code === 'permission-denied') {
    return 'Enregistrement refusé : vos droits ne le permettent pas, ou une donnée est invalide.';
  }
  if (e instanceof FirebaseError && e.code.startsWith('storage/')) {
    return e.code === 'storage/unauthorized'
      ? 'Pièce jointe refusée : vos droits ne le permettent pas, ou le fichier n’est pas accepté (photo ou PDF de 10 Mo au plus).'
      : 'L’envoi de la pièce jointe a échoué. Réessayez.';
  }
  if (e instanceof FirebaseError && e.code === 'unavailable') {
    return 'Connexion au serveur impossible. Vérifiez votre connexion Internet.';
  }
  return e instanceof Error ? e.message : 'Une erreur est survenue.';
}
