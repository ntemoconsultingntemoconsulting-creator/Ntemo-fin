/**
 * Lectures du registre pour les écrans web (portail EMF, supervision NTÊMO, audit).
 * Toutes en lecture seule ; le périmètre (EMF) est imposé par l'appelant (voir acces.ts).
 * Dates : journées à l'heure de Brazzaville (UTC+1).
 */
import type { Pool } from './base.ts';
import { masquerNumero, type Perimetre } from './acces.ts';
import type { StatutOperation, TypeCompte } from './registre.ts';

const FUSEAU = 'Africa/Brazzaville';
/** Au-delà de ce délai sans réponse de l'opérateur, une opération est signalée. */
export const MINUTES_ATTENTE_ANORMALE = 15;

const PASSIFS_CLIENTS: TypeCompte[] = ['EPARGNE_CLIENT', 'COFFRE', 'GROUPE_TONTINE', 'GARANTIE_TONTINE', 'GROUPE_COLLECTE', 'GROUPE_COMMUNAUTE', 'ATTENTE_RETRAIT'];

// ---------------------------------------------------------------- Comptes d'un EMF

export interface CompteVue {
  id: string;
  type: TypeCompte;
  titulaire_type: string;
  titulaire_id: string;
  compte_parent_id: string | null;
  ref_core_banking: string | null;
  solde: number;
  statut: string;
  ouvert_le: string;
  derniere_ecriture: string | null;
}

export interface ComptesEmf {
  comptes: CompteVue[];
  totaux: {
    /** Ce que l'EMF doit à ses clients et aux groupes (épargne, coffres, tontines, collectes, retraits en cours). */
    encours_clients: number;
    /** Comptes marchands, banque et caisses tels que le registre les voit. */
    tresorerie: number;
    produits: number;
    /** Ce que l'EMF a dépensé pour ses clients (intérêts des coffres bloqués). */
    charges: number;
  };
}

export async function comptesEmf(pool: Pool, emfId: string): Promise<ComptesEmf> {
  const r = await pool.query<CompteVue>(
    `SELECT c.id, c.type, c.titulaire_type, c.titulaire_id, c.compte_parent_id, c.ref_core_banking, c.solde, c.statut,
            to_char(c.ouvert_le AT TIME ZONE '${FUSEAU}', 'YYYY-MM-DD"T"HH24:MI:SS') AS ouvert_le,
            to_char(max(e.cree_le) AT TIME ZONE '${FUSEAU}', 'YYYY-MM-DD"T"HH24:MI:SS') AS derniere_ecriture
       FROM comptes c LEFT JOIN ecritures e ON e.compte_id = c.id
      WHERE c.emf_id = $1
      GROUP BY c.id
      ORDER BY c.type, c.solde DESC`,
    [emfId],
  );
  const somme = (f: (c: CompteVue) => boolean) => r.rows.filter(f).reduce((s, c) => s + c.solde, 0);
  return {
    comptes: r.rows,
    totaux: {
      encours_clients: somme((c) => PASSIFS_CLIENTS.includes(c.type)),
      tresorerie: somme((c) => ['MARCHAND_MTN', 'MARCHAND_AIRTEL', 'BANQUE_EMF', 'CAISSE_AGENT'].includes(c.type)),
      produits: somme((c) => c.type === 'PRODUITS_EMF'),
      charges: somme((c) => c.type === 'CHARGES_EMF'),
    },
  };
}

// ---------------------------------------------------------------- Opérations

export interface OperationVue {
  id: string;
  reference_unique: string;
  emf_id: string;
  type: string;
  statut: StatutOperation;
  montant: number;
  frais: number;
  canal: string;
  initiateur_type: string;
  initiateur_id: string;
  operateur: string | null;
  numero_mobile_money: string | null;
  ref_operateur: string | null;
  contexte_type: string | null;
  contexte_id: string | null;
  operation_parente_id: string | null;
  motif_echec: string | null;
  initiee_le: string;
  terminee_le: string | null;
  /** Compte client concerné (épargne, coffre, groupe), s'il y en a un : pour afficher le titulaire. */
  titulaire_type: string | null;
  titulaire_id: string | null;
}

