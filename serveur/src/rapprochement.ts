/**
 * Rapprochement quotidien et trésorerie [EMF-04, EMF-10, RG-04, SFD-06].
 * Compare, pour une journée et un EMF, les opérations mobile money RÉUSSIES du registre aux
 * relevés des comptes marchands MTN et Airtel. Chaque différence devient un écart à justifier ;
 * la base refuse la clôture tant qu'il en reste un (sql/002_rapprochement.sql).
 */
import { enTransaction, type Client, type Pool } from './base.ts';
import { ErreurRegistre, type Operateur } from './registre.ts';

const FUSEAU = 'Africa/Brazzaville';
export const OPERATEURS: readonly Operateur[] = ['MTN', 'AIRTEL'];
export const LONGUEUR_MIN_JUSTIFICATION = 20;

// ---------------------------------------------------------------- Comparaison (pure)

export type Sens = 'ENTREE' | 'SORTIE';
export type TypeEcart = 'MANQUANT_PLATEFORME' | 'MANQUANT_OPERATEUR' | 'MONTANT_DIFFERENT' | 'DOUBLON';

export interface LigneReleve {
  ref_operateur: string;
  sens: Sens;
  montant: number;
  /** ISO 8601. */
  horodatage: string;
}

export interface OperationRapprochee {
  id: string;
  type: string;
  statut: string;
  montant: number;
  ref_operateur: string | null;
}

export interface EcartCalcule {
  type_ecart: TypeEcart;
  operation_id: string | null;
  ref_operateur: string | null;
  montant_plateforme: number | null;
  montant_operateur: number | null;
  detail: string;
}

/** Un dépôt entre sur le compte marchand ; un retrait en sort. */
export const sensAttendu = (type: string): Sens => (type === 'RETRAIT_MM' ? 'SORTIE' : 'ENTREE');

const fcfa = (n: number) => `${new Intl.NumberFormat('fr-FR').format(n).replace(/\s/g, ' ')} FCFA`;

/**
 * @param lignes       lignes du relevé de l'opérateur pour la journée
 * @param opsDuJour    opérations RÉUSSIES de cet opérateur terminées ce jour-là (ce que le relevé devrait contenir)
 * @param opsParRef    opérations du registre retrouvées par la référence de l'opérateur (tous statuts, tous jours)
 */
export function comparer(lignes: readonly LigneReleve[], opsDuJour: readonly OperationRapprochee[], opsParRef: ReadonlyMap<string, OperationRapprochee>): EcartCalcule[] {
  const ecarts: EcartCalcule[] = [];
  const vues = new Set<string>();
  const rapprochees = new Set<string>();

  for (const l of lignes) {
    if (vues.has(l.ref_operateur)) {
      ecarts.push({ type_ecart: 'DOUBLON', operation_id: opsParRef.get(l.ref_operateur)?.id ?? null, ref_operateur: l.ref_operateur, montant_plateforme: null, montant_operateur: l.montant, detail: `La référence ${l.ref_operateur} figure plusieurs fois dans le relevé.` });
      continue;
    }
    vues.add(l.ref_operateur);
    const op = opsParRef.get(l.ref_operateur);
    if (!op) {
      ecarts.push({
        type_ecart: 'MANQUANT_PLATEFORME', operation_id: null, ref_operateur: l.ref_operateur, montant_plateforme: null, montant_operateur: l.montant,
        detail: `${l.sens === 'ENTREE' ? 'Entrée' : 'Sortie'} de ${fcfa(l.montant)} au relevé, sans opération correspondante dans le registre (confirmation de l’opérateur jamais reçue ?).`,
      });
      continue;
    }
    rapprochees.add(op.id);
    if (op.statut !== 'REUSSIE') {
      ecarts.push({
        type_ecart: 'MANQUANT_PLATEFORME', operation_id: op.id, ref_operateur: l.ref_operateur, montant_plateforme: op.montant, montant_operateur: l.montant,
        detail: `L’opérateur a exécuté ce mouvement, mais l’opération est « ${op.statut} » dans le registre.`,
      });
    } else if (sensAttendu(op.type) !== l.sens) {
      ecarts.push({
        type_ecart: 'MONTANT_DIFFERENT', operation_id: op.id, ref_operateur: l.ref_operateur, montant_plateforme: op.montant, montant_operateur: l.montant,
        detail: `Sens inversé : ${l.sens === 'ENTREE' ? 'entrée' : 'sortie'} au relevé pour un ${op.type === 'RETRAIT_MM' ? 'retrait' : 'dépôt'} dans le registre.`,
      });
    } else if (op.montant !== l.montant) {
      ecarts.push({
        type_ecart: 'MONTANT_DIFFERENT', operation_id: op.id, ref_operateur: l.ref_operateur, montant_plateforme: op.montant, montant_operateur: l.montant,
        detail: `${fcfa(op.montant)} dans le registre, ${fcfa(l.montant)} au relevé (différence ${fcfa(Math.abs(op.montant - l.montant))}).`,
      });
    }
  }

  for (const op of opsDuJour) {
    if (rapprochees.has(op.id)) continue;
    ecarts.push({
      type_ecart: 'MANQUANT_OPERATEUR', operation_id: op.id, ref_operateur: op.ref_operateur, montant_plateforme: op.montant, montant_operateur: null,
      detail: `${op.type === 'RETRAIT_MM' ? 'Retrait' : 'Dépôt'} de ${fcfa(op.montant)} réussi dans le registre, absent du relevé de l’opérateur.`,
    });
  }
  return ecarts;
}

