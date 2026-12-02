import { collection, doc, getDoc, getDocs, orderBy, query, serverTimestamp, where, writeBatch, type Timestamp } from 'firebase/firestore';
import { httpsCallable } from 'firebase/functions';
import { auth, db, functions } from '../firebase/config';
import { ecrireAvecAudit } from './audit';
import type { NiveauCorrespondance, TypeListe } from './criblage';
import { LIBELLES_REGLE, PARAMETRES_LBC_PAR_DEFAUT, type CodeRegle, type ParametresLbc, type TypeOperation } from './detectionLbc';

/** Règles de détection sur les opérations, plus les correspondances avec les listes de sanctions et PPE [KYC-06]. */
export type CodeAlerte = CodeRegle | 'LISTE_SANCTIONS' | 'PPE';

export const LIBELLES_ALERTE: Record<CodeAlerte, { titre: string; explication: string }> = {
  ...LIBELLES_REGLE,
  LISTE_SANCTIONS: {
    titre: 'Liste de sanctions',
    explication:
      'Le nom du client correspond à une personne sous sanctions. Vérifiez l’identité (date de naissance, pièce, nationalité) : si c’est bien elle, aucune opération ne doit être exécutée et une déclaration à l’ANIF s’impose.',
  },
  PPE: {
    titre: 'Personne politiquement exposée',
    explication:
      'Le nom du client correspond à une personne politiquement exposée. Si c’est bien elle, la relation exige une vigilance renforcée : origine des fonds, accord de la direction, suivi des opérations.',
  },
};

/**
 * Conformité anti-blanchiment (étape 10) [EMF-05, SFD-08]. CONFIDENTIEL : lisible uniquement par le
 * responsable conformité de l'EMF et les auditeurs. L'historique est tenu dans chaque alerte.
 */

export type StatutAlerte = 'NOUVELLE' | 'EN_ANALYSE' | 'CLASSEE' | 'DECLAREE';
export const LIBELLES_STATUT_ALERTE: Record<StatutAlerte, string> = {
  NOUVELLE: 'Nouvelle',
  EN_ANALYSE: 'En analyse',
  CLASSEE: 'Classée sans suite',
  DECLAREE: 'Déclarée à l’ANIF',
};

export interface AlerteLbc {
  id: string;
  emf_id: string;
  regle: CodeAlerte;
  client_uid: string;
  client_nom: string;
  gravite: 'MOYENNE' | 'ELEVEE';
  description: string;
  operations: { id: string; date: string; type: TypeOperation; montant: number; contrepartie: string | null }[];
  montant_total: number;
  /** Alertes de listes : l'entrée de la liste qui correspond au client. */
  correspondance?: {
    entree_id: string;
    liste: TypeListe;
    niveau: NiveauCorrespondance;
    nom_liste: string;
    source: string;
    reference: string | null;
    date_naissance: string | null;
    fonction: string | null;
    nationalite: string | null;
  };
  statut: StatutAlerte;
  analyste_uid?: string;
  analyste_nom?: string;
  motif_classement?: string;
  declaration_id?: string;
  created_at: Timestamp | null;
  cloturee_le?: Timestamp | null;
}

export interface EvenementAlerte {
  id: string;
  type: 'PRISE_EN_CHARGE' | 'NOTE' | 'CLASSEMENT' | 'DECLARATION';
  contenu: string;
  auteur_nom: string;
  le: Timestamp | null;
}

export interface Declaration {
  id: string;
  emf_id: string;
  alerte_id: string;
  client_uid: string;
  client_nom: string;
  montant_total: number;
  faits: string;
  statut: 'PREPAREE' | 'TRANSMISE';
  redigee_nom: string;
  created_at: Timestamp | null;
  reference_anif?: string;
  transmise_le?: Timestamp | null;
}

function base() {
  if (!db) throw new Error('Firebase non configuré');
  return db;
}
function moi() {
  const uid = auth?.currentUser?.uid;
  if (!uid) throw new Error('Session expirée : reconnectez-vous.');
  return uid;
}

export async function listerAlertes(emfId: string): Promise<AlerteLbc[]> {
  const snap = await getDocs(query(collection(base(), 'alertes_lbc'), where('emf_id', '==', emfId)));
  return snap.docs.map((d) => ({ ...(d.data() as Omit<AlerteLbc, 'id'>), id: d.id }));
}

export async function lireAlerte(id: string): Promise<{ alerte: AlerteLbc; historique: EvenementAlerte[] } | null> {
  const snap = await getDoc(doc(base(), 'alertes_lbc', id));
  if (!snap.exists()) return null;
  const h = await getDocs(query(collection(base(), 'alertes_lbc', id, 'historique'), orderBy('le', 'asc')));
  return {
    alerte: { ...(snap.data() as Omit<AlerteLbc, 'id'>), id: snap.id },
    historique: h.docs.map((d) => ({ ...(d.data() as Omit<EvenementAlerte, 'id'>), id: d.id })),
  };
}

