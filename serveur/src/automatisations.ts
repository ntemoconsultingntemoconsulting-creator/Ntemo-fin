/**
 * Automatisations métier sur le registre financier (étape 5 suite / 7) :
 * - ouverture automatique du compte d'épargne client lors de la validation du KYC ;
 * - exécution dans le registre des demandes approuvées par double validation.
 */
import { retirerCollecteVersEpargne } from './collectes.ts';
import { enTransaction, type Pool } from './base.ts';
import {
  comptabiliser,
  compteBanqueEmf,
  compteTechnique,
  creerOperation,
  demanderRetraitMobileMoney,
  ErreurRegistre,
  ouvrirCompte,
  type Compte,
  type Operateur,
} from './registre.ts';

/**
 * Ouvre le compte d'épargne d'un client dans PostgreSQL à la validation de son dossier KYC.
 * Idempotent : si le compte existe déjà pour (emfId, clientUid), renvoie le compte existant
 * en complétant éventuellement la référence core banking si elle manquait.
 */
export async function ouvrirCompteEpargneClient(
  pool: Pool,
  p: { emfId: string; clientUid: string; refCoreBanking?: string | null },
): Promise<{ compte: Compte; deja: boolean }> {
  const ref = p.refCoreBanking?.trim() || null;
  return enTransaction(pool, async (c) => {
    const existant = await c.query<Compte>(
      `SELECT * FROM comptes WHERE emf_id = $1 AND titulaire_id = $2 AND type = 'EPARGNE_CLIENT' FOR UPDATE`,
      [p.emfId, p.clientUid],
    );
    if (existant.rowCount) {
      let compte = existant.rows[0];
      if (!compte.ref_core_banking && ref) {
        compte = (
          await c.query<Compte>(`UPDATE comptes SET ref_core_banking = $2 WHERE id = $1 RETURNING *`, [compte.id, ref])
        ).rows[0];
      }
      return { compte, deja: true };
    }
    const compte = await ouvrirCompte(c, {
      emfId: p.emfId,
      type: 'EPARGNE_CLIENT',
      titulaireType: 'UTILISATEUR',
      titulaireId: p.clientUid,
      refCoreBanking: ref,
    });
    return { compte, deja: false };
  });
}

export interface DemandeValidationEntree {
  emf_id: string;
  type: 'RETRAIT_SEUIL' | 'RETRAIT_COLLECTE' | 'REAPPRO_MARCHAND';
  montant: number;
  objet: {
    client_uid?: string;
    operateur?: Operateur;
    numero_mobile_money?: string;
    collecte_id?: string;
    compte?: Operateur;
    /** Retrait de collecte demandé depuis l'application : payé sur l'épargne du trésorier. */
    beneficiaire_uid?: string;
    commission?: number;
    reference?: string;
  };
}

export interface ResultatExecutionValidation {
  statut: 'EXECUTE' | 'EN_ATTENTE_OPERATEUR';
  operation_id: string;
  deja: boolean;
}

/**
 * Exécute dans le registre financier une demande approuvée par double validation.
 * Idempotente via la référence unique `val-${validationId}`.
 */
