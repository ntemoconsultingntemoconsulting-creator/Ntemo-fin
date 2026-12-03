/**
 * Scellement du journal d'audit [ADM-06, SFD-10].
 *
 * Chaque entrée de `journal_audit` reçoit un sceau (`sceaux_journal/{id de l'entrée}`) : l'empreinte
 * SHA-256 de son contenu, de son rang et de l'empreinte du sceau précédent. Modifier ou supprimer une
 * entrée, ou un sceau, casse la chaîne. `etat_journal/tete` garde le dernier rang et la dernière empreinte.
 *
 * Limite : qui aurait un accès administrateur à la base pourrait recalculer toute la chaîne. C'est pourquoi
 * l'auditeur note l'empreinte de tête hors de la plateforme, et peut la rechercher à un contrôle ultérieur.
 */
import { createHash } from 'node:crypto';
import { FieldPath, FieldValue, Timestamp, type Firestore } from 'firebase-admin/firestore';

export interface Maillon {
  rang: number;
  hash: string;
}
export interface Sceau extends Maillon {
  entree_id: string;
  hash_precedent: string;
}
export type Anomalie = 'ENTREE_MODIFIEE' | 'ENTREE_SUPPRIMEE' | 'CHAINE_ROMPUE' | 'FIN_DE_CHAINE_MANQUANTE';

export const ORIGINE: Maillon = { rang: 0, hash: '0'.repeat(64) };

/** Écriture unique d'une valeur Firestore : clés triées, dates à la nanoseconde. */
export function canonique(v: unknown): string {
  if (v instanceof Timestamp) return `{"@date":"${v.seconds}.${v.nanoseconds}"}`;
  if (Array.isArray(v)) return `[${v.map(canonique).join(',')}]`;
  if (v && typeof v === 'object') {
    const o = v as Record<string, unknown>;
    return `{${Object.keys(o).sort().map((k) => `${JSON.stringify(k)}:${canonique(o[k])}`).join(',')}}`;
  }
  return JSON.stringify(v ?? null);
}

export function sceller(precedent: Maillon, entreeId: string, entree: Record<string, unknown>): Sceau {
  const rang = precedent.rang + 1;
  const hash = createHash('sha256').update(canonique({ rang, entree_id: entreeId, hash_precedent: precedent.hash, entree })).digest('hex');
  return { rang, hash, entree_id: entreeId, hash_precedent: precedent.hash };
}

/** Contrôle un sceau. Après une anomalie, on repart du sceau lu : une altération n'est signalée qu'une fois. */
export function controler(precedent: Maillon, sceau: Sceau, entree: Record<string, unknown> | undefined): Anomalie | null {
  if (sceau.rang !== precedent.rang + 1 || sceau.hash_precedent !== precedent.hash) return 'CHAINE_ROMPUE';
  if (!entree) return 'ENTREE_SUPPRIMEE';
  return sceller(precedent, sceau.entree_id, entree).hash === sceau.hash ? null : 'ENTREE_MODIFIEE';
}

/** Scelle une entrée, une seule fois même si le serveur est rappelé. Renvoie false si elle l'était déjà. */
export async function scellerEntree(db: Firestore, entreeId: string, entree: Record<string, unknown>): Promise<boolean> {
  const refSceau = db.doc(`sceaux_journal/${entreeId}`);
  const refTete = db.doc('etat_journal/tete');
  return db.runTransaction(async (t) => {
    const [existant, tete] = await t.getAll(refSceau, refTete);
    if (existant.exists) return false;
    const s = sceller(tete.exists ? (tete.data() as Maillon) : ORIGINE, entreeId, entree);
    t.create(refSceau, { ...s, scelle_le: FieldValue.serverTimestamp() });
    t.set(refTete, { rang: s.rang, hash: s.hash });
    return true;
  });
}

const PAGE = 300;
/** Une entrée toute récente peut attendre son sceau quelques instants : ce n'est pas une anomalie. */
const DELAI_SCELLEMENT_MS = 10 * 60_000;

async function entreesSansSceau(db: Firestore): Promise<{ id: string; le: Timestamp | null }[]> {
  const scellees = new Set((await db.collection('sceaux_journal').select().get()).docs.map((d) => d.id));
  const toutes = await db.collection('journal_audit').select('horodatage').get();
  return toutes.docs
    .filter((d) => !scellees.has(d.id))
    .map((d) => ({ id: d.id, le: d.get('horodatage') instanceof Timestamp ? (d.get('horodatage') as Timestamp) : null }))
    .sort((a, b) => (a.le?.toMillis() ?? 0) - (b.le?.toMillis() ?? 0));
}

/** Scelle les entrées qui ne le sont pas (antérieures au scellement, ou manquées), de la plus ancienne à la plus récente. */
export async function scellerManquantes(db: Firestore): Promise<number> {
  let n = 0;
  for (const { id } of await entreesSansSceau(db)) {
    const d = await db.doc(`journal_audit/${id}`).get();
    if (d.exists && (await scellerEntree(db, id, d.data()!))) n++;
  }
  return n;
}

export interface Verification {
  verifiees: number;
  tete: Maillon;
  anomalies: { type: Anomalie; rang: number; entree_id: string | null }[];
  /** Nombre total d'anomalies (la liste est limitée à 50). */
  nb_anomalies: number;
  non_scellees: number;
  en_attente: number;
  /** Empreinte notée lors d'un contrôle précédent : retrouvée dans la chaîne ? null si non fournie. */
  reference_trouvee: boolean | null;
}

export async function verifierJournal(db: Firestore, reference: string | null, maintenant = Date.now()): Promise<Verification> {
  const snapTete = await db.doc('etat_journal/tete').get();
  const tete = snapTete.exists ? { rang: snapTete.get('rang') as number, hash: snapTete.get('hash') as string } : ORIGINE;
  const anomalies: Verification['anomalies'] = [];
  let precedent = ORIGINE;
  let verifiees = 0;
  let trouvee = false;
  // Les sceaux ajoutés pendant le contrôle sont laissés au suivant.
  for (let dernier = 0; ; ) {
    const page = await db.collection('sceaux_journal').where('rang', '>', dernier).where('rang', '<=', tete.rang).orderBy('rang').orderBy(FieldPath.documentId()).limit(PAGE).get();
    if (page.empty) break;
    const entrees = await db.getAll(...page.docs.map((d) => db.doc(`journal_audit/${d.id}`)));
    page.docs.forEach((d, i) => {
      const s = { ...(d.data() as Sceau), entree_id: d.id };
      const type = controler(precedent, s, entrees[i].data());
      if (type) anomalies.push({ type, rang: s.rang, entree_id: d.id });
      if (s.hash === reference) trouvee = true;
      precedent = { rang: s.rang, hash: s.hash };
      verifiees++;
    });
    dernier = precedent.rang;
  }
  if (precedent.rang !== tete.rang || precedent.hash !== tete.hash) anomalies.push({ type: 'FIN_DE_CHAINE_MANQUANTE', rang: tete.rang, entree_id: null });

  const sans = await entreesSansSceau(db);
  const enAttente = sans.filter((e) => e.le && maintenant - e.le.toMillis() < DELAI_SCELLEMENT_MS).length;
  return {
    verifiees,
    tete,
    anomalies: anomalies.slice(0, 50),
    nb_anomalies: anomalies.length,
    non_scellees: sans.length - enAttente,
    en_attente: enAttente,
    reference_trouvee: reference ? trouvee : null,
  };
}
