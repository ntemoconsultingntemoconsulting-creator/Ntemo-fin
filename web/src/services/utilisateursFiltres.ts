/**
 * Comptes utilisateurs de l'application (administration NTÊMO) : filtres et chiffres, sans Firebase
 * pour être testés seuls (utilisateursFiltres.test.ts).
 */

export const SANS_ETABLISSEMENT = '_aucun';

export interface LigneUtilisateur {
  uid: string;
  nom: string;
  prenoms: string;
  telephone: string;
  email: string | null;
  emf_id: string | null;
  niveau_kyc: number;
  statut: string;
  fournisseur: 'TELEPHONE' | 'GOOGLE' | null;
  telephone_confirme: boolean;
  compte_numero: string | null;
  ville: string | null;
  parrainage: string | null;
  /** Jour d'inscription (AAAA-MM-JJ, heure de Brazzaville), ou null. */
  inscrit_le: string | null;
  /** Date de suppression du compte par le client, s'il l'a supprimé. */
  supprime_le: string | null;
}

export interface FiltresUtilisateurs {
  recherche: string;
  statut: string;
  emf: string;
  niveau: string;
}

export const nomAffiche = (u: Pick<LigneUtilisateur, 'prenoms' | 'nom'>) => [u.prenoms, u.nom].filter(Boolean).join(' ') || 'Sans nom';

/** Sans accents ni majuscules, pour une recherche tolérante (« zoe » trouve « Zoé »). */
const simple = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

export function filtrerUtilisateurs(lignes: readonly LigneUtilisateur[], f: FiltresUtilisateurs): LigneUtilisateur[] {
  const q = simple(f.recherche.trim());
  // Un numéro se cherche en chiffres seuls (espaces et « + » permis), au moins trois.
  const chiffres = /^[\d\s+]+$/.test(f.recherche.trim()) ? f.recherche.replace(/\D/g, '') : '';
  return lignes.filter((u) => {
    if (f.statut && u.statut !== f.statut) return false;
    if (f.emf === SANS_ETABLISSEMENT ? u.emf_id : f.emf && u.emf_id !== f.emf) return false;
    if (f.niveau && String(u.niveau_kyc) !== f.niveau) return false;
    if (!q) return true;
    if (simple(`${u.prenoms} ${u.nom} ${u.email ?? ''} ${u.ville ?? ''} ${u.compte_numero ?? ''}`).includes(q)) return true;
    return chiffres.length >= 3 && u.telephone.replace(/\D/g, '').includes(chiffres);
  });
}

/** Les plus récents d'abord ; sans date d'inscription, en fin de liste, par nom. */
export function trierUtilisateurs(lignes: readonly LigneUtilisateur[]): LigneUtilisateur[] {
  return [...lignes].sort(
    (a, b) => (b.inscrit_le ?? '').localeCompare(a.inscrit_le ?? '') || nomAffiche(a).localeCompare(nomAffiche(b), 'fr'),
  );
}

export interface ChiffresUtilisateurs {
  total: number;
  verifies: number;
  enInscription: number;
  supprimes: number;
  sansEtablissement: number;
  parEmf: Record<string, number>;
}

export function chiffresUtilisateurs(lignes: readonly LigneUtilisateur[]): ChiffresUtilisateurs {
  const parEmf: Record<string, number> = {};
  for (const u of lignes) if (u.emf_id) parEmf[u.emf_id] = (parEmf[u.emf_id] ?? 0) + 1;
  return {
    total: lignes.length,
    verifies: lignes.filter((u) => u.niveau_kyc >= 2 && u.statut !== 'CLOTURE').length,
    enInscription: lignes.filter((u) => u.statut === 'EN_INSCRIPTION').length,
    supprimes: lignes.filter((u) => u.statut === 'CLOTURE').length,
    sansEtablissement: lignes.filter((u) => !u.emf_id).length,
    parEmf,
  };
}