export async function listerDeclarations(emfId: string): Promise<Declaration[]> {
  const snap = await getDocs(query(collection(base(), 'declarations_soupcon'), where('emf_id', '==', emfId)));
  return snap.docs.map((d) => ({ ...(d.data() as Omit<Declaration, 'id'>), id: d.id }));
}

/** Modifie l'alerte et inscrit l'événement dans son historique, dans un même lot (exigé par les règles). */
async function agir(
  alerte: AlerteLbc,
  maj: Record<string, unknown>,
  evenement: { type: EvenementAlerte['type']; contenu: string },
  auteurNom: string,
  declaration?: { id: string; donnees: Record<string, unknown> },
): Promise<void> {
  const uid = moi();
  const lot = writeBatch(base());
  const ev = doc(collection(base(), 'alertes_lbc', alerte.id, 'historique'));
  lot.set(ev, { type: evenement.type, contenu: evenement.contenu.trim(), auteur_uid: uid, auteur_nom: auteurNom, le: serverTimestamp() });
  if (declaration) lot.set(doc(base(), 'declarations_soupcon', declaration.id), declaration.donnees);
  lot.update(doc(base(), 'alertes_lbc', alerte.id), { ...maj, evenement_id: ev.id, updated_at: serverTimestamp(), updated_by: uid });
  await lot.commit();
}

export const prendreEnCharge = (a: AlerteLbc, nom: string) =>
  agir(a, { statut: 'EN_ANALYSE', analyste_uid: moi(), analyste_nom: nom }, { type: 'PRISE_EN_CHARGE', contenu: 'Prise en charge de l’analyse.' }, nom);

export const ajouterNote = (a: AlerteLbc, note: string, nom: string) => agir(a, {}, { type: 'NOTE', contenu: note }, nom);

export const classer = (a: AlerteLbc, motif: string, nom: string) =>
  agir(a, { statut: 'CLASSEE', motif_classement: motif.trim(), cloturee_le: serverTimestamp() }, { type: 'CLASSEMENT', contenu: `Classée sans suite : ${motif.trim()}` }, nom);

/** Rédige la déclaration de soupçon et clôt l'alerte, dans le même lot. */
export async function declarer(a: AlerteLbc, faits: string, nom: string): Promise<string> {
  const id = doc(collection(base(), 'declarations_soupcon')).id;
  await agir(
    a,
    { statut: 'DECLAREE', declaration_id: id, cloturee_le: serverTimestamp() },
    { type: 'DECLARATION', contenu: 'Déclaration de soupçon rédigée, à transmettre à l’ANIF.' },
    nom,
    {
      id,
      donnees: {
        emf_id: a.emf_id,
        alerte_id: a.id,
        client_uid: a.client_uid,
        client_nom: a.client_nom,
        montant_total: a.montant_total,
        faits: faits.trim(),
        statut: 'PREPAREE',
        redigee_par: moi(),
        redigee_nom: nom,
        created_at: serverTimestamp(),
      },
    },
  );
  return id;
}

export async function transmettre(d: Declaration, referenceAnif: string): Promise<void> {
  const lot = writeBatch(base());
  lot.update(doc(base(), 'declarations_soupcon', d.id), {
    statut: 'TRANSMISE',
    reference_anif: referenceAnif.trim(),
    transmise_le: serverTimestamp(),
    transmise_par: moi(),
  });
  await lot.commit();
}

/** Paramètres de détection de l'EMF, complétés par les valeurs par défaut. */
export async function lireParametresLbc(emfId: string): Promise<{ regles: ParametresLbc; definis: boolean }> {
  const snap = await getDoc(doc(base(), 'emf', emfId, 'regles_lbc', 'parametres'));
  if (!snap.exists()) return { regles: PARAMETRES_LBC_PAR_DEFAUT, definis: false };
  const enregistrees = (snap.data().regles ?? {}) as Partial<ParametresLbc>;
  const regles = Object.fromEntries(
    Object.entries(PARAMETRES_LBC_PAR_DEFAUT).map(([k, v]) => [k, { ...v, ...(enregistrees[k as CodeRegle] ?? {}) }]),
  ) as unknown as ParametresLbc;
  return { regles, definis: true };
}

export async function enregistrerParametresLbc(emfId: string, regles: ParametresLbc, avant: ParametresLbc | null): Promise<void> {
  await ecrireAvecAudit({
    action: 'REGLES_LBC_MODIFIEES',
    objetType: 'REGLES_LBC',
    objetId: emfId,
    emfId,
    avant,
    apres: regles,
    ecritures: [{ ref: doc(base(), 'emf', emfId, 'regles_lbc', 'parametres'), donnees: { regles } }],
  });
}

/** Déclenche une analyse LBC côté serveur sur les opérations du registre financier. */
export async function lancerAnalyseLbc(emfId: string): Promise<{ nouvellesAlertes: number; totalAnalysees: number }> {
  if (!functions) throw new Error('Firebase non configuré');
  const res = await httpsCallable<{ emfId: string }, { nouvellesAlertes: number; totalAnalysees: number }>(
    functions,
    'lbcAnalyserEmf',
  )({ emfId });
  return res.data;
}