export type StatutRapprochement = 'EN_COURS' | 'ECARTS' | 'JUSTIFIE' | 'CLOTURE';

export function statutSelonEcarts(nbEcarts: number, nbNonJustifies: number): Exclude<StatutRapprochement, 'CLOTURE'> {
  if (nbNonJustifies > 0) return 'ECARTS';
  return nbEcarts > 0 ? 'JUSTIFIE' : 'EN_COURS';
}

/** Taux de couverture : la trésorerie réelle couvre-t-elle ce que l'EMF doit à ses clients ? (en %, arrondi) */
export function tauxCouverture(tresorerie: number, encours: number): number | null {
  return encours > 0 ? Math.round((tresorerie / encours) * 1000) / 10 : null;
}

// ---------------------------------------------------------------- Lecture

export interface Personne {
  uid: string;
  nom: string;
}

export interface Rapprochement {
  id: string;
  emf_id: string;
  journee: string;
  statut: StatutRapprochement;
  releve_mtn_importe_le: string | null;
  releve_airtel_importe_le: string | null;
  solde_constate_mtn: number | null;
  solde_constate_airtel: number | null;
  solde_constate_banque: number | null;
  encours_clients: number | null;
  cloture_par_nom: string | null;
  cloture_le: string | null;
}

export interface EcartVue extends EcartCalcule {
  id: number;
  operateur: Operateur;
  justification: string | null;
  resolu_par_nom: string | null;
  resolu_le: string | null;
}

export interface TotauxOperateur {
  plateforme: { nombre: number; entrees: number; sorties: number };
  releve: { nombre: number; entrees: number; sorties: number } | null;
}

export interface EtatJournee {
  journee: string;
  rapprochement: Rapprochement | null;
  operateurs: Record<Operateur, TotauxOperateur>;
  ecarts: EcartVue[];
  /** Opérations lancées ce jour-là et toujours sans réponse de l'opérateur. */
  enAttente: number;
  /** Ce qui empêche la clôture (vide : clôture possible). */
  blocages: string[];
}

const date = (col: string) => `to_char(${col} AT TIME ZONE '${FUSEAU}', 'YYYY-MM-DD"T"HH24:MI:SS')`;
const JOUR_TERMINEE = `(o.terminee_le AT TIME ZONE '${FUSEAU}')::date`;
const COLONNES_RAPPROCHEMENT = `id, emf_id, to_char(journee, 'YYYY-MM-DD') AS journee, statut, ${date('releve_mtn_importe_le')} AS releve_mtn_importe_le,
  ${date('releve_airtel_importe_le')} AS releve_airtel_importe_le, solde_constate_mtn, solde_constate_airtel, solde_constate_banque,
  encours_clients, cloture_par_nom, ${date('cloture_le')} AS cloture_le`;

type Requeteur = Pool | Client;

