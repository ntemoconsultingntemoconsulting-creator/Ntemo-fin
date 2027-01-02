/**
 * Registre financier de NTÊMO Fin : opérations sur les comptes tenus par les EMF.
 * Les garanties essentielles sont imposées par la base (sql/001_registre.sql) ;
 * ce module enchaîne les étapes métier et traduit les refus de la base en erreurs claires.
 */
import { enTransaction, type Client, type Pool } from './base.ts';

// ---------------------------------------------------------------- Types

export type TypeCompte =
  | 'EPARGNE_CLIENT'
  | 'COFFRE'
  | 'GROUPE_TONTINE'
  | 'GARANTIE_TONTINE'
  | 'GROUPE_COLLECTE'
  | 'GROUPE_COMMUNAUTE'
  | 'ATTENTE_RETRAIT'
  | 'MARCHAND_MTN'
  | 'MARCHAND_AIRTEL'
  | 'BANQUE_EMF'
  | 'CAISSE_AGENT'
  | 'PRODUITS_EMF'
  | 'CHARGES_EMF';

export type TypeTitulaire = 'UTILISATEUR' | 'TONTINE' | 'COLLECTE' | 'COMMUNAUTE' | 'EMF' | 'AGENT';
export type Operateur = 'MTN' | 'AIRTEL';
export type Sens = 'DEBIT' | 'CREDIT';
export type StatutOperation = 'INITIEE' | 'EN_ATTENTE_OPERATEUR' | 'REUSSIE' | 'ECHOUEE' | 'ANNULEE';

export interface Compte {
  id: string;
  emf_id: string;
  type: TypeCompte;
  nature: 'ACTIF' | 'PASSIF' | 'PRODUIT' | 'CHARGE';
  titulaire_type: TypeTitulaire;
  titulaire_id: string;
  compte_parent_id: string | null;
  ref_core_banking: string | null;
  solde: number;
  statut: 'OUVERT' | 'GELE' | 'CLOTURE';
}

export interface Operation {
  id: string;
  reference_unique: string;
  emf_id: string;
  type: string;
  statut: StatutOperation;
  montant: number;
  frais: number;
  operateur: Operateur | null;
  ref_operateur: string | null;
  operation_parente_id: string | null;
  motif_echec: string | null;
}

export interface Mouvement {
  compteId: string;
  sens: Sens;
  montant: number;
}

export interface Initiateur {
  type: 'UTILISATEUR' | 'PERSONNEL' | 'AGENT' | 'SYSTEME';
  id: string;
}

export type CodeErreur =
  | 'SOLDE_INSUFFISANT'
  | 'CONFLIT_IDEMPOTENCE'
  | 'DESEQUILIBRE'
  | 'MONTANT_INVALIDE'
  | 'COMPTE_INTROUVABLE'
  | 'COMPTE_INVALIDE'
  | 'OPERATION_INTROUVABLE'
  | 'OPERATION_TERMINEE'
  | 'PLAFOND_DEPASSE'
  | 'REGLE_REGISTRE';

export class ErreurRegistre extends Error {
  readonly code: CodeErreur;
  constructor(code: CodeErreur, message: string) {
    super(message);
    this.code = code;
    this.name = 'ErreurRegistre';
  }
}

/** Traduit un refus de PostgreSQL en erreur métier lisible. */
export function traduire(e: unknown): never {
  const err = e as { code?: string; constraint?: string; message?: string };
  if (err.code === '23514' && err.constraint === 'solde_non_negatif') {
    throw new ErreurRegistre('SOLDE_INSUFFISANT', 'Solde insuffisant pour cette opération.');
  }
  if (err.code === 'P0001' && err.message?.startsWith('REGISTRE:')) {
    throw new ErreurRegistre('REGLE_REGISTRE', err.message.slice('REGISTRE: '.length));
  }
  throw e;
}

const entierPositif = (n: number) => Number.isSafeInteger(n) && n > 0;

// ---------------------------------------------------------------- Comptes

export async function ouvrirCompte(
  c: Client,
  p: {
    emfId: string;
    type: TypeCompte;
    titulaireType: TypeTitulaire;
    titulaireId: string;
    refCoreBanking?: string | null;
    compteParentId?: string | null;
  },
): Promise<Compte> {
  try {
    const r = await c.query<Compte>(
      `INSERT INTO comptes (emf_id, type, titulaire_type, titulaire_id, ref_core_banking, compte_parent_id)
       VALUES ($1, $2, $3, $4, $5, $6) RETURNING *`,
      [p.emfId, p.type, p.titulaireType, p.titulaireId, p.refCoreBanking ?? null, p.compteParentId ?? null],
    );
    return r.rows[0];
  } catch (e) {
    traduire(e);
  }
}

/** Compte technique unique par EMF (marchand MTN/Airtel, produits, charges, attente des retraits) : créé au besoin. */
export async function compteTechnique(
  c: Client,
  emfId: string,
  type: 'MARCHAND_MTN' | 'MARCHAND_AIRTEL' | 'PRODUITS_EMF' | 'CHARGES_EMF' | 'ATTENTE_RETRAIT',
): Promise<Compte> {
  await c.query(
    `INSERT INTO comptes (emf_id, type, titulaire_type, titulaire_id) VALUES ($1, $2, 'EMF', $1)
     ON CONFLICT (emf_id, type) WHERE type IN ('MARCHAND_MTN', 'MARCHAND_AIRTEL', 'PRODUITS_EMF', 'CHARGES_EMF', 'ATTENTE_RETRAIT')
     DO NOTHING`,
    [emfId, type],
  );
  const r = await c.query<Compte>('SELECT * FROM comptes WHERE emf_id = $1 AND type = $2', [emfId, type]);
  return r.rows[0];
}

