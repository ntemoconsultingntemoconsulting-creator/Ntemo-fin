import { collection, getDocs, orderBy, query, Timestamp, where } from 'firebase/firestore';
import { httpsCallable } from 'firebase/functions';
import { db, functions } from '../firebase/config';

/** Entrée du journal d'audit [ADM-06, SFD-10]. Écrite uniquement côté serveur, en ajout seul. */
export interface EntreeJournal {
  id: string;
  horodatage: Timestamp | null;
  acteur_type: string;
  acteur_id: string;
  action: string;
  objet_type?: string;
  objet_id?: string;
  emf_id?: string;
  valeur_avant?: unknown;
  valeur_apres?: unknown;
}

export const LIBELLES_ACTIONS: Record<string, string> = {
  PERSONNEL_CREE: 'Personnel créé',
  ROLES_MODIFIES: 'Rôles modifiés',
  PERSONNEL_DESACTIVE: 'Personnel désactivé',
  PERSONNEL_REACTIVE: 'Personnel réactivé',
  EMF_CREE: 'EMF créé',
  EMF_MODIFIE: 'Fiche EMF modifiée',
  EMF_PARAMETRES_MODIFIES: 'Paramètres EMF modifiés',
  EMF_PLAFONDS_MODIFIES: 'Plafonds KYC modifiés',
  EMF_FRAIS_AJOUTE: 'Ligne de frais ajoutée',
  EMF_FRAIS_MODIFIE: 'Ligne de frais modifiée',
  EMF_AGENCE_AJOUTEE: 'Agence ajoutée',
  EMF_AGENCE_MODIFIEE: 'Agence modifiée',
  EMF_COMPTE_MARCHAND_AJOUTE: 'Compte marchand ajouté',
  EMF_COMPTE_MARCHAND_MODIFIE: 'Compte marchand modifié',
  EMF_COMPTE_BANCAIRE_AJOUTE: 'Compte bancaire ajouté',
  EMF_COMPTE_BANCAIRE_MODIFIE: 'Compte bancaire modifié',
  EMF_CONVENTION_AJOUTEE: 'Convention ajoutée',
  EMF_CONVENTION_MODIFIEE: 'Convention modifiée',
  OFFRE_CREEE: 'Offre créée',
  OFFRE_MODIFIEE: 'Offre modifiée',
  COMMISSION_REGLE_AJOUTEE: 'Règle de commission ajoutée',
  COMMISSION_REGLE_MODIFIEE: 'Règle de commission modifiée',
  PARAMETRES_DEFINIS: 'Paramètres définis',
  PARAMETRES_MODIFIES: 'Paramètres modifiés',
  DOCUMENT_BROUILLON_CREE: 'Document : brouillon créé',
  DOCUMENT_BROUILLON_MODIFIE: 'Document : brouillon modifié',
  DOCUMENT_PUBLIE: 'Document publié',
  FAQ_AJOUTEE: 'Question FAQ ajoutée',
  FAQ_MODIFIEE: 'Question FAQ modifiée',
  ANNONCE_AJOUTEE: 'Annonce ajoutée',
  ANNONCE_MODIFIEE: 'Annonce modifiée',
  KYC_VALIDE: 'KYC validé',
  KYC_REFUSE: 'KYC refusé',
  KYC_A_COMPLETER: 'KYC : complément demandé',
  VALIDATION_DEMANDEE: 'Validation demandée',
  VALIDATION_SIGNEE: 'Validation : 1re signature',
  VALIDATION_APPROUVEE: 'Validation approuvée',
  VALIDATION_REJETEE: 'Validation refusée',
  REGLES_LBC_MODIFIEES: 'Règles anti-blanchiment modifiées',
  AMBASSADEUR_AJOUTE: 'Ambassadeur ajouté',
  AMBASSADEUR_MODIFIE: 'Ambassadeur modifié',
  LISTE_ENTREE_AJOUTEE: 'Listes de surveillance : entrée ajoutée',
  LISTE_ENTREE_MODIFIEE: 'Listes de surveillance : entrée modifiée',
  LISTE_ENTREE_IMPORTEE: 'Listes de surveillance : entrée importée',
  RELEVE_IMPORTE: 'Rapprochement : relevé importé',
  ECART_JUSTIFIE: 'Rapprochement : écart justifié',
  JOURNEE_CLOTUREE: 'Rapprochement : journée clôturée',
  RELEVE_COMMISSIONS_ETABLI: 'Facturation : relevé établi',
  RELEVE_COMMISSIONS_ENVOYE: 'Facturation : relevé envoyé à l’EMF',
  RELEVE_COMMISSIONS_ANNULE: 'Facturation : relevé annulé',
  RELEVE_COMMISSIONS_VALIDE: 'Facturation : relevé validé par l’EMF',
  RELEVE_COMMISSIONS_CONTESTE: 'Facturation : relevé contesté par l’EMF',
  FACTURE_EMISE: 'Facture émise',
  FACTURE_PAYEE: 'Facture payée',
  FACTURE_ANNULEE: 'Facture annulée',
  AVOIR_EMIS: 'Avoir émis',
  AVOIR_REGLE: 'Avoir réglé',
  DEPOT_GUICHET: 'Dépôt en espèces au guichet',
  CLIENT_DEBLOQUE_AGENCE: 'Client débloqué à l’agence (pièce vérifiée)',
  JOURNAL_SCELLE: 'Journal : entrées scellées',
  RAPPORT_EXPORTE: 'Rapport CSV exporté',
  COMPTE_REGISTRE_OUVERT: 'Compte ouvert au registre (KYC)',
  VALIDATION_EXECUTEE: 'Validation exécutée au registre',
  VALIDATION_EXECUTION_ECHOUEE: 'Exécution de validation échouée',
};