export interface FiltresOperations {
  statut?: StatutOperation | null;
  type?: string | null;
  du?: string | null;
  au?: string | null;
  /** Référence NTÊMO, référence opérateur ou fin de numéro. */
  recherche?: string | null;
  titulaireId?: string | null;
  limite?: number;
  /** Pagination : identifiant de la dernière opération de la page précédente. */
  apres?: string | null;
}

const date = (col: string) => `to_char(${col} AT TIME ZONE '${FUSEAU}', 'YYYY-MM-DD"T"HH24:MI:SS')`;

const COLONNES_OPERATION = `o.id, o.reference_unique, o.emf_id, o.type, o.statut, o.montant, o.frais, o.canal, o.initiateur_type,
  o.initiateur_id, o.operateur, o.numero_mobile_money, o.ref_operateur, o.contexte_type, o.contexte_id, o.operation_parente_id,
  o.motif_echec, ${date('o.initiee_le')} AS initiee_le, ${date('o.terminee_le')} AS terminee_le,
  t.titulaire_type, t.titulaire_id`;

// Le titulaire « client » d'une opération : le premier compte de client ou de groupe parmi ses mouvements
// prévus, ou à défaut parmi ceux de l'opération parente. Un retrait mobile money ne touche en effet que des
// comptes de l'EMF (attente → marchand) : c'est sa réservation (l'opération parente) qui débite le client.
const JOINTURE_TITULAIRE = `LEFT JOIN LATERAL (
    SELECT c.titulaire_type, c.titulaire_id FROM mouvements_prevus m JOIN comptes c ON c.id = m.compte_id
     WHERE m.operation_id IN (o.id, o.operation_parente_id) AND c.titulaire_type <> 'EMF'
     ORDER BY (m.operation_id = o.id) DESC, m.rang LIMIT 1) t ON true`;

function masquer(o: OperationVue, p: Perimetre): OperationVue {
  return p.masquerNumeros ? { ...o, numero_mobile_money: masquerNumero(o.numero_mobile_money) } : o;
}

export async function operations(pool: Pool, p: Perimetre, f: FiltresOperations): Promise<{ operations: OperationVue[]; suite: boolean }> {
  const limite = Math.min(Math.max(f.limite ?? 50, 1), 200);
  const conditions: string[] = [];
  const valeurs: unknown[] = [];
  const v = (x: unknown) => {
    valeurs.push(x);
    return `$${valeurs.length}`;
  };
  if (p.emfId) conditions.push(`o.emf_id = ${v(p.emfId)}`);
  if (f.statut) conditions.push(`o.statut = ${v(f.statut)}`);
  if (f.type) conditions.push(`o.type = ${v(f.type)}`);
  if (f.du) conditions.push(`o.initiee_le >= (${v(f.du)}::date)::timestamp AT TIME ZONE '${FUSEAU}'`);
  if (f.au) conditions.push(`o.initiee_le < ((${v(f.au)}::date) + 1)::timestamp AT TIME ZONE '${FUSEAU}'`);
  if (f.titulaireId) conditions.push(`t.titulaire_id = ${v(f.titulaireId)}`);
  if (f.recherche?.trim()) {
    const q = f.recherche.trim();
    const chiffres = q.replace(/\D/g, '');
    const parts = [`o.reference_unique ILIKE ${v(`%${q}%`)}`, `o.ref_operateur ILIKE ${v(`%${q}%`)}`, `o.id::text = ${v(q)}`];
    // La recherche par numéro n'est possible qu'à ceux qui voient les numéros (sinon on devinerait un numéro masqué).
    if (!p.masquerNumeros && chiffres.length >= 4) parts.push(`regexp_replace(o.numero_mobile_money, '\\D', '', 'g') LIKE ${v(`%${chiffres}`)}`);
    conditions.push(`(${parts.join(' OR ')})`);
  }
  if (f.apres) {
    conditions.push(`(o.initiee_le, o.id) < (SELECT initiee_le, id FROM operations WHERE id::text = ${v(f.apres)})`);
  }
  const r = await pool.query<OperationVue>(
    `SELECT ${COLONNES_OPERATION} FROM operations o ${JOINTURE_TITULAIRE}
      ${conditions.length ? `WHERE ${conditions.join(' AND ')}` : ''}
      ORDER BY o.initiee_le DESC, o.id DESC LIMIT ${limite + 1}`,
    valeurs,
  );
  return { operations: r.rows.slice(0, limite).map((o) => masquer(o, p)), suite: r.rows.length > limite };
}