async function opsReussiesDuJour(c: Requeteur, emfId: string, journee: string, operateur: Operateur): Promise<OperationRapprochee[]> {
  const r = await c.query<OperationRapprochee>(
    `SELECT o.id, o.type, o.statut, o.montant, o.ref_operateur FROM operations o
      WHERE o.emf_id = $1 AND o.operateur = $3 AND o.statut = 'REUSSIE' AND o.type IN ('DEPOT_MM', 'RETRAIT_MM') AND ${JOUR_TERMINEE} = $2::date
      ORDER BY o.terminee_le`,
    [emfId, journee, operateur],
  );
  return r.rows;
}

export async function etatJournee(pool: Pool, emfId: string, journee: string): Promise<EtatJournee> {
  const rap = (await pool.query<Rapprochement>(`SELECT ${COLONNES_RAPPROCHEMENT} FROM rapprochements WHERE emf_id = $1 AND journee = $2`, [emfId, journee])).rows[0] ?? null;
  const operateurs = {} as Record<Operateur, TotauxOperateur>;
  for (const op of OPERATEURS) {
    const ops = await opsReussiesDuJour(pool, emfId, journee, op);
    const releve = rap
      ? (
          await pool.query<{ nombre: number; entrees: number; sorties: number }>(
            `SELECT count(*)::int AS nombre, coalesce(sum(montant) FILTER (WHERE sens = 'ENTREE'), 0)::bigint AS entrees,
                    coalesce(sum(montant) FILTER (WHERE sens = 'SORTIE'), 0)::bigint AS sorties
               FROM lignes_releve WHERE rapprochement_id = $1 AND operateur = $2`,
            [rap.id, op],
          )
        ).rows[0]
      : null;
    const importe = op === 'MTN' ? rap?.releve_mtn_importe_le : rap?.releve_airtel_importe_le;
    operateurs[op] = {
      plateforme: {
        nombre: ops.length,
        entrees: ops.filter((o) => sensAttendu(o.type) === 'ENTREE').reduce((s, o) => s + o.montant, 0),
        sorties: ops.filter((o) => sensAttendu(o.type) === 'SORTIE').reduce((s, o) => s + o.montant, 0),
      },
      releve: importe && releve ? releve : null,
    };
  }
  const ecarts = rap
    ? (
        await pool.query<EcartVue>(
          `SELECT id, operateur, type_ecart, operation_id, ref_operateur, montant_plateforme, montant_operateur, detail, justification,
                  resolu_par_nom, ${date('resolu_le')} AS resolu_le
             FROM ecarts_rapprochement WHERE rapprochement_id = $1 ORDER BY operateur, id`,
          [rap.id],
        )
      ).rows
    : [];
  const enAttente = (
    await pool.query<{ n: number }>(
      `SELECT count(*)::int AS n FROM operations o WHERE o.emf_id = $1 AND o.type IN ('DEPOT_MM', 'RETRAIT_MM')
          AND o.statut IN ('INITIEE', 'EN_ATTENTE_OPERATEUR') AND (o.initiee_le AT TIME ZONE '${FUSEAU}')::date = $2::date`,
      [emfId, journee],
    )
  ).rows[0].n;

  const blocages: string[] = [];
  if (rap?.statut !== 'CLOTURE') {
    for (const op of OPERATEURS) {
      if (operateurs[op].plateforme.nombre > 0 && !operateurs[op].releve) blocages.push(`Relevé ${op === 'MTN' ? 'MTN' : 'Airtel'} à importer.`);
    }
    const nonJustifies = ecarts.filter((e) => !e.justification).length;
    if (nonJustifies) blocages.push(`${nonJustifies} écart(s) à justifier.`);
    if (enAttente) blocages.push(`${enAttente} opération(s) de la journée encore en attente de l’opérateur.`);
    if (!rap && blocages.length === 0) blocages.push('Aucun relevé importé.');
  }
  return { journee, rapprochement: rap, operateurs, ecarts, enAttente, blocages };
}

export interface JourneeResume {
  journee: string;
  operations: number;
  statut: StatutRapprochement | null;
  ecarts_ouverts: number;
}

