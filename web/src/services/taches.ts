import { collection, getDocs, limit, orderBy, query, type Timestamp } from 'firebase/firestore';
import { db } from '../firebase/config';
import type { StatutExecution } from './tachesRegles';

/** Exécution d'un traitement planifié, écrite par le serveur seulement (serveur/src/taches.ts). */
export interface ExecutionTache {
  id: string;
  tache: string;
  debut: Timestamp;
  fin: Timestamp | null;
  statut: StatutExecution;
  emfs_total: number;
  emfs_partiels: string[];
  emfs_en_echec: string[];
}

export async function listerExecutions(): Promise<ExecutionTache[]> {
  if (!db) throw new Error('Firebase non configuré');
  const snap = await getDocs(query(collection(db, 'executions_taches'), orderBy('debut', 'desc'), limit(30)));
  return snap.docs.map((d) => ({ ...(d.data() as Omit<ExecutionTache, 'id'>), id: d.id }));
}