export interface DetailOperation {
  operation: OperationVue;
  mouvements: { rang: number; compte_id: string; type_compte: string; titulaire_type: string; titulaire_id: string; sens: string; montant: number }[];
  ecritures: { id: number; compte_id: string; type_compte: string; sens: string; montant: number; solde_apres: number; cree_le: string }[];
  confirmations: { operateur: string; ref_externe: string; statut_operateur: string; montant: number | null; signature_valide: boolean; resultat: string; recu_le: string }[];
  liees: OperationVue[];
}

export async function detailOperation(pool: Pool, p: Perimetre, id: string): Promise<DetailOperation | null> {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return null;
  const o = await pool.query<OperationVue>(`SELECT ${COLONNES_OPERATION} FROM operations o ${JOINTURE_TITULAIRE} WHERE o.id = $1`, [id]);
  const op = o.rows[0];
  if (!op || (p.emfId && op.emf_id !== p.emfId)) return null;
  const [mouvements, ecritures, confirmations, liees] = await Promise.all([
    pool.query(
      `SELECT m.rang, m.compte_id, c.type AS type_compte, c.titulaire_type, c.titulaire_id, m.sens, m.montant
         FROM mouvements_prevus m JOIN comptes c ON c.id = m.compte_id WHERE m.operation_id = $1 ORDER BY m.rang`,
      [id],
    ),
    pool.query(
      `SELECT e.id, e.compte_id, c.type AS type_compte, e.sens, e.montant, e.solde_apres, ${date('e.cree_le')} AS cree_le
         FROM ecritures e JOIN comptes c ON c.id = e.compte_id WHERE e.operation_id = $1 ORDER BY e.id`,
      [id],
    ),
    pool.query(
      `SELECT operateur, ref_externe, statut_operateur, montant, signature_valide, resultat, ${date('recu_le')} AS recu_le
         FROM callbacks_operateur WHERE operation_id = $1 ORDER BY id`,
      [id],
    ),
    pool.query<OperationVue>(
      `SELECT ${COLONNES_OPERATION} FROM operations o ${JOINTURE_TITULAIRE}
        WHERE o.operation_parente_id = $1 OR o.id = $2 ORDER BY o.initiee_le`,
      [id, op.operation_parente_id],
    ),
  ]);
  return {
    operation: masquer(op, p),
    mouvements: mouvements.rows,
    ecritures: ecritures.rows,
    confirmations: confirmations.rows,
    liees: liees.rows.map((x) => masquer(x, p)),
  };
}

// ---------------------------------------------------------------- Supervision

export interface Supervision {
  periode: { du: string; au: string };
  parEmf: {
    emf_id: string;
    reussies: number;
    echouees: number;
    en_attente: number;
    volume_depots: number;
    volume_retraits: number;
    frais: number;
  }[];
  parJour: { jour: string; volume: number; nombre: number }[];
  echecs: { motif: string; nombre: number }[];
  attentesAnormales: OperationVue[];
  confirmationsSuspectes: { operateur: string; ref_externe: string; resultat: string; montant: number | null; emf_id: string | null; recu_le: string }[];
  integrite: { compte_id: string; emf_id: string; solde: number; recalcule: number }[];
}

