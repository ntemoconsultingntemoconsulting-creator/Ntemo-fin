/**
 * Rôles du personnel (interfaces web). Voir docs/analyse-modele-donnees.md § 2.2.
 * Les rôles des clients (CLIENT, créateur de tontine, trésorier…) ne passent pas par le web d'administration.
 */
export const ROLES = {
  SUPER_ADMIN: 'SUPER_ADMIN',
  ADMIN_NTEMO: 'ADMIN_NTEMO',
  SUPPORT_NTEMO: 'SUPPORT_NTEMO',
  COMMERCIAL_NTEMO: 'COMMERCIAL_NTEMO',
  GESTIONNAIRE_EMF: 'GESTIONNAIRE_EMF',
  VALIDEUR_EMF: 'VALIDEUR_EMF',
  CONFORMITE_EMF: 'CONFORMITE_EMF',
  AUDITEUR: 'AUDITEUR',
} as const;

export type Role = (typeof ROLES)[keyof typeof ROLES];

export const ROLE_LIBELLES: Record<Role, string> = {
  SUPER_ADMIN: 'Super administrateur',
  ADMIN_NTEMO: 'Administrateur NTÊMO',
  SUPPORT_NTEMO: 'Support NTÊMO',
  COMMERCIAL_NTEMO: 'Commercial NTÊMO',
  GESTIONNAIRE_EMF: 'Gestionnaire EMF',
  VALIDEUR_EMF: 'Valideur EMF',
  CONFORMITE_EMF: 'Conformité EMF',
  AUDITEUR: 'Auditeur',
};

/** Rôles rattachés à un EMF : le claim `emf_id` est alors obligatoire (cloisonnement RG-10). */
export const ROLES_EMF: readonly Role[] = [
  ROLES.GESTIONNAIRE_EMF,
  ROLES.VALIDEUR_EMF,
  ROLES.CONFORMITE_EMF,
];

export type Espace = 'admin' | 'emf' | 'audit';

/** Rôles autorisés dans chaque espace web. */
export const ESPACES: Record<Espace, { libelle: string; chemin: string; roles: readonly Role[] }> = {
  admin: {
    libelle: 'Administration NTÊMO',
    chemin: '/admin',
    roles: [ROLES.SUPER_ADMIN, ROLES.ADMIN_NTEMO, ROLES.SUPPORT_NTEMO, ROLES.COMMERCIAL_NTEMO],
  },
  emf: {
    libelle: 'Portail EMF',
    chemin: '/emf',
    roles: ROLES_EMF,
  },
  audit: {
    libelle: 'Audit',
    chemin: '/audit',
    roles: [ROLES.AUDITEUR],
  },
};

export function estRole(valeur: unknown): valeur is Role {
  return typeof valeur === 'string' && valeur in ROLES;
}

export function aUnRole(rolesUtilisateur: readonly Role[], autorises: readonly Role[]): boolean {
  return rolesUtilisateur.some((r) => autorises.includes(r));
}

/** Espaces accessibles pour un ensemble de rôles, dans l'ordre admin → emf → audit. */
export function espacesAccessibles(rolesUtilisateur: readonly Role[]): Espace[] {
  return (Object.keys(ESPACES) as Espace[]).filter((e) =>
    aUnRole(rolesUtilisateur, ESPACES[e].roles),
  );
}
