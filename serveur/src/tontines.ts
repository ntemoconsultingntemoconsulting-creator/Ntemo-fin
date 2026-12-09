/**
 * Argent des tontines dans le registre [TON-01..09, RG-05, RG-06] (sql/007_tontines.sql).
 *
 * Chaque tontine a deux comptes : le compte du groupe (les cotisations, d'où partent les tours) et
 * le compte des garanties. Chaque mouvement est une opération du registre, comptabilisée aussitôt,
 * et une ligne de tontine_paiements dit à quel tour et à quel membre elle correspond.
 * Les références sont déterministes (tontine, tour, membre) : une cotisation, un versement ou une
 * restitution ne peut pas être fait deux fois, même par deux appels simultanés.
 */
import { enTransaction, type Client, type Pool } from './base.ts';
import { dateBrazzaville } from './coffreClient.ts';
import type { Paiement, TypePaiement } from './moteurTontine.ts';
import {
  comptabiliser,
  compteTechnique,
  creerOperation,
  ErreurRegistre,
  ouvrirCompte,
  traduire,
  type Compte,
  type Initiateur,
  type Mouvement,
  type Operation,
} from './registre.ts';

const SYSTEME: Initiateur = { type: 'SYSTEME', id: 'tontines' };

/** Compte du groupe ou des garanties d'une tontine, ouvert au premier mouvement. */
async function compteTontine(c: Client, emfId: string, tontineId: string, type: 'GROUPE_TONTINE' | 'GARANTIE_TONTINE'): Promise<Compte> {
  await c.query('SELECT pg_advisory_xact_lock(hashtext($1))', [`${type}|${emfId}|${tontineId}`]);
  const r = await c.query<Compte>(`SELECT * FROM comptes WHERE emf_id = $1 AND type = $2 AND titulaire_type = 'TONTINE' AND titulaire_id = $3`, [
    emfId,
    type,
    tontineId,
  ]);
  return r.rows[0] ?? ouvrirCompte(c, { emfId, type, titulaireType: 'TONTINE', titulaireId: tontineId });
}

/** Compte d'épargne d'un membre, dans l'EMF de la tontine. */
export async function epargneDuMembre(c: Client, emfId: string, uid: string): Promise<Compte> {
  const r = await c.query<Compte>(`SELECT * FROM comptes WHERE emf_id = $1 AND titulaire_id = $2 AND type = 'EPARGNE_CLIENT'`, [emfId, uid]);
  if (!r.rowCount) throw new ErreurRegistre('COMPTE_INTROUVABLE', 'Ce membre n’a pas de compte d’épargne dans l’établissement de la tontine.');
  if (r.rows[0].statut !== 'OUVERT') throw new ErreurRegistre('COMPTE_INVALIDE', 'Le compte d’épargne de ce membre est gelé.');
  return r.rows[0];
}

const TYPE_OPERATION: Record<TypePaiement, string> = {
  GARANTIE_DEPOT: 'DEPOT_GARANTIE',
  COTISATION: 'COTISATION_TONTINE',
  GARANTIE_MOBILISEE: 'MOBILISATION_GARANTIE',
  VERSEMENT_TOUR: 'VERSEMENT_TOUR',
  RESTITUTION_GARANTIE: 'RESTITUTION_GARANTIE',
  PENALITE: 'PENALITE',
};

export interface MouvementTontine {
  reference: string;
  emfId: string;
  tontineId: string;
  type: TypePaiement;
  tour: number | null;
  membreUid: string;
  /** Montant de l'opération (pour un tour : la cagnotte). */
  montant: number;
  /** Commission prélevée (tour seulement). */
  frais?: number;
  initiateur?: Initiateur;
}

/**
 * Écrit un mouvement de tontine : opération comptabilisée et ligne de tontine_paiements, dans la même
 * transaction. Idempotent sur la référence.
 */