export async function supervision(pool: Pool, p: Perimetre, du: string, au: string): Promise<Supervision> {
  const emf = p.emfId;
  const periode = `o.initiee_le >= ($1::date)::timestamp AT TIME ZONE '${FUSEAU}' AND o.initiee_le < (($2::date) + 1)::timestamp AT TIME ZONE '${FUSEAU}'
                   AND ($3::text IS NULL OR o.emf_id = $3)`;
  const [parEmf, parJour, echecs, attentes, suspectes, integrite] = await Promise.all([
    pool.query(
      `SELECT o.emf_id,
              count(*) FILTER (WHERE o.statut = 'REUSSIE')::int AS reussies,
              count(*) FILTER (WHERE o.statut IN ('ECHOUEE', 'ANNULEE'))::int AS echouees,
              count(*) FILTER (WHERE o.statut IN ('INITIEE', 'EN_ATTENTE_OPERATEUR'))::int AS en_attente,
              coalesce(sum(o.montant) FILTER (WHERE o.statut = 'REUSSIE' AND o.type = 'DEPOT_MM'), 0)::bigint AS volume_depots,
              coalesce(sum(o.montant) FILTER (WHERE o.statut = 'REUSSIE' AND o.type = 'RETRAIT_MM'), 0)::bigint AS volume_retraits,
              coalesce(sum(o.frais) FILTER (WHERE o.statut = 'REUSSIE'), 0)::bigint AS frais
         FROM operations o
        WHERE ${periode} AND o.type IN ('DEPOT_MM', 'RETRAIT_MM')
        GROUP BY o.emf_id ORDER BY o.emf_id`,
      [du, au, emf],
    ),
    pool.query(
      `SELECT to_char(o.initiee_le AT TIME ZONE '${FUSEAU}', 'YYYY-MM-DD') AS jour,
              coalesce(sum(o.montant), 0)::bigint AS volume, count(*)::int AS nombre
         FROM operations o
        WHERE ${periode} AND o.statut = 'REUSSIE' AND o.type IN ('DEPOT_MM', 'RETRAIT_MM')
        GROUP BY 1 ORDER BY 1`,
      [du, au, emf],
    ),
    pool.query(
      `SELECT o.motif_echec AS motif, count(*)::int AS nombre FROM operations o
        WHERE ${periode} AND o.statut IN ('ECHOUEE', 'ANNULEE') AND o.type IN ('DEPOT_MM', 'RETRAIT_MM')
        GROUP BY 1 ORDER BY 2 DESC, 1`,
      [du, au, emf],
    ),
    // Toujours à l'instant présent (quelle que soit la période) : c'est ce qui demande une action.
    pool.query<OperationVue>(
      `SELECT ${COLONNES_OPERATION} FROM operations o ${JOINTURE_TITULAIRE}
        WHERE o.statut IN ('INITIEE', 'EN_ATTENTE_OPERATEUR') AND o.type IN ('DEPOT_MM', 'RETRAIT_MM')
          AND o.initiee_le < now() - interval '${MINUTES_ATTENTE_ANORMALE} minutes' AND ($1::text IS NULL OR o.emf_id = $1)
        ORDER BY o.initiee_le LIMIT 100`,
      [emf],
    ),
    pool.query(
      `SELECT cb.operateur, cb.ref_externe, cb.resultat, cb.montant, o.emf_id, ${date('cb.recu_le')} AS recu_le
         FROM callbacks_operateur cb LEFT JOIN operations o ON o.id = cb.operation_id
        WHERE cb.resultat IN ('SIGNATURE_INVALIDE', 'OPERATION_INCONNUE', 'OPERATEUR_INCOHERENT', 'MONTANT_DIFFERENT')
          AND cb.recu_le >= ($1::date)::timestamp AT TIME ZONE '${FUSEAU}' AND cb.recu_le < (($2::date) + 1)::timestamp AT TIME ZONE '${FUSEAU}'
          AND ($3::text IS NULL OR o.emf_id = $3)
        ORDER BY cb.recu_le DESC LIMIT 100`,
      [du, au, emf],
    ),
    pool.query(
      `SELECT c.id AS compte_id, c.emf_id, c.solde,
              coalesce(sum(CASE WHEN (c.nature IN ('ACTIF', 'CHARGE')) = (e.sens = 'DEBIT') THEN e.montant ELSE -e.montant END), 0)::bigint AS recalcule
         FROM comptes c LEFT JOIN ecritures e ON e.compte_id = c.id
        WHERE $1::text IS NULL OR c.emf_id = $1
        GROUP BY c.id
       HAVING c.solde <> coalesce(sum(CASE WHEN (c.nature IN ('ACTIF', 'CHARGE')) = (e.sens = 'DEBIT') THEN e.montant ELSE -e.montant END), 0)`,
      [emf],
    ),
  ]);
  return {
    periode: { du, au },
    parEmf: parEmf.rows,
    parJour: parJour.rows,
    echecs: echecs.rows,
    attentesAnormales: attentes.rows.map((o) => masquer(o, p)),
    confirmationsSuspectes: suspectes.rows,
    integrite: integrite.rows,
  };
}