export async function lireCompte(c: Client | Pool, id: string): Promise<Compte> {
  const r = await c.query<Compte>('SELECT * FROM comptes WHERE id = $1', [id]);
  if (!r.rowCount) throw new ErreurRegistre('COMPTE_INTROUVABLE', `Compte ${id} introuvable.`);
  return r.rows[0];
}

// ---------------------------------------------------------------- Cycle d'une opération

/**
 * Crée une opération et ce qu'elle écrira si elle réussit. Idempotent : rejouer la même
 * `reference` renvoie l'opération existante (deja = true) sans rien créer, à condition
 * que la demande soit identique ; sinon CONFLIT_IDEMPOTENCE.
 */
export async function creerOperation(
  c: Client,
  p: {
    reference: string;
    emfId: string;
    type: string;
    montant: number;
    frais?: number;
    canal: 'APP' | 'WEB' | 'AGENT' | 'USSD' | 'SYSTEME';
    initiateur: Initiateur;
    operateur?: Operateur | null;
    numero?: string | null;
    contexte?: { type: string; id: string } | null;
    parenteId?: string | null;
  },
  mouvements: Mouvement[],
): Promise<{ operation: Operation; deja: boolean }> {
  if (!entierPositif(p.montant)) throw new ErreurRegistre('MONTANT_INVALIDE', 'Le montant doit être un entier positif (FCFA).');
  const frais = p.frais ?? 0;
  if (!Number.isSafeInteger(frais) || frais < 0) throw new ErreurRegistre('MONTANT_INVALIDE', 'Frais invalides.');
  if (mouvements.length < 2 || mouvements.some((m) => !entierPositif(m.montant))) {
    throw new ErreurRegistre('DESEQUILIBRE', 'Une opération comporte au moins deux mouvements de montant positif.');
  }
  const debits = mouvements.filter((m) => m.sens === 'DEBIT').reduce((s, m) => s + m.montant, 0);
  const credits = mouvements.filter((m) => m.sens === 'CREDIT').reduce((s, m) => s + m.montant, 0);
  if (debits !== credits) throw new ErreurRegistre('DESEQUILIBRE', `Opération déséquilibrée (débits ${debits}, crédits ${credits}).`);

  try {
    const r = await c.query<Operation>(
      `INSERT INTO operations (reference_unique, emf_id, type, montant, frais, canal, initiateur_type, initiateur_id,
                               operateur, numero_mobile_money, contexte_type, contexte_id, operation_parente_id)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)
       ON CONFLICT (reference_unique) DO NOTHING RETURNING *`,
      [
        p.reference, p.emfId, p.type, p.montant, frais, p.canal, p.initiateur.type, p.initiateur.id,
        p.operateur ?? null, p.numero ?? null, p.contexte?.type ?? null, p.contexte?.id ?? null, p.parenteId ?? null,
      ],
    );
    if (!r.rowCount) {
      const existante = (await c.query<Operation>('SELECT * FROM operations WHERE reference_unique = $1', [p.reference])).rows[0];
      if (existante.type !== p.type || existante.montant !== p.montant || existante.emf_id !== p.emfId || existante.frais !== frais) {
        throw new ErreurRegistre('CONFLIT_IDEMPOTENCE', `La référence ${p.reference} est déjà utilisée pour une autre opération.`);
      }
      return { operation: existante, deja: true };
    }
    const op = r.rows[0];
    for (const [i, m] of mouvements.entries()) {
      await c.query('INSERT INTO mouvements_prevus (operation_id, rang, compte_id, sens, montant) VALUES ($1, $2, $3, $4, $5)', [
        op.id, i, m.compteId, m.sens, m.montant,
      ]);
    }
    return { operation: op, deja: false };
  } catch (e) {
    if (e instanceof ErreurRegistre) throw e;
    traduire(e);
  }
}

async function verrouillerOperation(c: Client, id: string): Promise<Operation> {
  const r = await c.query<Operation>('SELECT * FROM operations WHERE id = $1 FOR UPDATE', [id]);
  if (!r.rowCount) throw new ErreurRegistre('OPERATION_INTROUVABLE', `Opération ${id} introuvable.`);
  return r.rows[0];
}

export async function mettreEnAttente(c: Client, id: string): Promise<Operation> {
  const op = await verrouillerOperation(c, id);
  if (op.statut === 'EN_ATTENTE_OPERATEUR') return op;
  if (op.statut !== 'INITIEE') throw new ErreurRegistre('OPERATION_TERMINEE', `Opération déjà ${op.statut}.`);
  return (await c.query<Operation>(`UPDATE operations SET statut = 'EN_ATTENTE_OPERATEUR' WHERE id = $1 RETURNING *`, [id])).rows[0];
}

/**
 * Passe l'opération à RÉUSSIE et écrit ses mouvements prévus. Idempotent : une opération déjà
 * réussie n'est pas comptabilisée deux fois. Les comptes sont verrouillés dans un ordre fixe
 * pour éviter les interblocages entre opérations simultanées.
 */