export async function mouvementTontine(pool: Pool, m: MouvementTontine): Promise<{ operation: Operation; deja: boolean }> {
  return enTransaction(pool, async (c) => {
    const frais = m.frais ?? 0;
    let mouvements: Mouvement[];
    const groupe = () => compteTontine(c, m.emfId, m.tontineId, 'GROUPE_TONTINE');
    const garantie = () => compteTontine(c, m.emfId, m.tontineId, 'GARANTIE_TONTINE');
    const epargne = () => epargneDuMembre(c, m.emfId, m.membreUid);
    const produits = () => compteTechnique(c, m.emfId, 'PRODUITS_EMF');
    switch (m.type) {
      case 'GARANTIE_DEPOT':
        mouvements = [
          { compteId: (await epargne()).id, sens: 'DEBIT', montant: m.montant },
          { compteId: (await garantie()).id, sens: 'CREDIT', montant: m.montant },
        ];
        break;
      case 'COTISATION':
        mouvements = [
          { compteId: (await epargne()).id, sens: 'DEBIT', montant: m.montant },
          { compteId: (await groupe()).id, sens: 'CREDIT', montant: m.montant },
        ];
        break;
      case 'GARANTIE_MOBILISEE':
        mouvements = [
          { compteId: (await garantie()).id, sens: 'DEBIT', montant: m.montant },
          { compteId: (await groupe()).id, sens: 'CREDIT', montant: m.montant },
        ];
        break;
      case 'VERSEMENT_TOUR':
        mouvements = [
          { compteId: (await groupe()).id, sens: 'DEBIT', montant: m.montant },
          { compteId: (await epargne()).id, sens: 'CREDIT', montant: m.montant - frais },
        ];
        if (frais > 0) mouvements.push({ compteId: (await produits()).id, sens: 'CREDIT', montant: frais });
        break;
      case 'RESTITUTION_GARANTIE':
        mouvements = [
          { compteId: (await garantie()).id, sens: 'DEBIT', montant: m.montant },
          { compteId: (await epargne()).id, sens: 'CREDIT', montant: m.montant },
        ];
        break;
      case 'PENALITE':
        // Retenue sur la garantie, pour l'EMF (décision du 09/12/2026).
        mouvements = [
          { compteId: (await garantie()).id, sens: 'DEBIT', montant: m.montant },
          { compteId: (await produits()).id, sens: 'CREDIT', montant: m.montant },
        ];
        break;
    }
    if (frais >= m.montant && frais > 0) throw new ErreurRegistre('MONTANT_INVALIDE', 'Commission supérieure à la cagnotte.');
    // Déjà réglé par une AUTRE opération : on le dit clairement (le rejeu de la même référence, lui, est accepté).
    if (m.type === 'COTISATION' || m.type === 'GARANTIE_MOBILISEE' || m.type === 'VERSEMENT_TOUR') {
      const versement = m.type === 'VERSEMENT_TOUR';
      const deja = await c.query(
        `SELECT 1 FROM tontine_paiements tp JOIN operations o ON o.id = tp.operation_id
          WHERE tp.tontine_id = $1 AND tp.tour = $2 AND o.reference_unique <> $3
            AND ${versement ? `tp.type = 'VERSEMENT_TOUR'` : `tp.type IN ('COTISATION', 'GARANTIE_MOBILISEE') AND tp.membre_uid = $4`}`,
        versement ? [m.tontineId, m.tour, m.reference] : [m.tontineId, m.tour, m.reference, m.membreUid],
      );
      if (deja.rowCount) throw new ErreurRegistre('REGLE_REGISTRE', versement ? 'Ce tour a déjà été versé.' : 'Cette cotisation est déjà réglée.');
    }
    const res = await creerOperation(
      c,
      {
        reference: m.reference,
        emfId: m.emfId,
        type: TYPE_OPERATION[m.type],
        montant: m.montant,
        frais,
        canal: m.initiateur?.type === 'UTILISATEUR' ? 'APP' : 'SYSTEME',
        initiateur: m.initiateur ?? SYSTEME,
        contexte: { type: 'TONTINE', id: m.tontineId },
      },
      mouvements,
    );
    if (res.deja) return res;
    res.operation = (await comptabiliser(c, res.operation.id)).operation;
    try {
      await c.query(
        `INSERT INTO tontine_paiements (operation_id, tontine_id, type, tour, membre_uid, montant) VALUES ($1, $2, $3, $4, $5, $6)`,
        [res.operation.id, m.tontineId, m.type, m.tour, m.membreUid, m.type === 'VERSEMENT_TOUR' ? m.montant - frais : m.montant],
      );
    } catch (e) {
      const err = e as { code?: string };
      if (err.code === '23505') {
        throw new ErreurRegistre('REGLE_REGISTRE', m.type === 'VERSEMENT_TOUR' ? 'Ce tour a déjà été versé.' : 'Cette cotisation est déjà réglée.');
      }
      traduire(e);
    }
    return res;
  });
}

export interface PaiementTontine extends Paiement {
  operation_id: string;
}

/** Paiements d'une tontine, dans l'ordre, au format du moteur (date à Brazzaville). */
export async function paiementsTontine(pool: Pool, tontineId: string): Promise<PaiementTontine[]> {
  const r = await pool.query<{ operation_id: string; type: TypePaiement; tour: number | null; membre_uid: string; montant: number; cree_le: Date }>(
    `SELECT operation_id, type, tour, membre_uid, montant, cree_le FROM tontine_paiements WHERE tontine_id = $1 ORDER BY cree_le, operation_id`,
    [tontineId],
  );
  return r.rows.map((p) => ({
    operation_id: p.operation_id,
    type: p.type,
    tour: p.tour,
    membre_uid: p.membre_uid,
    montant: p.montant,
    date: dateBrazzaville(p.cree_le),
  }));
}

/** Soldes des deux comptes d'une tontine (0 s'ils ne sont pas encore ouverts). */
export async function soldesTontine(pool: Pool, emfId: string, tontineId: string): Promise<{ groupe: number; garanties: number }> {
  const r = await pool.query<{ type: string; solde: number }>(
    `SELECT type, solde FROM comptes WHERE emf_id = $1 AND titulaire_type = 'TONTINE' AND titulaire_id = $2`,
    [emfId, tontineId],
  );
  return {
    groupe: r.rows.find((x) => x.type === 'GROUPE_TONTINE')?.solde ?? 0,
    garanties: r.rows.find((x) => x.type === 'GARANTIE_TONTINE')?.solde ?? 0,
  };
}