/** Journées d'un EMF (la plus récente d'abord), avec leur activité et l'état du rapprochement. */
export async function listeJournees(pool: Pool, emfId: string, du: string, au: string): Promise<JourneeResume[]> {
  const r = await pool.query<JourneeResume>(
    `SELECT to_char(j, 'YYYY-MM-DD') AS journee,
            (SELECT count(*)::int FROM operations o WHERE o.emf_id = $1 AND o.statut = 'REUSSIE' AND o.type IN ('DEPOT_MM', 'RETRAIT_MM')
                AND ${JOUR_TERMINEE} = j::date) AS operations,
            r.statut,
            (SELECT count(*)::int FROM ecarts_rapprochement e WHERE e.rapprochement_id = r.id AND e.justification IS NULL) AS ecarts_ouverts
       FROM generate_series($2::date, $3::date, interval '1 day') j
       LEFT JOIN rapprochements r ON r.emf_id = $1 AND r.journee = j::date
      ORDER BY j DESC`,
    [emfId, du, au],
  );
  return r.rows;
}

// ---------------------------------------------------------------- Écritures

async function verrouillerJournee(c: Client, emfId: string, journee: string, par: Personne): Promise<Rapprochement> {
  await c.query(`INSERT INTO rapprochements (emf_id, journee, cree_par) VALUES ($1, $2, $3) ON CONFLICT (emf_id, journee) DO NOTHING`, [emfId, journee, par.uid]);
  const r = (await c.query<Rapprochement>(`SELECT ${COLONNES_RAPPROCHEMENT} FROM rapprochements WHERE emf_id = $1 AND journee = $2 FOR UPDATE`, [emfId, journee])).rows[0];
  if (r.statut === 'CLOTURE') throw new ErreurRegistre('REGLE_REGISTRE', 'Cette journée est clôturée : plus aucune modification.');
  return r;
}

async function recalculerStatut(c: Client, id: string): Promise<StatutRapprochement> {
  const n = (
    await c.query<{ total: number; ouverts: number }>(
      `SELECT count(*)::int AS total, count(*) FILTER (WHERE justification IS NULL)::int AS ouverts FROM ecarts_rapprochement WHERE rapprochement_id = $1`,
      [id],
    )
  ).rows[0];
  const statut = statutSelonEcarts(n.total, n.ouverts);
  await c.query('UPDATE rapprochements SET statut = $2 WHERE id = $1', [id, statut]);
  return statut;
}

const estJour = (iso: string, journee: string) =>
  new Intl.DateTimeFormat('en-CA', { timeZone: FUSEAU }).format(new Date(iso)) === journee;

/**
 * Importe (ou réimporte) le relevé d'un opérateur pour une journée et recalcule ses écarts.
 * Réimport refusé si un écart de cet opérateur est déjà justifié : on ne fait pas disparaître une explication.
 */