/** Entrées du journal sur une période [debut, fin[, de la plus ancienne à la plus récente. */
export async function journalSurPeriode(debut: Date, fin: Date): Promise<EntreeJournal[]> {
  if (!db) throw new Error('Firebase non configuré');
  const q = query(
    collection(db, 'journal_audit'),
    where('horodatage', '>=', Timestamp.fromDate(debut)),
    where('horodatage', '<', Timestamp.fromDate(fin)),
    orderBy('horodatage', 'asc'),
  );
  const snap = await getDocs(q);
  return snap.docs.map((d) => ({ id: d.id, ...d.data() }) as EntreeJournal);
}

// ---------- Scellement du journal (serveur/src/journal.ts) ----------

export type AnomalieJournal = 'ENTREE_MODIFIEE' | 'ENTREE_SUPPRIMEE' | 'CHAINE_ROMPUE' | 'FIN_DE_CHAINE_MANQUANTE';
export const LIBELLES_ANOMALIE: Record<AnomalieJournal, string> = {
  ENTREE_MODIFIEE: 'Entrée modifiée après son scellement',
  ENTREE_SUPPRIMEE: 'Entrée supprimée',
  CHAINE_ROMPUE: 'Sceau manquant ou modifié juste avant cette entrée',
  FIN_DE_CHAINE_MANQUANTE: 'Derniers sceaux manquants ou modifiés',
};

export interface VerificationJournal {
  verifiees: number;
  tete: { rang: number; hash: string };
  anomalies: { type: AnomalieJournal; rang: number; entree_id: string | null }[];
  nb_anomalies: number;
  non_scellees: number;
  en_attente: number;
  reference_trouvee: boolean | null;
}

async function appeler<S>(nom: string, donnees: unknown): Promise<S> {
  if (!functions) throw new Error('Firebase non configuré');
  return (await httpsCallable<unknown, S>(functions, nom, { timeout: 300_000 })(donnees)).data;
}
export const verifierJournal = (reference: string | null) => appeler<VerificationJournal>('journalVerifier', { reference });
export const scellerManquantes = () => appeler<{ nombre: number }>('journalScellerManquantes', {});
