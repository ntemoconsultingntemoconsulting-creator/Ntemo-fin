/**
 * Argent des collectes dans le registre [COT-02, RG-05, RG-07]. Le compte du groupe (GROUPE_COLLECTE)
 * reçoit les contributions ; un retrait le débite vers l'épargne du trésorier, moins la commission
 * de l'EMF, dans une seule opération RETRAIT_COLLECTE (montant = prélevé, frais = commission).
 */
import { enTransaction, type Pool } from './base.ts';
import { epargneDuMembre } from './tontines.ts';
import {
  comptabiliser,
  compteCollecte,
  compteTechnique,
  creerOperation,
  ErreurRegistre,
  type Initiateur,
  type Mouvement,
  type Operation,
} from './registre.ts';

export async function retirerCollecteVersEpargne(
  pool: Pool,
  p: { reference: string; emfId: string; collecteId: string; beneficiaireUid: string; montant: number; commission: number; initiateur: Initiateur },
): Promise<{ operation: Operation; deja: boolean }> {
  if (!Number.isSafeInteger(p.montant) || p.montant <= 0) throw new ErreurRegistre('MONTANT_INVALIDE', 'Montant du retrait invalide.');
  if (!Number.isSafeInteger(p.commission) || p.commission < 0 || p.commission >= p.montant) {
    throw new ErreurRegistre('MONTANT_INVALIDE', 'Commission invalide.');
  }
  return enTransaction(pool, async (c) => {
    const groupe = await compteCollecte(c, p.emfId, p.collecteId);
    const deja = await c.query('SELECT 1 FROM operations WHERE reference_unique = $1', [p.reference]);
    if (!deja.rowCount && Number(groupe.solde) < p.montant) throw new ErreurRegistre('SOLDE_INSUFFISANT', 'La collecte n’a pas assez d’argent pour ce retrait.');
    const epargne = await epargneDuMembre(c, p.emfId, p.beneficiaireUid);
    const mouvements: Mouvement[] = [
      { compteId: groupe.id, sens: 'DEBIT', montant: p.montant },
      { compteId: epargne.id, sens: 'CREDIT', montant: p.montant - p.commission },
    ];
    if (p.commission > 0) mouvements.push({ compteId: (await compteTechnique(c, p.emfId, 'PRODUITS_EMF')).id, sens: 'CREDIT', montant: p.commission });
    const res = await creerOperation(
      c,
      {
        reference: p.reference,
        emfId: p.emfId,
        type: 'RETRAIT_COLLECTE',
        montant: p.montant,
        frais: p.commission,
        canal: p.initiateur.type === 'UTILISATEUR' ? 'APP' : 'SYSTEME',
        initiateur: p.initiateur,
        contexte: { type: 'COLLECTE', id: p.collecteId },
      },
      mouvements,
    );
    if (!res.deja) res.operation = (await comptabiliser(c, res.operation.id)).operation;
    return res;
  });
}

/** Solde du compte d'une collecte (0 s'il n'existe pas encore). */
export async function soldeCollecte(pool: Pool, emfId: string, collecteId: string): Promise<number> {
  const r = await pool.query<{ solde: string }>(`SELECT solde FROM comptes WHERE emf_id = $1 AND type = 'GROUPE_COLLECTE' AND titulaire_id = $2`, [emfId, collecteId]);
  return r.rowCount ? Number(r.rows[0].solde) : 0;
}