export async function importerReleve(
  pool: Pool,
  emfId: string,
  journee: string,
  operateur: Operateur,
  lignes: readonly LigneReleve[],
  par: Personne,
): Promise<{ lignes: number; ecarts: number; statut: StatutRapprochement }> {
  if (lignes.length > 5000) throw new ErreurRegistre('REGLE_REGISTRE', 'Relevé trop volumineux (5 000 lignes au plus par jour).');
  for (const [i, l] of lignes.entries()) {
    if (!l.ref_operateur || l.ref_operateur.length > 80) throw new ErreurRegistre('REGLE_REGISTRE', `Ligne ${i + 1} : référence manquante ou trop longue.`);
    if (!Number.isSafeInteger(l.montant) || l.montant <= 0) throw new ErreurRegistre('MONTANT_INVALIDE', `Ligne ${i + 1} : montant invalide.`);
    if (l.sens !== 'ENTREE' && l.sens !== 'SORTIE') throw new ErreurRegistre('REGLE_REGISTRE', `Ligne ${i + 1} : sens invalide.`);
    if (Number.isNaN(Date.parse(l.horodatage)) || !estJour(l.horodatage, journee)) {
      throw new ErreurRegistre('REGLE_REGISTRE', `Ligne ${i + 1} (${l.ref_operateur}) : date hors de la journée du ${journee}.`);
    }
  }
  return enTransaction(pool, async (c) => {
    const rap = await verrouillerJournee(c, emfId, journee, par);
    const justifies = await c.query('SELECT 1 FROM ecarts_rapprochement WHERE rapprochement_id = $1 AND operateur = $2 AND justification IS NOT NULL LIMIT 1', [rap.id, operateur]);
    if (justifies.rowCount) throw new ErreurRegistre('REGLE_REGISTRE', 'Des écarts de ce relevé sont déjà justifiés : il ne peut plus être remplacé.');
    await c.query('DELETE FROM ecarts_rapprochement WHERE rapprochement_id = $1 AND operateur = $2', [rap.id, operateur]);
    await c.query('DELETE FROM lignes_releve WHERE rapprochement_id = $1 AND operateur = $2', [rap.id, operateur]);
    for (const l of lignes) {
      await c.query('INSERT INTO lignes_releve (rapprochement_id, operateur, ref_operateur, sens, montant, horodatage) VALUES ($1, $2, $3, $4, $5, $6)', [
        rap.id, operateur, l.ref_operateur, l.sens, l.montant, l.horodatage,
      ]);
    }
    const refs = [...new Set(lignes.map((l) => l.ref_operateur))];
    const parRef = new Map(
      (
        await c.query<OperationRapprochee>(
          `SELECT id, type, statut, montant, ref_operateur FROM operations WHERE emf_id = $1 AND operateur = $2 AND ref_operateur = ANY($3::text[])`,
          [emfId, operateur, refs],
        )
      ).rows.map((o) => [o.ref_operateur as string, o]),
    );
    const ecarts = comparer(lignes, await opsReussiesDuJour(c, emfId, journee, operateur), parRef);
    for (const e of ecarts) {
      await c.query(
        `INSERT INTO ecarts_rapprochement (rapprochement_id, operateur, type_ecart, operation_id, ref_operateur, montant_plateforme, montant_operateur, detail)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
        [rap.id, operateur, e.type_ecart, e.operation_id, e.ref_operateur, e.montant_plateforme, e.montant_operateur, e.detail],
      );
    }
    await c.query(`UPDATE rapprochements SET ${operateur === 'MTN' ? 'releve_mtn_importe_le' : 'releve_airtel_importe_le'} = now() WHERE id = $1`, [rap.id]);
    return { lignes: lignes.length, ecarts: ecarts.length, statut: await recalculerStatut(c, rap.id) };
  });
}

export async function justifierEcart(pool: Pool, emfId: string, ecartId: number, justification: string, par: Personne): Promise<{ journee: string; statut: StatutRapprochement }> {
  const texte = justification.trim();
  if (texte.length < LONGUEUR_MIN_JUSTIFICATION) throw new ErreurRegistre('REGLE_REGISTRE', `Justification trop courte (${LONGUEUR_MIN_JUSTIFICATION} caractères minimum).`);
  if (texte.length > 2000) throw new ErreurRegistre('REGLE_REGISTRE', 'Justification trop longue (2 000 caractères au plus).');
  return enTransaction(pool, async (c) => {
    const e = (
      await c.query<{ rapprochement_id: string; emf_id: string; journee: string; justification: string | null }>(
        `SELECT e.rapprochement_id, r.emf_id, to_char(r.journee, 'YYYY-MM-DD') AS journee, e.justification
           FROM ecarts_rapprochement e JOIN rapprochements r ON r.id = e.rapprochement_id WHERE e.id = $1 FOR UPDATE OF r`,
        [ecartId],
      )
    ).rows[0];
    if (!e || e.emf_id !== emfId) throw new ErreurRegistre('OPERATION_INTROUVABLE', 'Écart introuvable.');
    if (e.justification) throw new ErreurRegistre('REGLE_REGISTRE', 'Cet écart est déjà justifié.');
    try {
      await c.query(`UPDATE ecarts_rapprochement SET justification = $2, resolu_par = $3, resolu_par_nom = $4, resolu_le = now() WHERE id = $1`, [ecartId, texte, par.uid, par.nom]);
    } catch (err) {
      const m = (err as { message?: string }).message ?? '';
      if (m.startsWith('REGISTRE:')) throw new ErreurRegistre('REGLE_REGISTRE', m.slice('REGISTRE: '.length));
      throw err;
    }
    return { journee: e.journee, statut: await recalculerStatut(c, e.rapprochement_id) };
  });
}

/** Encours dû aux clients à la fin d'une journée, recalculé à partir des écritures (et non du solde actuel). */
async function encoursFinDeJournee(c: Requeteur, emfId: string, journee: string): Promise<number> {
  const r = await c.query<{ encours: number }>(
    `SELECT coalesce(sum(CASE WHEN e.sens = 'CREDIT' THEN e.montant ELSE -e.montant END), 0)::bigint AS encours
       FROM ecritures e JOIN comptes c ON c.id = e.compte_id
      WHERE c.emf_id = $1 AND c.nature = 'PASSIF'
        AND e.cree_le < (($2::date) + 1)::timestamp AT TIME ZONE '${FUSEAU}'`,
    [emfId, journee],
  );
  return r.rows[0].encours;
}

export async function cloturerJournee(
  pool: Pool,
  emfId: string,
  journee: string,
  soldes: { mtn: number; airtel: number; banque: number | null },
  par: Personne,
): Promise<{ encours_clients: number; taux_couverture: number | null }> {
  for (const [k, v] of Object.entries(soldes)) {
    if (v !== null && !Number.isSafeInteger(v)) throw new ErreurRegistre('MONTANT_INVALIDE', `Solde ${k} invalide.`);
  }
  const etat = await etatJournee(pool, emfId, journee);
  if (etat.rapprochement?.statut === 'CLOTURE') throw new ErreurRegistre('REGLE_REGISTRE', 'Cette journée est déjà clôturée.');
  // Le contrôle des écarts est aussi imposé par la base ; les autres conditions le sont ici.
  const blocages = etat.blocages.filter((b) => !b.startsWith('Aucun relevé'));
  if (blocages.length) throw new ErreurRegistre('REGLE_REGISTRE', `Clôture impossible : ${blocages.join(' ')}`);
  return enTransaction(pool, async (c) => {
    const rap = await verrouillerJournee(c, emfId, journee, par);
    const encours = await encoursFinDeJournee(c, emfId, journee);
    try {
      await c.query(
        `UPDATE rapprochements SET statut = 'CLOTURE', solde_constate_mtn = $2, solde_constate_airtel = $3, solde_constate_banque = $4,
                encours_clients = $5, cloture_par = $6, cloture_par_nom = $7, cloture_le = now() WHERE id = $1`,
        [rap.id, soldes.mtn, soldes.airtel, soldes.banque, encours, par.uid, par.nom],
      );
    } catch (err) {
      const m = (err as { message?: string }).message ?? '';
      if (m.startsWith('REGISTRE:')) throw new ErreurRegistre('REGLE_REGISTRE', m.slice('REGISTRE: '.length));
      throw err;
    }
    return { encours_clients: encours, taux_couverture: tauxCouverture(soldes.mtn + soldes.airtel + (soldes.banque ?? 0), encours) };
  });
}

// ---------------------------------------------------------------- Trésorerie

export interface Tresorerie {
  registre: { mtn: number; airtel: number; banque: number; encours_clients: number };
  clotures: {
    journee: string;
    solde_constate_mtn: number;
    solde_constate_airtel: number;
    solde_constate_banque: number | null;
    encours_clients: number;
    taux_couverture: number | null;
  }[];
}

/** Trésorerie d'un EMF [EMF-10] : soldes selon le registre, et soldes constatés à chaque clôture. */
export async function tresorerie(pool: Pool, emfId: string, nbClotures = 30): Promise<Tresorerie> {
  const soldes = (
    await pool.query<{ type: string; solde: number }>(
      `SELECT type, sum(solde)::bigint AS solde FROM comptes WHERE emf_id = $1 GROUP BY type`,
      [emfId],
    )
  ).rows;
  const de = (types: string[]) => soldes.filter((s) => types.includes(s.type)).reduce((x, s) => x + s.solde, 0);
  const clotures = (
    await pool.query<Omit<Tresorerie['clotures'][number], 'taux_couverture'>>(
      `SELECT to_char(journee, 'YYYY-MM-DD') AS journee, solde_constate_mtn, solde_constate_airtel, solde_constate_banque, encours_clients
         FROM rapprochements WHERE emf_id = $1 AND statut = 'CLOTURE' ORDER BY journee DESC LIMIT $2`,
      [emfId, nbClotures],
    )
  ).rows;
  return {
    registre: {
      mtn: de(['MARCHAND_MTN']),
      airtel: de(['MARCHAND_AIRTEL']),
      banque: de(['BANQUE_EMF']),
      encours_clients: de(['EPARGNE_CLIENT', 'COFFRE', 'GROUPE_TONTINE', 'GARANTIE_TONTINE', 'GROUPE_COLLECTE', 'GROUPE_COMMUNAUTE', 'ATTENTE_RETRAIT']),
    },
    clotures: clotures.map((x) => ({
      ...x,
      taux_couverture: tauxCouverture(x.solde_constate_mtn + x.solde_constate_airtel + (x.solde_constate_banque ?? 0), x.encours_clients),
    })),
  };
}

export interface SyntheseRapprochementEmf {
  emf_id: string;
  jours_activite: number;
  clotures: number;
  en_cours: number;
  ecarts_ouverts: number;
  derniere_cloture: string | null;
  dernier_taux_couverture: number | null;
}

/**
 * Vue transversale des rapprochements de tous les EMF sur [du, au] (pour l'administration NTÊMO et l'auditeur).
 */
export async function syntheseRapprochements(pool: Pool, du: string, au: string): Promise<SyntheseRapprochementEmf[]> {
  const [joursOps, rapps, dernieres] = await Promise.all([
    pool.query<{ emf_id: string; journee: string }>(
      `SELECT DISTINCT emf_id, to_char((coalesce(terminee_le, initiee_le) AT TIME ZONE 'Africa/Brazzaville')::date, 'YYYY-MM-DD') AS journee
         FROM operations
        WHERE type IN ('DEPOT_MM', 'RETRAIT_MM')
          AND statut IN ('REUSSIE', 'EN_ATTENTE_OPERATEUR')
          AND (coalesce(terminee_le, initiee_le) AT TIME ZONE 'Africa/Brazzaville')::date BETWEEN $1::date AND $2::date`,
      [du, au],
    ),
    pool.query<{ emf_id: string; journee: string; statut: StatutRapprochement; ecarts_ouverts: number }>(
      `SELECT r.emf_id, to_char(r.journee, 'YYYY-MM-DD') AS journee, r.statut,
              (SELECT count(*)::int FROM ecarts_rapprochement e WHERE e.rapprochement_id = r.id AND e.justification IS NULL) AS ecarts_ouverts
         FROM rapprochements r
        WHERE r.journee BETWEEN $1::date AND $2::date`,
      [du, au],
    ),
    pool.query<{
      emf_id: string;
      journee: string;
      solde_constate_mtn: number;
      solde_constate_airtel: number;
      solde_constate_banque: number | null;
      encours_clients: number;
    }>(
      `SELECT DISTINCT ON (emf_id)
              emf_id, to_char(journee, 'YYYY-MM-DD') AS journee,
              solde_constate_mtn, solde_constate_airtel, solde_constate_banque, encours_clients
         FROM rapprochements
        WHERE statut = 'CLOTURE'
        ORDER BY emf_id, journee DESC`,
    ),
  ]);

  const parEmf = new Map<string, { jours: Set<string>; rapps: Map<string, { statut: StatutRapprochement; ecarts_ouverts: number }> }>();
  const obtenir = (emfId: string) => {
    let x = parEmf.get(emfId);
    if (!x) {
      x = { jours: new Set(), rapps: new Map() };
      parEmf.set(emfId, x);
    }
    return x;
  };
  for (const o of joursOps.rows) obtenir(o.emf_id).jours.add(o.journee);
  for (const r of rapps.rows) {
    const e = obtenir(r.emf_id);
    e.jours.add(r.journee);
    e.rapps.set(r.journee, { statut: r.statut, ecarts_ouverts: r.ecarts_ouverts });
  }
  const derniereParEmf = new Map(dernieres.rows.map((d) => [d.emf_id, d]));
  for (const d of dernieres.rows) obtenir(d.emf_id);

  return [...parEmf.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([emf_id, { jours, rapps: m }]) => {
      let clotures = 0;
      let en_cours = 0;
      let ecarts_ouverts = 0;
      for (const j of jours) {
        const r = m.get(j);
        if (r?.statut === 'CLOTURE') clotures++;
        else en_cours++;
        if (r) ecarts_ouverts += r.ecarts_ouverts;
      }
      const d = derniereParEmf.get(emf_id);
      return {
        emf_id,
        jours_activite: jours.size,
        clotures,
        en_cours,
        ecarts_ouverts,
        derniere_cloture: d?.journee ?? null,
        dernier_taux_couverture: d
          ? tauxCouverture(d.solde_constate_mtn + d.solde_constate_airtel + (d.solde_constate_banque ?? 0), d.encours_clients)
          : null,
      };
    });
}