// ---------------------------------------------------------------- Indicateurs financiers [ADM-05, § 1.3]

export interface IndicateursMoisEmf {
  mois: string;
  emf_id: string;
  operations: number;
  /** Argent entré chez l'EMF : dépôts mobile money et espèces. */
  entrees: number;
  /** Retraits mobile money payés. */
  sorties: number;
  /** Cotisations de tontine et contributions aux collectes. */
  cotisations: number;
  frais: number;
  clients_actifs: number;
  /** Revenus NTÊMO facturés (HT) pour ce mois, avoirs déduits, factures annulées exclues. */
  revenus_ht: number;
}

export interface IndicateursFinanciers {
  mois: string[];
  parMoisEmf: IndicateursMoisEmf[];
  /** Clients distincts ayant fait au moins une opération réussie, tous EMF confondus. */
  actifsParMois: { mois: string; clients_actifs: number }[];
  /** Encours dû aux clients, à l'instant présent. */
  encours: { emf_id: string; encours: number; comptes_epargne: number }[];
}

/**
 * Indicateurs du pilote, calculés sur le registre (jamais estimés) : `nbMois` mois civils
 * se terminant par `moisFin` (heure de Brazzaville), limités si besoin aux jours `du` à `au` compris
 * (sauf les revenus facturés, qui vont par mois entiers). Un client est « actif » un mois donné
 * s'il a au moins une opération réussie touchant l'un de ses comptes.
 */