export async function comptabiliser(c: Client, id: string, refOperateur?: string): Promise<{ operation: Operation; deja: boolean }> {
  const op = await verrouillerOperation(c, id);
  if (op.statut === 'REUSSIE') return { operation: op, deja: true };
  if (op.statut === 'ECHOUEE' || op.statut === 'ANNULEE') throw new ErreurRegistre('OPERATION_TERMINEE', `Opération déjà ${op.statut}.`);
  try {
    await c.query(
      // FOR NO KEY UPDATE : le verrou que prend la mise à jour du solde. Il sérialise les opérations
      // sur un même compte sans entrer en conflit avec les références (clés étrangères) vers ce compte.
      `SELECT 1 FROM comptes WHERE id IN (SELECT compte_id FROM mouvements_prevus WHERE operation_id = $1) ORDER BY id FOR NO KEY UPDATE`,
      [id],
    );
    await c.query(
      `INSERT INTO ecritures (operation_id, compte_id, sens, montant, solde_apres)
       SELECT operation_id, compte_id, sens, montant, 0 FROM mouvements_prevus WHERE operation_id = $1 ORDER BY rang`,
      [id],
    );
    const r = await c.query<Operation>(
      `UPDATE operations SET statut = 'REUSSIE', ref_operateur = coalesce(ref_operateur, $2) WHERE id = $1 RETURNING *`,
      [id, refOperateur ?? null],
    );
    return { operation: r.rows[0], deja: false };
  } catch (e) {
    traduire(e);
  }
}

export async function echouer(c: Client, id: string, motif: string, statut: 'ECHOUEE' | 'ANNULEE' = 'ECHOUEE'): Promise<Operation> {
  const op = await verrouillerOperation(c, id);
  if (op.statut === statut) return op;
  if (op.statut === 'REUSSIE' || op.statut === 'ECHOUEE' || op.statut === 'ANNULEE') {
    throw new ErreurRegistre('OPERATION_TERMINEE', `Opération déjà ${op.statut}.`);
  }
  return (await c.query<Operation>('UPDATE operations SET statut = $2, motif_echec = $3 WHERE id = $1 RETURNING *', [id, statut, motif]))
    .rows[0];
}

// ---------------------------------------------------------------- Opérations métier

export async function compteDuClient(c: Client, emfId: string, compteId: string, types: TypeCompte[] = ['EPARGNE_CLIENT']): Promise<Compte> {
  const cpt = await lireCompte(c, compteId);
  if (cpt.emf_id !== emfId || !types.includes(cpt.type)) {
    throw new ErreurRegistre('COMPTE_INVALIDE', `Le compte ${compteId} n'est pas un compte ${types.join('/')} de l'EMF ${emfId}.`);
  }
  return cpt;
}

/**
 * Dépôt mobile money [CPT-02] : l'opération est créée puis mise en attente de l'opérateur.
 * AUCUN crédit n'est fait ici : il n'interviendra qu'à la confirmation signée (traiterConfirmation).
 * `frais` = frais facturés au client, retenus sur le montant déposé.
 */
export async function demanderDepotMobileMoney(
  pool: Pool,
  p: {
    reference: string; emfId: string; operateur: Operateur; numero: string; compteClientId: string; montant: number; frais: number; initiateur: Initiateur;
    /** Plafonds du niveau KYC : contrôlés quand ils sont fournis (demande du client depuis l'application). */
    plafonds?: PlafondsDepot | null;
  },
): Promise<{ operation: Operation; deja: boolean }> {
  if (!(p.frais >= 0 && p.frais < p.montant)) throw new ErreurRegistre('MONTANT_INVALIDE', 'Les frais doivent être inférieurs au montant.');
  return enTransaction(pool, async (c) => {
    await compteDuClient(c, p.emfId, p.compteClientId);
    if (p.plafonds !== undefined) {
      const verrouille = await verrouillerPourDemande(c, p.compteClientId, p.reference);
      if (verrouille) {
        if (!p.plafonds) throw new ErreurRegistre('PLAFOND_DEPASSE', 'Aucun plafond défini pour votre niveau : opération impossible.');
        await controlerPlafondsDepot(c, verrouille, p.montant - p.frais, p.montant, p.plafonds);
      }
    }
    const marchand = await compteTechnique(c, p.emfId, p.operateur === 'MTN' ? 'MARCHAND_MTN' : 'MARCHAND_AIRTEL');
    const produits = await compteTechnique(c, p.emfId, 'PRODUITS_EMF');
    const mouvements: Mouvement[] = [
      { compteId: marchand.id, sens: 'DEBIT', montant: p.montant },
      { compteId: p.compteClientId, sens: 'CREDIT', montant: p.montant - p.frais },
    ];
    if (p.frais > 0) mouvements.push({ compteId: produits.id, sens: 'CREDIT', montant: p.frais });
    const res = await creerOperation(
      c,
      { reference: p.reference, emfId: p.emfId, type: 'DEPOT_MM', montant: p.montant, frais: p.frais, canal: 'APP', initiateur: p.initiateur, operateur: p.operateur, numero: p.numero },
      mouvements,
    );
    if (!res.deja) res.operation = await mettreEnAttente(c, res.operation.id);
    return res;
  });
}

