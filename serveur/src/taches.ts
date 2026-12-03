/**
 * Suivi des traitements planifiés (`executions_taches`), pour que l'administration NTÊMO voie
 * qu'un traitement a échoué ou n'a pas tourné.
 *
 * Confidentialité : on n'enregistre que le déroulement technique. Jamais le nombre d'alertes
 * anti-blanchiment, ni le texte des erreurs (il peut citer un client) : le détail reste dans les logs.
 */
import { FieldValue, type Firestore } from 'firebase-admin/firestore';

export type ResultatEmf = 'COMPLET' | 'PARTIEL';
export type StatutExecution = 'REUSSIE' | 'PARTIELLE' | 'ECHEC';

export function statutExecution(total: number, partiels: number, echecs: number): StatutExecution {
  if (total > 0 && echecs === total) return 'ECHEC';
  return echecs + partiels > 0 ? 'PARTIELLE' : 'REUSSIE';
}

/** Exécute un traitement EMF par EMF : l'échec de l'un n'arrête pas les autres, celui du suivi non plus. */
export async function executerParEmf(
  db: Firestore,
  tache: string,
  listerEmfs: () => Promise<string[]>,
  traiter: (emfId: string) => Promise<ResultatEmf>,
): Promise<StatutExecution> {
  const ref = db.collection('executions_taches').doc();
  const suivre = (d: Record<string, unknown>) =>
    ref.set(d, { merge: true }).catch((e: unknown) => console.error('Suivi de la tâche non enregistré', tache, e));

  await suivre({ tache, debut: FieldValue.serverTimestamp(), fin: null, statut: 'EN_COURS', emfs_total: 0, emfs_partiels: [], emfs_en_echec: [] });
  const partiels: string[] = [];
  const echecs: string[] = [];
  let emfs: string[];
  try {
    emfs = await listerEmfs();
  } catch (e) {
    await suivre({ fin: FieldValue.serverTimestamp(), statut: 'ECHEC' });
    throw e;
  }
  for (const emfId of emfs) {
    try {
      if ((await traiter(emfId)) === 'PARTIEL') partiels.push(emfId);
    } catch (e) {
      console.error('Traitement échoué', tache, emfId, e);
      echecs.push(emfId);
    }
  }
  const statut = statutExecution(emfs.length, partiels.length, echecs.length);
  await suivre({ fin: FieldValue.serverTimestamp(), statut, emfs_total: emfs.length, emfs_partiels: partiels, emfs_en_echec: echecs });
  return statut;
}