export async function indicateursFinanciers(pool: Pool, emfId: string | null, moisFin: string, nbMois = 6, du: string | null = null, au: string | null = null): Promise<IndicateursFinanciers> {
  const fin = `${moisFin}-01`;
  const MOIS = `WITH mois AS (
      SELECT to_char(m, 'YYYY-MM') AS mois, m::timestamp AT TIME ZONE '${FUSEAU}' AS debut,
             (m + interval '1 month')::timestamp AT TIME ZONE '${FUSEAU}' AS fin
        FROM generate_series(($1::date - ($2::int - 1) * interval '1 month')::date, $1::date, interval '1 month') m)`;
  // Bornes au jour près (facultatives) : les opérations hors de la période sont exclues, même dans un mois affiché.
  const BORNES = `AND ($4::date IS NULL OR o.initiee_le >= $4::date::timestamp AT TIME ZONE '${FUSEAU}')
              AND ($5::date IS NULL OR o.initiee_le < ($5::date + 1)::timestamp AT TIME ZONE '${FUSEAU}')`;
  const [volumes, actifs, actifsTotal, revenus, encours] = await Promise.all([
    pool.query(
      `${MOIS}
       SELECT mois.mois, o.emf_id, count(*)::int AS operations,
              coalesce(sum(o.montant) FILTER (WHERE o.type IN ('DEPOT_MM', 'DEPOT_ESPECES')), 0)::bigint AS entrees,
              coalesce(sum(o.montant) FILTER (WHERE o.type = 'RETRAIT_MM'), 0)::bigint AS sorties,
              coalesce(sum(o.montant) FILTER (WHERE o.type IN ('COTISATION_TONTINE', 'CONTRIBUTION_COLLECTE')), 0)::bigint AS cotisations,
              coalesce(sum(o.frais), 0)::bigint AS frais
         FROM mois JOIN operations o ON o.initiee_le >= mois.debut AND o.initiee_le < mois.fin
        WHERE o.statut = 'REUSSIE' AND ($3::text IS NULL OR o.emf_id = $3) ${BORNES}
        GROUP BY 1, 2`,
      [fin, nbMois, emfId, du, au],
    ),
    pool.query(
      `${MOIS}
       SELECT mois.mois, o.emf_id, count(DISTINCT c.titulaire_id)::int AS clients_actifs
         FROM mois JOIN operations o ON o.initiee_le >= mois.debut AND o.initiee_le < mois.fin
         JOIN mouvements_prevus m ON m.operation_id = o.id
         JOIN comptes c ON c.id = m.compte_id AND c.titulaire_type = 'UTILISATEUR'
        WHERE o.statut = 'REUSSIE' AND ($3::text IS NULL OR o.emf_id = $3) ${BORNES}
        GROUP BY 1, 2`,
      [fin, nbMois, emfId, du, au],
    ),
    pool.query<{ mois: string; clients_actifs: number }>(
      `${MOIS}
       SELECT mois.mois, count(DISTINCT c.titulaire_id) FILTER (WHERE c.id IS NOT NULL)::int AS clients_actifs
         FROM mois LEFT JOIN operations o ON o.initiee_le >= mois.debut AND o.initiee_le < mois.fin
              AND o.statut = 'REUSSIE' AND ($3::text IS NULL OR o.emf_id = $3) ${BORNES}
         LEFT JOIN mouvements_prevus m ON m.operation_id = o.id
         LEFT JOIN comptes c ON c.id = m.compte_id AND c.titulaire_type = 'UTILISATEUR'
        GROUP BY 1 ORDER BY 1`,
      [fin, nbMois, emfId, du, au],
    ),
    pool.query(
      `${MOIS}
       SELECT f.periode AS mois, f.emf_id,
              sum(f.montant_ht - (SELECT coalesce(sum(a.montant_ht), 0) FROM avoirs a WHERE a.facture_id = f.id))::bigint AS revenus_ht
         FROM factures f JOIN mois ON mois.mois = f.periode
        WHERE f.statut <> 'ANNULEE' AND ($3::text IS NULL OR f.emf_id = $3)
        GROUP BY 1, 2`,
      [fin, nbMois, emfId],
    ),
    pool.query<{ emf_id: string; encours: number; comptes_epargne: number }>(
      `SELECT emf_id, coalesce(sum(solde) FILTER (WHERE type = ANY($2::text[])), 0)::bigint AS encours,
              count(*) FILTER (WHERE type = 'EPARGNE_CLIENT')::int AS comptes_epargne
         FROM comptes WHERE $1::text IS NULL OR emf_id = $1
        GROUP BY emf_id HAVING count(*) FILTER (WHERE type = 'EPARGNE_CLIENT') > 0
        ORDER BY 2 DESC`,
      [emfId, PASSIFS_CLIENTS],
    ),
  ]);

  const lignes = new Map<string, IndicateursMoisEmf>();
  const ligne = (mois: string, emf: string) => {
    const cle = `${mois}|${emf}`;
    let l = lignes.get(cle);
    if (!l) {
      l = { mois, emf_id: emf, operations: 0, entrees: 0, sorties: 0, cotisations: 0, frais: 0, clients_actifs: 0, revenus_ht: 0 };
      lignes.set(cle, l);
    }
    return l;
  };
  for (const r of volumes.rows) Object.assign(ligne(r.mois, r.emf_id), { operations: r.operations, entrees: Number(r.entrees), sorties: Number(r.sorties), cotisations: Number(r.cotisations), frais: Number(r.frais) });
  for (const r of actifs.rows) ligne(r.mois, r.emf_id).clients_actifs = r.clients_actifs;
  for (const r of revenus.rows) ligne(r.mois, r.emf_id).revenus_ht = Number(r.revenus_ht);

  return {
    mois: actifsTotal.rows.map((r) => r.mois),
    parMoisEmf: [...lignes.values()].sort((a, b) => a.mois.localeCompare(b.mois) || a.emf_id.localeCompare(b.emf_id)),
    actifsParMois: actifsTotal.rows,
    encours: encours.rows.map((r) => ({ ...r, encours: Number(r.encours) })),
  };
}