/**
 * Retrait mobile money [CPT-03] en deux temps, dans une même transaction :
 * 1. RÉSERVATION immédiate : le montant + les frais quittent le compte du client vers un compte
 *    d'attente. Le client ne peut donc pas dépenser deux fois le même argent pendant que
 *    l'opérateur traite le paiement (refus immédiat si le solde est insuffisant).
 * 2. RETRAIT en attente de l'opérateur : à la confirmation, l'attente est soldée vers le compte
 *    marchand (et les frais vers les produits) ; en cas d'échec, la réservation est libérée.
 */
export async function demanderRetraitMobileMoney(
  pool: Pool,
  p: {
    reference: string; emfId: string; operateur: Operateur; numero: string; compteClientId: string; montant: number; frais: number; initiateur: Initiateur;
    /** Plafonds du niveau KYC : contrôlés quand ils sont fournis (demande du client depuis l'application). */
    plafonds?: PlafondsDepot | null;
  },
): Promise<{ operation: Operation; deja: boolean }> {
  if (!Number.isSafeInteger(p.frais) || p.frais < 0) throw new ErreurRegistre('MONTANT_INVALIDE', 'Frais invalides.');
  return enTransaction(pool, async (c) => {
    await compteDuClient(c, p.emfId, p.compteClientId);
    if (p.plafonds !== undefined) {
      const verrouille = await verrouillerPourDemande(c, p.compteClientId, p.reference);
      if (verrouille) {
        if (!p.plafonds) throw new ErreurRegistre('PLAFOND_DEPASSE', 'Aucun plafond défini pour votre niveau : opération impossible.');
        await controlerPlafondsRetrait(c, verrouille, p.montant, p.plafonds);
      }
    }
    const attente = await compteTechnique(c, p.emfId, 'ATTENTE_RETRAIT');
    const marchand = await compteTechnique(c, p.emfId, p.operateur === 'MTN' ? 'MARCHAND_MTN' : 'MARCHAND_AIRTEL');
    const produits = await compteTechnique(c, p.emfId, 'PRODUITS_EMF');
    const total = p.montant + p.frais;

    const reservation = await creerOperation(
      c,
      { reference: `${p.reference}:reservation`, emfId: p.emfId, type: 'RESERVATION_RETRAIT', montant: total, canal: 'SYSTEME', initiateur: p.initiateur },
      [
        { compteId: p.compteClientId, sens: 'DEBIT', montant: total },
        { compteId: attente.id, sens: 'CREDIT', montant: total },
      ],
    );
    if (!reservation.deja) await comptabiliser(c, reservation.operation.id);

    const mouvements: Mouvement[] = [
      { compteId: attente.id, sens: 'DEBIT', montant: total },
      { compteId: marchand.id, sens: 'CREDIT', montant: p.montant },
    ];
    if (p.frais > 0) mouvements.push({ compteId: produits.id, sens: 'CREDIT', montant: p.frais });
    const retrait = await creerOperation(
      c,
      {
        reference: p.reference, emfId: p.emfId, type: 'RETRAIT_MM', montant: p.montant, frais: p.frais, canal: 'APP',
        initiateur: p.initiateur, operateur: p.operateur, numero: p.numero, parenteId: reservation.operation.id,
      },
      mouvements,
    );
    if (!retrait.deja) retrait.operation = await mettreEnAttente(c, retrait.operation.id);
    return retrait;
  });
}

/**
 * Verrouille le compte du client pour contrôler ses plafonds, sauf si la demande est un rejeu
 * (même référence) : le rejeu renvoie l'opération existante sans nouveau contrôle. Refuse un compte gelé.
 */
async function verrouillerPourDemande(c: Client, compteId: string, reference: string): Promise<Compte | null> {
  const verrouille = (await c.query<Compte>('SELECT * FROM comptes WHERE id = $1 FOR UPDATE', [compteId])).rows[0];
  if (verrouille.statut !== 'OUVERT') throw new ErreurRegistre('COMPTE_INVALIDE', 'Ce compte est gelé ou clôturé.');
  const rejeu = await c.query('SELECT 1 FROM operations WHERE reference_unique = $1', [reference]);
  return rejeu.rowCount ? null : verrouille;
}

async function libererReservation(c: Client, retrait: Operation): Promise<void> {
  const reservation = (await c.query<Operation>('SELECT * FROM operations WHERE id = $1', [retrait.operation_parente_id])).rows[0];
  const mvts = await c.query<{ compte_id: string; sens: Sens; montant: number }>(
    'SELECT compte_id, sens, montant FROM mouvements_prevus WHERE operation_id = $1 ORDER BY rang',
    [reservation.id],
  );
  // Écriture inverse de la réservation.
  const inverse: Mouvement[] = mvts.rows.map((m) => ({ compteId: m.compte_id, sens: m.sens === 'DEBIT' ? 'CREDIT' : 'DEBIT', montant: m.montant }));
  const lib = await creerOperation(
    c,
    { reference: `${retrait.reference_unique}:liberation`, emfId: retrait.emf_id, type: 'LIBERATION_RESERVATION', montant: reservation.montant, canal: 'SYSTEME', initiateur: { type: 'SYSTEME', id: 'registre' }, parenteId: retrait.id },
    inverse,
  );
  if (!lib.deja) await comptabiliser(c, lib.operation.id);
}

export type ResultatConfirmation =
  | 'CREDITE'
  | 'PAYE'
  | 'ECHEC_ENREGISTRE'
  | 'DEJA_TRAITE'
  | 'DEJA_TERMINEE'
  | 'SIGNATURE_INVALIDE'
  | 'OPERATION_INCONNUE'
  | 'OPERATEUR_INCOHERENT'
  | 'MONTANT_DIFFERENT';

