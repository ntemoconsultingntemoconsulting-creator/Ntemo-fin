import { ROLES, type Espace, type Role } from '../auth/roles';
import type { NomUiIcon } from '../components/UiIcon';

/** Menus déroulants de la barre latérale. */
export type GroupeMenu = 'Partenaires et revenus' | 'Suivi' | 'Plateforme';

export const ICONES_GROUPE: Record<GroupeMenu, NomUiIcon> = {
  'Partenaires et revenus': 'building',
  Suivi: 'activity',
  Plateforme: 'layers',
};

export interface EntreeMenu {
  /** Chemin relatif à l'espace ('' = accueil de l'espace). */
  chemin: string;
  libelle: string;
  /** Étape du plan (docs/analyse-modele-donnees.md § 10) où le module est construit. */
  etape: number;
  /** Menu déroulant qui contient l'entrée (toujours visible si absent). */
  groupe?: GroupeMenu;
  /** Si absent : tous les rôles de l'espace. */
  roles?: readonly Role[];
}

const { SUPER_ADMIN, ADMIN_NTEMO, SUPPORT_NTEMO, COMMERCIAL_NTEMO, GESTIONNAIRE_EMF, VALIDEUR_EMF, CONFORMITE_EMF } =
  ROLES;

export const MENUS: Record<Espace, EntreeMenu[]> = {
  admin: [
    { chemin: '', libelle: 'Tableau de bord', etape: 12 },
    { chemin: 'emf', groupe: 'Partenaires et revenus', libelle: 'EMF partenaires', etape: 2, roles: [SUPER_ADMIN, ADMIN_NTEMO] },
    { chemin: 'offres', groupe: 'Partenaires et revenus', libelle: 'Offres et commissions', etape: 3, roles: [SUPER_ADMIN, ADMIN_NTEMO] },
    { chemin: 'facturation', groupe: 'Partenaires et revenus', libelle: 'Facturation', etape: 11, roles: [SUPER_ADMIN, ADMIN_NTEMO] },
    { chemin: 'commercial', groupe: 'Partenaires et revenus', libelle: 'Ambassadeurs et parrainage', etape: 12, roles: [SUPER_ADMIN, ADMIN_NTEMO, COMMERCIAL_NTEMO] },
    { chemin: 'utilisateurs', groupe: 'Suivi', libelle: 'Comptes utilisateurs', etape: 4, roles: [SUPER_ADMIN, ADMIN_NTEMO, SUPPORT_NTEMO] },
    { chemin: 'operations', groupe: 'Suivi', libelle: 'Supervision des opérations', etape: 5, roles: [SUPER_ADMIN, ADMIN_NTEMO] },
    { chemin: 'reclamations', groupe: 'Suivi', libelle: 'Réclamations', etape: 8, roles: [SUPER_ADMIN, ADMIN_NTEMO, SUPPORT_NTEMO] },
    { chemin: 'listes', groupe: 'Suivi', libelle: 'Listes de sanctions et PPE', etape: 10, roles: [SUPER_ADMIN, ADMIN_NTEMO] },
    { chemin: 'contenus', groupe: 'Plateforme', libelle: 'FAQ et documents légaux', etape: 3, roles: [SUPER_ADMIN, ADMIN_NTEMO] },
    { chemin: 'personnel', groupe: 'Plateforme', libelle: 'Personnel et rôles', etape: 1, roles: [SUPER_ADMIN] },
    { chemin: 'journal', groupe: 'Plateforme', libelle: "Journal d'audit", etape: 1, roles: [SUPER_ADMIN] },
  ],
  emf: [
    { chemin: '', libelle: 'Tableau de bord', etape: 12 },
    { chemin: 'clients', libelle: 'Clients et KYC', etape: 4, roles: [GESTIONNAIRE_EMF, CONFORMITE_EMF] },
    { chemin: 'comptes', libelle: 'Comptes et opérations', etape: 5, roles: [GESTIONNAIRE_EMF] },
    { chemin: 'groupes', libelle: 'Tontines et collectes', etape: 6, roles: [GESTIONNAIRE_EMF] },
    { chemin: 'validations', libelle: 'Validations en attente', etape: 7, roles: [GESTIONNAIRE_EMF, VALIDEUR_EMF] },
    { chemin: 'rapprochement', libelle: 'Rapprochement et trésorerie', etape: 9, roles: [GESTIONNAIRE_EMF] },
    { chemin: 'reclamations', libelle: 'Réclamations escaladées', etape: 8, roles: [GESTIONNAIRE_EMF, CONFORMITE_EMF] },
    { chemin: 'conformite', libelle: 'Alertes anti-blanchiment', etape: 10, roles: [CONFORMITE_EMF] },
    { chemin: 'commissions', libelle: 'Relevés de commissions', etape: 11, roles: [GESTIONNAIRE_EMF] },
  ],
  audit: [
    { chemin: '', libelle: 'Accueil', etape: 12 },
    { chemin: 'registre', libelle: 'Registre financier', etape: 5 },
    { chemin: 'journal', libelle: "Journal d'audit", etape: 1 },
    { chemin: 'rapports', libelle: 'Rapports', etape: 12 },
  ],
};
