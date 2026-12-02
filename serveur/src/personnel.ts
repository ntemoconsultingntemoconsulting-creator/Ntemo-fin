/**
 * Règles métier pures pour la gestion du personnel et des rôles [ADM-02, RG-10].
 * Aucune dépendance Firebase ici : testable isolément, partagé avec les Cloud Functions.
 */

export const ROLES_NTEMO = ['SUPER_ADMIN', 'ADMIN_NTEMO', 'SUPPORT_NTEMO', 'COMMERCIAL_NTEMO'] as const;
export const ROLES_EMF = ['GESTIONNAIRE_EMF', 'VALIDEUR_EMF', 'CONFORMITE_EMF'] as const;
export const ROLES_EXTERNE = ['AUDITEUR'] as const;
export const ROLES_VALIDES = [...ROLES_NTEMO, ...ROLES_EMF, ...ROLES_EXTERNE] as const;

export type RolePersonnel = (typeof ROLES_VALIDES)[number];
export type OrganisationPersonnel = 'NTEMO' | 'EMF' | 'EXTERNE';

export class ErreurPersonnel extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ErreurPersonnel';
  }
}

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const setNtemo = new Set<string>(ROLES_NTEMO);
const setEmf = new Set<string>(ROLES_EMF);
const setExterne = new Set<string>(ROLES_EXTERNE);

function texteObligatoire(valeur: unknown, libelle: string, max: number): string {
  if (typeof valeur !== 'string' || !valeur.trim()) throw new ErreurPersonnel(`${libelle} obligatoire.`);
  const t = valeur.trim();
  if (t.length > max) throw new ErreurPersonnel(`${libelle} trop long (${max} caractères maximum).`);
  return t;
}

function texteOptionnel(valeur: unknown, libelle: string, max: number): string | null {
  if (valeur === undefined || valeur === null || valeur === '') return null;
  if (typeof valeur !== 'string') throw new ErreurPersonnel(`${libelle} invalide.`);
  const t = valeur.trim();
  if (!t) return null;
  if (t.length > max) throw new ErreurPersonnel(`${libelle} trop long (${max} caractères maximum).`);
  return t;
}

export interface AffectationValidee {
  roles: RolePersonnel[];
  emf_id: string | null;
  organisation: OrganisationPersonnel;
}

/** Valide un jeu de rôles, le cloisonnement entre familles et le rattachement EMF. */
export function validerAffectation(
  rolesBruts: unknown,
  emfBrut: unknown,
  options?: { acteurUid?: string; cibleUid?: string },
): AffectationValidee {
  if (!Array.isArray(rolesBruts) || rolesBruts.length === 0) {
    throw new ErreurPersonnel('Sélectionnez au moins un rôle.');
  }
  const uniques = [...new Set(rolesBruts)];
  const roles: RolePersonnel[] = [];
  for (const r of uniques) {
    if (typeof r !== 'string' || !(ROLES_VALIDES as readonly string[]).includes(r)) {
      throw new ErreurPersonnel(`Rôle inconnu : ${String(r)}.`);
    }
    roles.push(r as RolePersonnel);
  }

  const aNtemo = roles.some((r) => setNtemo.has(r));
  const aEmf = roles.some((r) => setEmf.has(r));
  const aExterne = roles.some((r) => setExterne.has(r));
  const nbFamilles = Number(aNtemo) + Number(aEmf) + Number(aExterne);
  if (nbFamilles > 1) {
    throw new ErreurPersonnel('Une même personne ne peut pas cumuler des rôles NTÊMO, EMF ou Auditeur (cloisonnement).');
  }

  const emf = texteOptionnel(emfBrut, 'Code EMF', 64);
  if (aEmf && !emf) throw new ErreurPersonnel('Précisez l’EMF de rattachement pour un rôle EMF.');
  if (!aEmf && emf) throw new ErreurPersonnel('Un compte NTÊMO ou auditeur ne peut pas être rattaché à un EMF.');

  if (options?.acteurUid && options.cibleUid && options.acteurUid === options.cibleUid && !roles.includes('SUPER_ADMIN')) {
    throw new ErreurPersonnel('Vous ne pouvez pas retirer votre propre rôle de super administrateur.');
  }

  return {
    roles,
    emf_id: aEmf ? emf : null,
    organisation: aEmf ? 'EMF' : aExterne ? 'EXTERNE' : 'NTEMO',
  };
}

export interface CreationPersonnelValidee extends AffectationValidee {
  email: string;
  prenoms: string;
  nom: string;
  fonction: string | null;
}

/** Valide la création d'un nouveau compte du personnel. */
export function validerCreationPersonnel(entree: {
  email?: unknown;
  prenoms?: unknown;
  nom?: unknown;
  fonction?: unknown;
  roles?: unknown;
  emf_id?: unknown;
}): CreationPersonnelValidee {
  const email = texteObligatoire(entree.email, 'Adresse e-mail', 160).toLowerCase();
  if (!EMAIL.test(email)) throw new ErreurPersonnel('Adresse e-mail invalide.');
  const prenoms = texteObligatoire(entree.prenoms, 'Prénoms', 80);
  const nom = texteObligatoire(entree.nom, 'Nom', 80);
  const fonction = texteOptionnel(entree.fonction, 'Fonction', 120);
  const affectation = validerAffectation(entree.roles, entree.emf_id);
  return { email, prenoms, nom, fonction, ...affectation };
}

export interface ModificationPersonnelValidee extends AffectationValidee {
  prenoms: string;
  nom: string;
  fonction: string | null;
}

/** Valide la modification d'une fiche et de ses rôles. */
export function validerModificationPersonnel(
  entree: {
    prenoms?: unknown;
    nom?: unknown;
    fonction?: unknown;
    roles?: unknown;
    emf_id?: unknown;
  },
  options: { acteurUid: string; cibleUid: string },
): ModificationPersonnelValidee {
  const prenoms = texteObligatoire(entree.prenoms, 'Prénoms', 80);
  const nom = texteObligatoire(entree.nom, 'Nom', 80);
  const fonction = texteOptionnel(entree.fonction, 'Fonction', 120);
  const affectation = validerAffectation(entree.roles, entree.emf_id, options);
  return { prenoms, nom, fonction, ...affectation };
}

/** Interdit à un super administrateur de désactiver son propre compte. */
export function verifierDesactivationPersonnel(acteurUid: string, cibleUid: string): void {
  if (acteurUid === cibleUid) {
    throw new ErreurPersonnel('Vous ne pouvez pas désactiver votre propre compte.');
  }
}