export async function executerValidationApprouvee(
  pool: Pool,
  validationId: string,
  v: DemandeValidationEntree,
): Promise<ResultatExecutionValidation> {
  const reference = `val-${validationId}`;
  if (!Number.isSafeInteger(v.montant) || v.montant <= 0) {
    throw new ErreurRegistre('MONTANT_INVALIDE', 'Montant de validation invalide.');
  }

  if (v.type === 'REAPPRO_MARCHAND') {
    const operateur = v.objet.compte;
    if (operateur !== 'MTN' && operateur !== 'AIRTEL') {
      throw new ErreurRegistre('MONTANT_INVALIDE', 'Compte marchand MTN ou Airtel requis.');
    }
    return enTransaction(pool, async (c) => {
      const marchand = await compteTechnique(c, v.emf_id, operateur === 'MTN' ? 'MARCHAND_MTN' : 'MARCHAND_AIRTEL');
      const banque = await compteBanqueEmf(c, v.emf_id);
      const { operation, deja } = await creerOperation(
        c,
        {
          reference,
          emfId: v.emf_id,
          type: 'REAPPRO_MARCHAND',
          montant: v.montant,
          frais: 0,
          canal: 'WEB',
          initiateur: { type: 'SYSTEME', id: 'double-validation' },
          contexte: { type: 'VALIDATION', id: validationId },
        },
        [
          { compteId: marchand.id, sens: 'DEBIT', montant: v.montant },
          { compteId: banque.id, sens: 'CREDIT', montant: v.montant },
        ],
      );
      if (!deja) await comptabiliser(c, operation.id);
      return { statut: 'EXECUTE', operation_id: operation.id, deja };
    });
  }

  if (v.type === 'RETRAIT_SEUIL') {
    const { client_uid, operateur, numero_mobile_money } = v.objet;
    if (!client_uid || (operateur !== 'MTN' && operateur !== 'AIRTEL') || !numero_mobile_money) {
      throw new ErreurRegistre('COMPTE_INTROUVABLE', 'Informations client ou opérateur manquantes pour ce retrait.');
    }
    const compte = await pool.query<Compte>(
      `SELECT * FROM comptes WHERE emf_id = $1 AND titulaire_id = $2 AND type = 'EPARGNE_CLIENT'`,
      [v.emf_id, client_uid],
    );
    if (!compte.rowCount) {
      throw new ErreurRegistre('COMPTE_INTROUVABLE', `Compte d’épargne introuvable pour ${client_uid}.`);
    }
    const r = await demanderRetraitMobileMoney(pool, {
      reference,
      emfId: v.emf_id,
      compteClientId: compte.rows[0].id,
      operateur,
      numero: numero_mobile_money,
      montant: v.montant,
      frais: 0,
      initiateur: { type: 'UTILISATEUR', id: client_uid },
    });
    return { statut: 'EN_ATTENTE_OPERATEUR', operation_id: r.operation.id, deja: r.deja };
  }

  // RETRAIT_COLLECTE
  const collecteId = v.objet.collecte_id;
  if (!collecteId) {
    throw new ErreurRegistre('COMPTE_INTROUVABLE', 'Identifiant de collecte manquant.');
  }
  // Demandé depuis l'application (trésorier + validateur, puis l'EMF au-delà de son seuil) : payé
  // sur l'épargne du trésorier, avec la référence du retrait (pas de double paiement possible).
  if (v.objet.beneficiaire_uid && v.objet.reference) {
    const r = await retirerCollecteVersEpargne(pool, {
      reference: v.objet.reference,
      emfId: v.emf_id,
      collecteId,
      beneficiaireUid: v.objet.beneficiaire_uid,
      montant: v.montant,
      commission: Number(v.objet.commission ?? 0),
      initiateur: { type: 'SYSTEME', id: 'double-validation' },
    });
    return { statut: 'EXECUTE', operation_id: r.operation.id, deja: r.deja };
  }
  // Sinon (demande ancienne) : le compte de groupe est débité vers le compte d'attente.
  return enTransaction(pool, async (c) => {
    const g = await c.query<Compte>(
      `SELECT * FROM comptes WHERE emf_id = $1 AND type = 'GROUPE_COLLECTE' AND titulaire_id = $2 FOR UPDATE`,
      [v.emf_id, collecteId],
    );
    if (!g.rowCount) throw new ErreurRegistre('COMPTE_INTROUVABLE', `Compte de collecte ${collecteId} introuvable dans le registre.`);
    if (g.rows[0].solde < v.montant) throw new ErreurRegistre('SOLDE_INSUFFISANT', 'Solde de la collecte insuffisant.');
    const attente = await compteTechnique(c, v.emf_id, 'ATTENTE_RETRAIT');
    const { operation, deja } = await creerOperation(
      c,
      {
        reference,
        emfId: v.emf_id,
        type: 'RETRAIT_COLLECTE',
        montant: v.montant,
        frais: 0,
        canal: 'WEB',
        initiateur: { type: 'SYSTEME', id: 'double-validation' },
        contexte: { type: 'COLLECTE', id: collecteId },
      },
      [
        { compteId: g.rows[0].id, sens: 'DEBIT', montant: v.montant },
        { compteId: attente.id, sens: 'CREDIT', montant: v.montant },
      ],
    );
    if (!deja) await comptabiliser(c, operation.id);
    return { statut: 'EXECUTE', operation_id: operation.id, deja };
  });
}
