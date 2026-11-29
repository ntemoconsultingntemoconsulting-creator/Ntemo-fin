/**
 * Qui peut lire quoi dans le registre financier. Le registre n'est jamais exposé directement :
 * chaque Cloud Function détermine d'abord le périmètre de la personne à partir de son jeton
 * (custom claims : rôles et EMF), puis ne lit que ce périmètre.
 */

export interface Jeton {
  uid: string;
  roles: readonly string[];
  emf_id: string | null;
}

export interface Perimetre {
  /** EMF lisible : un code, ou null pour « tous les EMF ». */
  emfId: string | null;
  /** Minimisation (loi n° 29-2019) : NTÊMO supervise les opérations sans voir les numéros complets. */
  masquerNumeros: boolean;
}

export class AccesRefuse extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'AccesRefuse';
  }
}

/** Lit les claims d'un jeton Firebase de façon défensive. */
export function lireJeton(auth: { uid: string; token: Record<string, unknown> } | undefined): Jeton {
  if (!auth) throw new AccesRefuse('Connexion requise.');
  const roles = Array.isArray(auth.token.roles) ? auth.token.roles.filter((r): r is string => typeof r === 'string') : [];
  const emf = typeof auth.token.emf_id === 'string' && auth.token.emf_id ? auth.token.emf_id : null;
  return { uid: auth.uid, roles, emf_id: emf };
}

const a = (j: Jeton, ...roles: string[]) => roles.some((r) => j.roles.includes(r));

/**
 * Périmètre de lecture des comptes et des opérations.
 * - Gestionnaire d'EMF : son EMF uniquement (demander un autre EMF est refusé, pas ignoré).
 * - Auditeur : tout, numéros complets.
 * - Super admin / admin NTÊMO : tout, numéros masqués.
 */
export function perimetreRegistre(j: Jeton, emfDemande: string | null): Perimetre {
  if (a(j, 'GESTIONNAIRE_EMF')) {
    if (!j.emf_id) throw new AccesRefuse('Compte EMF sans établissement rattaché.');
    if (emfDemande && emfDemande !== j.emf_id) throw new AccesRefuse('Vous n’avez accès qu’aux données de votre EMF.');
    return { emfId: j.emf_id, masquerNumeros: false };
  }
  if (a(j, 'AUDITEUR')) return { emfId: emfDemande, masquerNumeros: false };
  if (a(j, 'SUPER_ADMIN', 'ADMIN_NTEMO')) return { emfId: emfDemande, masquerNumeros: true };
  throw new AccesRefuse('Votre rôle ne donne pas accès au registre financier.');
}

/** La supervision transversale (tous les EMF) est réservée à l'administration NTÊMO et aux auditeurs. */
export function peutSuperviser(j: Jeton): boolean {
  return a(j, 'SUPER_ADMIN', 'ADMIN_NTEMO', 'AUDITEUR');
}

/** « +242 06 111 22 33 » → « •••• 22 33 » : assez pour recouper avec un client, pas pour l'appeler. */
export function masquerNumero(numero: string | null): string | null {
  if (!numero) return numero;
  const chiffres = numero.replace(/\D/g, '');
  return chiffres.length <= 4 ? '••••' : `•••• ${chiffres.slice(-4, -2)} ${chiffres.slice(-2)}`;
}

/** Importer un relevé, justifier un écart, clôturer une journée : le gestionnaire de l'EMF, et lui seul. */
export function emfDuGestionnaire(j: Jeton): string {
  if (!a(j, 'GESTIONNAIRE_EMF') || !j.emf_id) throw new AccesRefuse('Seul le gestionnaire de l’EMF peut effectuer le rapprochement.');
  return j.emf_id;
}