/**
 * Confirmation reçue d'un opérateur [SFD-01, SFD-02, RG-02].
 * - Signature invalide : enregistrée pour enquête, aucun effet.
 * - Même confirmation reçue deux fois (ou en même temps) : traitée une seule fois.
 * - Montant ou opérateur incohérent : aucun effet, à examiner (alerte).
 * - Succès : dépôt crédité / retrait finalisé. Échec : opération échouée, réservation libérée.
 */
export async function traiterConfirmation(
  pool: Pool,
  p: {
    operateur: Operateur;
    refExterne: string;
    operationId: string;
    statut: 'SUCCES' | 'ECHEC';
    montant: number;
    signatureValide: boolean;
    payload: unknown;
    motif?: string;
  },
): Promise<ResultatConfirmation> {
  try {
    return await enTransaction(pool, async (c) => {
      let resultat: ResultatConfirmation;
      let operationId: string | null = null;
      const op = p.signatureValide
        ? (await c.query<Operation>('SELECT * FROM operations WHERE id::text = $1 FOR UPDATE', [p.operationId])).rows[0]
        : undefined;

      if (!p.signatureValide) resultat = 'SIGNATURE_INVALIDE';
      else if (!op) resultat = 'OPERATION_INCONNUE';
      else {
        operationId = op.id;
        if (op.operateur !== p.operateur) resultat = 'OPERATEUR_INCOHERENT';
        else if (op.montant !== p.montant) resultat = 'MONTANT_DIFFERENT';
        else if (op.statut === 'REUSSIE' || op.statut === 'ECHOUEE' || op.statut === 'ANNULEE') resultat = 'DEJA_TERMINEE';
        else if (p.statut === 'SUCCES') {
          await comptabiliser(c, op.id, p.refExterne);
          resultat = op.type === 'RETRAIT_MM' ? 'PAYE' : 'CREDITE';
        } else {
          const echouee = await echouer(c, op.id, p.motif ?? 'Refusé par l’opérateur');
          if (echouee.type === 'RETRAIT_MM') await libererReservation(c, echouee);
          resultat = 'ECHEC_ENREGISTRE';
        }
      }

      // Enregistrée en dernier : si la même confirmation (valide) arrive en parallèle, l'une des deux
      // transactions échoue sur l'unicité (operateur, ref_externe) et TOUT son travail est annulé.
      await c.query(
        `INSERT INTO callbacks_operateur (operateur, ref_externe, operation_id, statut_operateur, montant, signature_valide, payload, resultat)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
        [p.operateur, p.refExterne, operationId, p.statut, p.montant, p.signatureValide, JSON.stringify(p.payload ?? {}), resultat],
      );
      return resultat;
    });
  } catch (e) {
    const err = e as { code?: string; constraint?: string };
    if (err.code === '23505' && err.constraint === 'callbacks_uniques') return 'DEJA_TRAITE';
    throw e;
  }
}

/** Virement interne immédiat entre deux comptes passifs d'un même client (ex. alimentation d'un coffre) [COF-02]. */
export async function alimenterCoffre(
  pool: Pool,
  p: { reference: string; emfId: string; compteClientId: string; coffreId: string; montant: number; initiateur: Initiateur },
): Promise<{ operation: Operation; deja: boolean }> {
  return enTransaction(pool, async (c) => {
    await compteDuClient(c, p.emfId, p.compteClientId);
    const coffre = await compteDuClient(c, p.emfId, p.coffreId, ['COFFRE']);
    if (coffre.compte_parent_id !== p.compteClientId) throw new ErreurRegistre('COMPTE_INVALIDE', 'Ce coffre n’appartient pas à ce compte.');
    const res = await creerOperation(
      c,
      { reference: p.reference, emfId: p.emfId, type: 'ALIMENTATION_COFFRE', montant: p.montant, canal: 'APP', initiateur: p.initiateur, contexte: { type: 'COFFRE', id: p.coffreId } },
      [
        { compteId: p.compteClientId, sens: 'DEBIT', montant: p.montant },
        { compteId: p.coffreId, sens: 'CREDIT', montant: p.montant },
      ],
    );
    if (!res.deja) res.operation = (await comptabiliser(c, res.operation.id)).operation;
    return res;
  });
}

/** Compte banque / caisse principale de l'EMF, créé au besoin. */
export async function compteBanqueEmf(c: Client, emfId: string): Promise<Compte> {
  const existant = await c.query<Compte>(
    `SELECT * FROM comptes WHERE emf_id = $1 AND type = 'BANQUE_EMF' ORDER BY ouvert_le LIMIT 1`,
    [emfId],
  );
  if (existant.rowCount) return existant.rows[0];
  return ouvrirCompte(c, { emfId, type: 'BANQUE_EMF', titulaireType: 'EMF', titulaireId: emfId });
}

/** Compte d'une collecte dans le registre de l'EMF, créé au besoin. */
export async function compteCollecte(c: Client, emfId: string, collecteId: string): Promise<Compte> {
  const existant = await c.query<Compte>(
    `SELECT * FROM comptes WHERE emf_id = $1 AND type = 'GROUPE_COLLECTE' AND titulaire_id = $2 FOR UPDATE`,
    [emfId, collecteId],
  );
  if (existant.rowCount) return existant.rows[0];
  return ouvrirCompte(c, { emfId, type: 'GROUPE_COLLECTE', titulaireType: 'COLLECTE', titulaireId: collecteId });
}

/** Plafonds du niveau KYC du client (emf/{code}/plafonds_kyc), appliqués à un dépôt [KYC-07]. */
export interface PlafondsDepot {
  niveau: number;
  solde_max: number;
  depot_max_operation: number;
  /** Absent des anciens appels (dépôt au guichet) ; obligatoire pour contrôler un retrait. */
  retrait_max_operation?: number;
  cumul_max_jour: number;
  cumul_max_mois: number;
  nb_operations_max_jour: number;
}

const fcfa = (n: number) => `${n.toLocaleString('fr-FR').replace(/\u202f|\u00a0/g, ' ')} FCFA`;

/**
 * Vérifie un dépôt contre les plafonds du client. À appeler dans la transaction, après avoir
 * verrouillé le compte : deux dépôts simultanés ne peuvent pas dépasser ensemble le plafond.
 * Cumuls comptés sur les opérations du compte non échouées, en heure de Brazzaville.
 */
/** Nombre d'opérations du jour et cumuls du jour et du mois d'un compte (opérations non échouées, heure de Brazzaville). */
async function cumulsDuCompte(c: Client, compteId: string): Promise<{ nbJour: number; cumulJour: number; cumulMois: number }> {
  const r = await c.query<{ nb_jour: string; cumul_jour: string; cumul_mois: string }>(
    `WITH bornes AS (
       SELECT date_trunc('day', now() AT TIME ZONE 'Africa/Brazzaville') AT TIME ZONE 'Africa/Brazzaville' AS jour,
              date_trunc('month', now() AT TIME ZONE 'Africa/Brazzaville') AT TIME ZONE 'Africa/Brazzaville' AS mois
     ), ops AS (
       SELECT DISTINCT o.id, o.montant, o.initiee_le
         FROM operations o JOIN mouvements_prevus m ON m.operation_id = o.id
        WHERE m.compte_id = $1 AND o.statut NOT IN ('ECHOUEE', 'ANNULEE')
          AND o.type NOT IN ('LIBERATION_RESERVATION')
          AND o.initiee_le >= (SELECT mois FROM bornes)
     )
     SELECT count(*) FILTER (WHERE initiee_le >= (SELECT jour FROM bornes)) AS nb_jour,
            coalesce(sum(montant) FILTER (WHERE initiee_le >= (SELECT jour FROM bornes)), 0) AS cumul_jour,
            coalesce(sum(montant), 0) AS cumul_mois
       FROM ops`,
    [compteId],
  );
  const x = r.rows[0];
  return { nbJour: Number(x.nb_jour), cumulJour: Number(x.cumul_jour), cumulMois: Number(x.cumul_mois) };
}

/**
 * Vérifie un dépôt contre les plafonds du client. À appeler dans la transaction, après avoir
 * verrouillé le compte : deux dépôts simultanés ne peuvent pas dépasser ensemble le plafond.
 */
export async function controlerPlafondsDepot(c: Client, compte: Compte, credit: number, montant: number, pl: PlafondsDepot): Promise<void> {
  const refus = (m: string) => {
    throw new ErreurRegistre('PLAFOND_DEPASSE', `${m} (plafonds du niveau ${pl.niveau}).`);
  };
  if (montant > pl.depot_max_operation) refus(`Le dépôt dépasse le maximum par opération de ${fcfa(pl.depot_max_operation)}`);
  if (Number(compte.solde) + credit > pl.solde_max) refus(`Le solde du client dépasserait ${fcfa(pl.solde_max)}`);
  await controlerCumuls(c, compte.id, montant, pl, refus);
}

/** Vérifie un retrait contre les plafonds du client (même verrou que pour un dépôt). */
export async function controlerPlafondsRetrait(c: Client, compte: Compte, montant: number, pl: PlafondsDepot): Promise<void> {
  const refus = (m: string) => {
    throw new ErreurRegistre('PLAFOND_DEPASSE', `${m} (plafonds du niveau ${pl.niveau}).`);
  };
  if (typeof pl.retrait_max_operation !== 'number') refus('Aucun maximum de retrait défini');
  if (montant > pl.retrait_max_operation!) refus(`Le retrait dépasse le maximum par opération de ${fcfa(pl.retrait_max_operation!)}`);
  await controlerCumuls(c, compte.id, montant, pl, refus);
}

async function controlerCumuls(c: Client, compteId: string, montant: number, pl: PlafondsDepot, refus: (m: string) => never): Promise<void> {
  const { nbJour, cumulJour, cumulMois } = await cumulsDuCompte(c, compteId);
  if (nbJour + 1 > pl.nb_operations_max_jour) refus(`${pl.nb_operations_max_jour} opérations par jour au maximum`);
  if (cumulJour + montant > pl.cumul_max_jour) refus(`Le cumul du jour dépasserait ${fcfa(pl.cumul_max_jour)}`);
  if (cumulMois + montant > pl.cumul_max_mois) refus(`Le cumul du mois dépasserait ${fcfa(pl.cumul_max_mois)}`);
}

/**
 * Dépôt en espèces enregistré au guichet de l'EMF [EMF-02, LBC].
 * Les espèces ayant été encaissées physiquement, l'écriture est comptabilisée immédiatement
 * au débit de BANQUE_EMF et au crédit du compte d'épargne client.
 */
export async function deposerEspecesGuichet(
  pool: Pool,
  p: {
    reference: string;
    emfId: string;
    compteClientId: string;
    montant: number;
    frais?: number;
    initiateur: Initiateur;
    note?: string;
    /** Plafonds du niveau KYC du client : obligatoires pour un dépôt de guichet. */
    plafonds: PlafondsDepot | null;
  },
): Promise<{ operation: Operation; deja: boolean }> {
  const frais = p.frais ?? 0;
  if (!Number.isSafeInteger(p.montant) || p.montant <= 0) {
    throw new ErreurRegistre('MONTANT_INVALIDE', 'Le montant du dépôt doit être un entier positif.');
  }
  if (!Number.isSafeInteger(frais) || frais < 0 || frais >= p.montant) {
    throw new ErreurRegistre('MONTANT_INVALIDE', 'Les frais doivent être positifs ou nuls et inférieurs au montant.');
  }
  const note = p.note?.trim().slice(0, 120) || null;
  return enTransaction(pool, async (c) => {
    const client = await compteDuClient(c, p.emfId, p.compteClientId);
    if (client.statut !== 'OUVERT') throw new ErreurRegistre('COMPTE_INVALIDE', 'Le compte du client est gelé ou clôturé.');
    const rejeu = await c.query('SELECT 1 FROM operations WHERE reference_unique = $1', [p.reference]);
    if (!rejeu.rowCount) {
      if (!p.plafonds) throw new ErreurRegistre('PLAFOND_DEPASSE', 'Aucun plafond défini pour le niveau du client : opération impossible.');
      // Verrou du compte : les dépôts simultanés d'un même client passent l'un après l'autre.
      const verrouille = (await c.query<Compte>('SELECT * FROM comptes WHERE id = $1 FOR UPDATE', [client.id])).rows[0];
      await controlerPlafondsDepot(c, verrouille, p.montant - frais, p.montant, p.plafonds);
    }
    const banque = await compteBanqueEmf(c, p.emfId);
    const mouvements: Mouvement[] = [
      { compteId: banque.id, sens: 'DEBIT', montant: p.montant },
      { compteId: p.compteClientId, sens: 'CREDIT', montant: p.montant - frais },
    ];
    if (frais > 0) {
      const produits = await compteTechnique(c, p.emfId, 'PRODUITS_EMF');
      mouvements.push({ compteId: produits.id, sens: 'CREDIT', montant: frais });
    }
    const res = await creerOperation(
      c,
      {
        reference: p.reference,
        emfId: p.emfId,
        type: 'DEPOT_ESPECES',
        montant: p.montant,
        frais,
        canal: 'WEB',
        initiateur: p.initiateur,
        contexte: note ? { type: 'GUICHET', id: note } : undefined,
      },
      mouvements,
    );
    if (!res.deja) res.operation = (await comptabiliser(c, res.operation.id)).operation;
    return res;
  });
}

/**
 * Contribution à une collecte via Mobile Money [COT-02, RG-02] :
 * crée un DEPOT_MM en attente de confirmation signée sur le compte GROUPE_COLLECTE.
 */
export async function demanderContributionCollecteMobileMoney(
  pool: Pool,
  p: {
    reference: string;
    emfId: string;
    collecteId: string;
    operateur: Operateur;
    numero: string;
    montant: number;
    frais?: number;
    initiateur: Initiateur;
  },
): Promise<{ operation: Operation; deja: boolean }> {
  const frais = p.frais ?? 0;
  if (!Number.isSafeInteger(p.montant) || p.montant <= 0) {
    throw new ErreurRegistre('MONTANT_INVALIDE', 'Le montant de la contribution doit être un entier positif.');
  }
  if (!Number.isSafeInteger(frais) || frais < 0 || frais >= p.montant) {
    throw new ErreurRegistre('MONTANT_INVALIDE', 'Frais invalides.');
  }
  return enTransaction(pool, async (c) => {
    const collecte = await compteCollecte(c, p.emfId, p.collecteId);
    const marchand = await compteTechnique(c, p.emfId, p.operateur === 'MTN' ? 'MARCHAND_MTN' : 'MARCHAND_AIRTEL');
    const mouvements: Mouvement[] = [
      { compteId: marchand.id, sens: 'DEBIT', montant: p.montant },
      { compteId: collecte.id, sens: 'CREDIT', montant: p.montant - frais },
    ];
    if (frais > 0) {
      const produits = await compteTechnique(c, p.emfId, 'PRODUITS_EMF');
      mouvements.push({ compteId: produits.id, sens: 'CREDIT', montant: frais });
    }
    const res = await creerOperation(
      c,
      {
        reference: p.reference,
        emfId: p.emfId,
        type: 'DEPOT_MM',
        montant: p.montant,
        frais,
        canal: 'WEB',
        initiateur: p.initiateur,
        operateur: p.operateur,
        numero: p.numero,
        contexte: { type: 'COLLECTE', id: p.collecteId },
      },
      mouvements,
    );
    if (!res.deja) res.operation = await mettreEnAttente(c, res.operation.id);
    return res;
  });
}

/** Contribution immédiate à une collecte par débit du compte d'épargne d'un client NTÊMO [COT-02]. */
export async function contribuerCollecteDepuisEpargne(
  pool: Pool,
  p: {
    reference: string;
    emfId: string;
    collecteId: string;
    compteClientId: string;
    montant: number;
    initiateur: Initiateur;
    canal?: 'APP' | 'WEB';
  },
): Promise<{ operation: Operation; deja: boolean }> {
  if (!Number.isSafeInteger(p.montant) || p.montant <= 0) {
    throw new ErreurRegistre('MONTANT_INVALIDE', 'Le montant de la contribution doit être un entier positif.');
  }
  return enTransaction(pool, async (c) => {
    await compteDuClient(c, p.emfId, p.compteClientId);
    const collecte = await compteCollecte(c, p.emfId, p.collecteId);
    const res = await creerOperation(
      c,
      {
        reference: p.reference,
        emfId: p.emfId,
        type: 'CONTRIBUTION_COLLECTE',
        montant: p.montant,
        canal: p.canal ?? 'WEB',
        initiateur: p.initiateur,
        contexte: { type: 'COLLECTE', id: p.collecteId },
      },
      [
        { compteId: p.compteClientId, sens: 'DEBIT', montant: p.montant },
        { compteId: collecte.id, sens: 'CREDIT', montant: p.montant },
      ],
    );
    if (!res.deja) res.operation = (await comptabiliser(c, res.operation.id)).operation;
    return res;
  });
}

// ---------------------------------------------------------------- Lectures

export interface LigneReleve {
  id: number;
  operation_id: string;
  type: string;
  sens: Sens;
  montant: number;
  solde_apres: number;
  cree_le: Date;
}

/** Relevé d'un compte, du plus récent au plus ancien [CPT-01]. */
export async function releve(pool: Pool, compteId: string, limite = 50): Promise<LigneReleve[]> {
  const r = await pool.query<LigneReleve>(
    `SELECT e.id, e.operation_id, o.type, e.sens, e.montant, e.solde_apres, e.cree_le
       FROM ecritures e JOIN operations o ON o.id = e.operation_id
      WHERE e.compte_id = $1 ORDER BY e.id DESC LIMIT $2`,
    [compteId, limite],
  );
  return r.rows;
}

export interface LigneHistorique {
  id: string;
  type: string;
  statut: StatutOperation;
  /** Montant demandé (dépôt, retrait…). */
  montant: number;
  frais: number;
  /** Effet sur le compte du client : positif = crédit, négatif = débit. */
  effet: number;
  operateur: Operateur | null;
  motif_echec: string | null;
  initiee_le: Date;
  /** Nom du coffre concerné (versement vers un coffre, retrait d'un coffre). */
  coffre_nom: string | null;
}

/**
 * Historique d'un compte vu par le client [CPT-01], opérations en attente comprises. Un retrait
 * mobile money apparaît une seule fois (sa réservation porte le montant débité, le retrait porte le
 * statut) ; la libération d'une réservation échouée n'est pas montrée : le retrait affiche « échoué ».
 */
export async function historiqueClient(pool: Pool, compteId: string, limite = 30): Promise<LigneHistorique[]> {
  const r = await pool.query<LigneHistorique & { effet: string; montant: string; frais: string }>(
    `SELECT coalesce(enfant.id, o.id) AS id,
            coalesce(enfant.type, o.type) AS type,
            coalesce(enfant.statut, o.statut) AS statut,
            coalesce(enfant.montant, o.montant) AS montant,
            coalesce(enfant.frais, o.frais) AS frais,
            coalesce(enfant.operateur, o.operateur) AS operateur,
            coalesce(enfant.motif_echec, o.motif_echec) AS motif_echec,
            o.initiee_le,
            k.nom AS coffre_nom,
            sum(CASE WHEN m.sens = 'CREDIT' THEN m.montant ELSE -m.montant END) AS effet
       FROM operations o
       JOIN mouvements_prevus m ON m.operation_id = o.id AND m.compte_id = $1
       LEFT JOIN operations enfant ON o.type = 'RESERVATION_RETRAIT' AND enfant.operation_parente_id = o.id AND enfant.type = 'RETRAIT_MM'
       LEFT JOIN coffres k ON o.contexte_type = 'COFFRE' AND k.id::text = o.contexte_id
      WHERE o.type <> 'LIBERATION_RESERVATION'
      GROUP BY o.id, enfant.id, k.nom
      ORDER BY o.initiee_le DESC, o.id
      LIMIT $2`,
    [compteId, limite],
  );
  return r.rows.map((x) => ({ ...x, montant: Number(x.montant), frais: Number(x.frais), effet: Number(x.effet) }));
}

/**
 * Contrôle d'intégrité global : pour chaque compte, le solde enregistré doit être égal à la somme
 * de ses écritures. Renvoie la liste des écarts (vide si tout est cohérent).
 */
export async function controlerIntegrite(pool: Pool, emfId?: string): Promise<{ compte_id: string; solde: number; recalcule: number }[]> {
  const r = await pool.query(
    `SELECT c.id AS compte_id, c.solde,
            coalesce(sum(CASE WHEN (c.nature IN ('ACTIF', 'CHARGE')) = (e.sens = 'DEBIT') THEN e.montant ELSE -e.montant END), 0)::bigint AS recalcule
       FROM comptes c LEFT JOIN ecritures e ON e.compte_id = c.id
      WHERE $1::text IS NULL OR c.emf_id = $1
      GROUP BY c.id, c.solde
     HAVING c.solde <> coalesce(sum(CASE WHEN (c.nature IN ('ACTIF', 'CHARGE')) = (e.sens = 'DEBIT') THEN e.montant ELSE -e.montant END), 0)`,
    [emfId ?? null],
  );
  return r.rows;
}
