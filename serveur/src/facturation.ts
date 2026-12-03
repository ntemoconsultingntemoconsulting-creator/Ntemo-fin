/**
 * Commissions, relevés mensuels et factures aux EMF [FAC-03..06, EMF-13, RG-05].
 * Les commissions facturées sont celles RÉELLEMENT prélevées (colonne `frais` des opérations
 * réussies du registre) ; leur partage et la licence suivent la convention NTÊMO–EMF en vigueur.
 * Les garanties (unicité, numérotation sans trou, factures figées) sont imposées par la base
 * (sql/003_facturation.sql).
 */
import { enTransaction, type Client, type Pool } from './base.ts';
import { ErreurRegistre } from './registre.ts';
import type { Personne } from './rapprochement.ts';

const FUSEAU = 'Africa/Brazzaville';

// ---------------------------------------------------------------- Calculs (purs)

export type ModeLicence = 'AUCUNE' | 'FORFAIT' | 'VOLUME' | 'MIXTE';
export type TypeCommission = 'TOUR_TONTINE' | 'RETRAIT_COLLECTE';

export interface ConditionsConvention {
  reference: string;
  part_ntemo_pct: number;
  licence_mode: ModeLicence;
  licence_forfait_mensuel: number;
  licence_prix_par_client: number;
}

export interface OperationCommission {
  id: string;
  type: string;
  montant: number;
  frais: number;
}

export interface LigneReleve {
  rang: number;
  libelle: string;
  quantite: number;
  prix_unitaire_ht: number;
  montant_ht: number;
  detail: string | null;
}

export interface CalculReleve {
  commissions: { operation_id: string; type: TypeCommission; montant_base: number; commission: number; part_ntemo: number }[];
  lignes: LigneReleve[];
  total_commissions: number;
  part_ntemo: number;
  montant_ht: number;
}

const TYPE_COMMISSION: Record<string, TypeCommission> = { VERSEMENT_TOUR: 'TOUR_TONTINE', RETRAIT_COLLECTE: 'RETRAIT_COLLECTE' };
const LIBELLE_COMMISSION: Record<TypeCommission, [string, string]> = {
  TOUR_TONTINE: ['Part NTÊMO des commissions sur les tours de tontine', 'tour(s) versé(s)'],
  RETRAIT_COLLECTE: ['Part NTÊMO des commissions sur les retraits de collecte', 'retrait(s) de collecte'],
};
const fcfa = (n: number) => `${new Intl.NumberFormat('fr-FR').format(n).replace(/\s/g, ' ')} FCFA`;

/** Part NTÊMO arrondie au franc inférieur : le franc restant revient à l'EMF (même règle que le web). */
export function partNtemo(commission: number, pct: number): number {
  return Math.floor((commission * pct) / 100 + 1e-9);
}

/** « 2026-10 » → bornes [1er octobre, 1er novembre[. */
export function bornesPeriode(periode: string): { debut: string; fin: string } {
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(periode)) throw new ErreurRegistre('REGLE_REGISTRE', 'Période invalide (AAAA-MM).');
  const [a, m] = periode.split('-').map(Number);
  const suivant = m === 12 ? `${a + 1}-01` : `${a}-${String(m + 1).padStart(2, '0')}`;
  return { debut: `${periode}-01`, fin: `${suivant}-01` };
}

export function calculerReleve(ops: readonly OperationCommission[], clientsActifs: number, conv: ConditionsConvention): CalculReleve {
  const commissions = ops
    .filter((o) => TYPE_COMMISSION[o.type] && o.frais > 0)
    .map((o) => ({ operation_id: o.id, type: TYPE_COMMISSION[o.type], montant_base: o.montant, commission: o.frais, part_ntemo: partNtemo(o.frais, conv.part_ntemo_pct) }));
  const lignes: Omit<LigneReleve, 'rang'>[] = [];
  for (const type of ['TOUR_TONTINE', 'RETRAIT_COLLECTE'] as const) {
    const de = commissions.filter((c) => c.type === type);
    if (!de.length) continue;
    const total = de.reduce((s, c) => s + c.commission, 0);
    const part = de.reduce((s, c) => s + c.part_ntemo, 0);
    lignes.push({
      libelle: LIBELLE_COMMISSION[type][0],
      quantite: 1,
      prix_unitaire_ht: part,
      montant_ht: part,
      detail: `${de.length} ${LIBELLE_COMMISSION[type][1]}, ${fcfa(total)} de commissions prélevées, part NTÊMO ${conv.part_ntemo_pct.toLocaleString('fr-FR')} %`,
    });
  }
  if (conv.licence_mode === 'FORFAIT' || conv.licence_mode === 'MIXTE') {
    lignes.push({ libelle: 'Licence de la plateforme : forfait mensuel', quantite: 1, prix_unitaire_ht: conv.licence_forfait_mensuel, montant_ht: conv.licence_forfait_mensuel, detail: null });
  }
  if (conv.licence_mode === 'VOLUME' || conv.licence_mode === 'MIXTE') {
    lignes.push({
      libelle: 'Licence de la plateforme : clients actifs',
      quantite: clientsActifs,
      prix_unitaire_ht: conv.licence_prix_par_client,
      montant_ht: clientsActifs * conv.licence_prix_par_client,
      detail: 'Client actif : compte d’épargne ayant enregistré au moins un mouvement dans le mois.',
    });
  }
  const total_commissions = commissions.reduce((s, c) => s + c.commission, 0);
  const part = commissions.reduce((s, c) => s + c.part_ntemo, 0);
  return {
    commissions,
    lignes: lignes.map((l, i) => ({ ...l, rang: i + 1 })),
    total_commissions,
    part_ntemo: part,
    montant_ht: lignes.reduce((s, l) => s + l.montant_ht, 0),
  };
}

/** TVA arrondie au franc le plus proche. */
export function montantTva(ht: number, taux: number): number {
  return Math.round(ht * taux);
}

export function numeroFacture(annee: number, rang: number): string {
  return `NTF-${annee}-${String(rang).padStart(5, '0')}`;
}

// ---------------------------------------------------------------- Lecture

export type StatutReleve = 'BROUILLON' | 'ENVOYE' | 'VALIDE' | 'CONTESTE' | 'ANNULE';

export interface ReleveVue {
  id: string;
  emf_id: string;
  periode: string;
  statut: StatutReleve;
  convention_reference: string;
  part_ntemo_pct: number;
  total_commissions: number;
  part_ntemo: number;
  montant_ht: number;
  etabli_par_nom: string;
  etabli_le: string;
  envoye_le: string | null;
  decide_par_nom: string | null;
  decide_le: string | null;
  motif_contestation: string | null;
  motif_annulation: string | null;
  facture_id: string | null;
  facture_numero: string | null;
}

export interface FactureVue {
  id: string;
  numero: string;
  emf_id: string;
  releve_id: string;
  periode: string;
  date_emission: string;
  date_echeance: string;
  montant_ht: number;
  taux_tva: number;
  montant_tva: number;
  montant_ttc: number;
  emetteur: Record<string, unknown>;
  destinataire: Record<string, unknown>;
  statut: 'EMISE' | 'PAYEE' | 'ANNULEE';
  payee_le: string | null;
  reference_paiement: string | null;
  motif_annulation: string | null;
  modifie_par_nom: string | null;
  /** Total des avoirs émis sur cette facture. */
  avoirs_ht: number;
  avoirs_ttc: number;
  /** Part des avoirs émise avant le paiement : elle a réduit la somme à payer (le reste est à rembourser). */
  avoirs_avant_paiement_ttc: number;
  /** Avoirs d'autres factures, déduits de celle-ci. */
  deductions_ttc: number;
}

export interface AvoirVue {
  id: string;
  numero: string;
  facture_id: string;
  facture_numero: string;
  emf_id: string;
  date_emission: string;
  total: boolean;
  motif: string;
  montant_ht: number;
  taux_tva: number;
  montant_tva: number;
  montant_ttc: number;
  a_rembourser: boolean;
  emetteur: Record<string, unknown>;
  destinataire: Record<string, unknown>;
  emis_par_nom: string;
  /** Règlement d'un avoir à rembourser ; null tant qu'il n'est pas enregistré. */
  reglement_mode: 'REMBOURSEMENT' | 'DEDUCTION' | null;
  regle_le: string | null;
  reglement_reference: string | null;
  deduit_facture_id: string | null;
  deduit_facture_numero: string | null;
}

export interface DeductionVue {
  avoir_id: string;
  numero: string;
  montant_ttc: number;
}

const date = (col: string) => `to_char(${col} AT TIME ZONE '${FUSEAU}', 'YYYY-MM-DD"T"HH24:MI:SS')`;
const COLONNES_RELEVE = `r.id, r.emf_id, r.periode, r.statut, r.convention_reference, r.part_ntemo_pct::float8 AS part_ntemo_pct, r.total_commissions,
  r.part_ntemo, r.montant_ht, r.etabli_par_nom, ${date('r.etabli_le')} AS etabli_le, ${date('r.envoye_le')} AS envoye_le, r.decide_par_nom,
  ${date('r.decide_le')} AS decide_le, r.motif_contestation, r.motif_annulation, f.id AS facture_id, f.numero AS facture_numero`;
const COLONNES_FACTURE = `id, numero, emf_id, releve_id, periode, to_char(date_emission, 'YYYY-MM-DD') AS date_emission,
  to_char(date_echeance, 'YYYY-MM-DD') AS date_echeance, montant_ht, taux_tva::float8 AS taux_tva, montant_tva, montant_ttc, emetteur, destinataire,
  statut, to_char(payee_le, 'YYYY-MM-DD') AS payee_le, reference_paiement, motif_annulation, modifie_par_nom,
  (SELECT coalesce(sum(a.montant_ht), 0) FROM avoirs a WHERE a.facture_id = factures.id)::bigint AS avoirs_ht,
  (SELECT coalesce(sum(a.montant_ttc), 0) FROM avoirs a WHERE a.facture_id = factures.id)::bigint AS avoirs_ttc,
  (SELECT coalesce(sum(a.montant_ttc), 0) FROM avoirs a WHERE a.facture_id = factures.id AND NOT a.a_rembourser)::bigint AS avoirs_avant_paiement_ttc,
  (SELECT coalesce(sum(r.montant_ttc), 0) FROM reglements_avoirs r WHERE r.facture_id = factures.id)::bigint AS deductions_ttc`;
const COLONNES_AVOIR = `a.id, a.numero, a.facture_id, f.numero AS facture_numero, a.emf_id, to_char(a.date_emission, 'YYYY-MM-DD') AS date_emission,
  a.total, a.motif, a.montant_ht, a.taux_tva::float8 AS taux_tva, a.montant_tva, a.montant_ttc, a.a_rembourser, a.emetteur, a.destinataire, a.emis_par_nom,
  g.mode AS reglement_mode, to_char(g.regle_le, 'YYYY-MM-DD') AS regle_le, g.reference AS reglement_reference,
  g.facture_id AS deduit_facture_id, fd.numero AS deduit_facture_numero`;
const SOURCE_AVOIR = `avoirs a JOIN factures f ON f.id = a.facture_id
  LEFT JOIN reglements_avoirs g ON g.avoir_id = a.id LEFT JOIN factures fd ON fd.id = g.facture_id`;

type Requeteur = Pool | Client;

/** Opérations à commission du mois, pas encore incluses dans un relevé, et nombre de clients actifs. */
async function donneesPeriode(c: Requeteur, emfId: string, periode: string): Promise<{ ops: OperationCommission[]; clientsActifs: number }> {
  const { debut, fin } = bornesPeriode(periode);
  const dansPeriode = (col: string) => `${col} >= ($2::date)::timestamp AT TIME ZONE '${FUSEAU}' AND ${col} < ($3::date)::timestamp AT TIME ZONE '${FUSEAU}'`;
  const ops = await c.query<OperationCommission>(
    `SELECT o.id, o.type, o.montant, o.frais FROM operations o
      WHERE o.emf_id = $1 AND o.statut = 'REUSSIE' AND o.type IN ('VERSEMENT_TOUR', 'RETRAIT_COLLECTE') AND o.frais > 0
        AND ${dansPeriode('o.terminee_le')} AND NOT EXISTS (SELECT 1 FROM commissions k WHERE k.operation_id = o.id)
      ORDER BY o.terminee_le`,
    [emfId, debut, fin],
  );
  const actifs = await c.query<{ n: number }>(
    `SELECT count(DISTINCT cp.id)::int AS n FROM comptes cp JOIN ecritures e ON e.compte_id = cp.id
      WHERE cp.emf_id = $1 AND cp.type = 'EPARGNE_CLIENT' AND ${dansPeriode('e.cree_le')}`,
    [emfId, debut, fin],
  );
  return { ops: ops.rows, clientsActifs: actifs.rows[0].n };
}

/** Aperçu du relevé d'un mois, calculé à l'instant (rien n'est enregistré). */
export async function apercuReleve(pool: Pool, emfId: string, periode: string, conv: ConditionsConvention): Promise<CalculReleve & { clients_actifs: number }> {
  const d = await donneesPeriode(pool, emfId, periode);
  const calcul = calculerReleve(d.ops, d.clientsActifs, conv);
  return { ...calcul, clients_actifs: d.clientsActifs };
}

export async function listerReleves(pool: Pool, f: { emfId: string | null; periode?: string | null; masquerBrouillons?: boolean }): Promise<ReleveVue[]> {
  const r = await pool.query<ReleveVue>(
    `SELECT ${COLONNES_RELEVE} FROM releves_commissions r LEFT JOIN factures f ON f.releve_id = r.id
      WHERE ($1::text IS NULL OR r.emf_id = $1) AND ($2::text IS NULL OR r.periode = $2) AND (NOT $3 OR r.statut <> 'BROUILLON')
      ORDER BY r.periode DESC, r.emf_id, r.etabli_le DESC`,
    [f.emfId, f.periode ?? null, !!f.masquerBrouillons],
  );
  return r.rows;
}

export interface DetailReleve {
  releve: ReleveVue;
  lignes: LigneReleve[];
  commissions: { operation_id: string; type: TypeCommission; montant_base: number; commission: number; part_ntemo: number; terminee_le: string; contexte_id: string | null }[];
}

export async function detailReleve(pool: Pool, id: string, emfId: string | null, masquerBrouillons = false): Promise<DetailReleve | null> {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return null;
  const r = (await pool.query<ReleveVue>(`SELECT ${COLONNES_RELEVE} FROM releves_commissions r LEFT JOIN factures f ON f.releve_id = r.id WHERE r.id = $1`, [id])).rows[0];
  if (!r || (emfId && r.emf_id !== emfId) || (masquerBrouillons && r.statut === 'BROUILLON')) return null;
  const [lignes, commissions] = await Promise.all([
    pool.query<LigneReleve>('SELECT rang, libelle, quantite, prix_unitaire_ht, montant_ht, detail FROM lignes_releve_commissions WHERE releve_id = $1 ORDER BY rang', [id]),
    pool.query(
      `SELECT k.operation_id, k.type, k.montant_base, k.commission, k.part_ntemo, ${date('o.terminee_le')} AS terminee_le, o.contexte_id
         FROM commissions k JOIN operations o ON o.id = k.operation_id WHERE k.releve_id = $1 ORDER BY o.terminee_le`,
      [id],
    ),
  ]);
  return { releve: r, lignes: lignes.rows, commissions: commissions.rows };
}

export async function listerFactures(pool: Pool, emfId: string | null): Promise<FactureVue[]> {
  const r = await pool.query<FactureVue>(`SELECT ${COLONNES_FACTURE} FROM factures WHERE $1::text IS NULL OR emf_id = $1 ORDER BY annee DESC, rang DESC`, [emfId]);
  return r.rows;
}

export async function detailFacture(
  pool: Pool,
  id: string,
  emfId: string | null,
): Promise<{ facture: FactureVue; lignes: Omit<LigneReleve, 'detail'>[]; avoirs: AvoirVue[]; deductions: DeductionVue[] } | null> {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return null;
  const f = (await pool.query<FactureVue>(`SELECT ${COLONNES_FACTURE} FROM factures WHERE id = $1`, [id])).rows[0];
  if (!f || (emfId && f.emf_id !== emfId)) return null;
  const [lignes, avoirs, deductions] = await Promise.all([
    pool.query('SELECT rang, libelle, quantite, prix_unitaire_ht, montant_ht FROM lignes_facture WHERE facture_id = $1 ORDER BY rang', [id]),
    pool.query<AvoirVue>(`SELECT ${COLONNES_AVOIR} FROM ${SOURCE_AVOIR} WHERE a.facture_id = $1 ORDER BY a.annee, a.rang`, [id]),
    pool.query<DeductionVue>(
      `SELECT a.id AS avoir_id, a.numero, g.montant_ttc FROM reglements_avoirs g JOIN avoirs a ON a.id = g.avoir_id WHERE g.facture_id = $1 ORDER BY a.annee, a.rang`,
      [id],
    ),
  ]);
  return { facture: f, lignes: lignes.rows, avoirs: avoirs.rows, deductions: deductions.rows };
}

export async function listerAvoirs(pool: Pool, emfId: string | null): Promise<AvoirVue[]> {
  const r = await pool.query<AvoirVue>(
    `SELECT ${COLONNES_AVOIR} FROM ${SOURCE_AVOIR} WHERE $1::text IS NULL OR a.emf_id = $1 ORDER BY a.annee DESC, a.rang DESC`,
    [emfId],
  );
  return r.rows;
}

export async function detailAvoir(pool: Pool, id: string, emfId: string | null): Promise<AvoirVue | null> {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return null;
  const a = (await pool.query<AvoirVue>(`SELECT ${COLONNES_AVOIR} FROM ${SOURCE_AVOIR} WHERE a.id = $1`, [id])).rows[0];
  return !a || (emfId && a.emf_id !== emfId) ? null : a;
}

// ---------------------------------------------------------------- Cycle du relevé et de la facture

function traduire(e: unknown): never {
  const err = e as { code?: string; constraint?: string; message?: string };
  if (err.code === '23505' && err.constraint === 'releves_uniques') throw new ErreurRegistre('REGLE_REGISTRE', 'Un relevé existe déjà pour cet EMF et ce mois (l’annuler pour en établir un autre).');
  if (err.code === '23505' && err.constraint === 'commissions_pkey') throw new ErreurRegistre('REGLE_REGISTRE', 'Une opération figure déjà dans un autre relevé.');
  if (err.message?.startsWith('REGISTRE:')) throw new ErreurRegistre('REGLE_REGISTRE', err.message.slice('REGISTRE: '.length));
  throw e;
}

async function verrouillerReleve(c: Client, id: string): Promise<ReleveVue> {
  const r = (await c.query<ReleveVue>(`SELECT ${COLONNES_RELEVE} FROM releves_commissions r LEFT JOIN factures f ON f.releve_id = r.id WHERE r.id = $1 FOR UPDATE OF r`, [id])).rows[0];
  if (!r) throw new ErreurRegistre('OPERATION_INTROUVABLE', 'Relevé introuvable.');
  return r;
}

/** Établit (enregistre) le relevé d'un mois terminé, à l'état de brouillon. */
export async function etablirReleve(pool: Pool, emfId: string, periode: string, aujourdhui: string, conv: ConditionsConvention, par: Personne): Promise<{ id: string; montant_ht: number }> {
  if (periode >= aujourdhui.slice(0, 7)) throw new ErreurRegistre('REGLE_REGISTRE', 'Un relevé ne s’établit que pour un mois terminé.');
  try {
    return await enTransaction(pool, async (c) => {
      const d = await donneesPeriode(c, emfId, periode);
      const calc = calculerReleve(d.ops, d.clientsActifs, conv);
      const id = (
        await c.query<{ id: string }>(
          `INSERT INTO releves_commissions (emf_id, periode, convention_reference, part_ntemo_pct, total_commissions, part_ntemo, montant_ht, etabli_par, etabli_par_nom)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9) RETURNING id`,
          [emfId, periode, conv.reference, conv.part_ntemo_pct, calc.total_commissions, calc.part_ntemo, calc.montant_ht, par.uid, par.nom],
        )
      ).rows[0].id;
      for (const l of calc.lignes) {
        await c.query('INSERT INTO lignes_releve_commissions (releve_id, rang, libelle, quantite, prix_unitaire_ht, montant_ht, detail) VALUES ($1, $2, $3, $4, $5, $6, $7)', [
          id, l.rang, l.libelle, l.quantite, l.prix_unitaire_ht, l.montant_ht, l.detail,
        ]);
      }
      for (const k of calc.commissions) {
        await c.query('INSERT INTO commissions (operation_id, releve_id, type, montant_base, commission, part_ntemo) VALUES ($1, $2, $3, $4, $5, $6)', [
          k.operation_id, id, k.type, k.montant_base, k.commission, k.part_ntemo,
        ]);
      }
      return { id, montant_ht: calc.montant_ht };
    });
  } catch (e) {
    if (e instanceof ErreurRegistre) throw e;
    traduire(e);
  }
}

export async function envoyerReleve(pool: Pool, id: string): Promise<ReleveVue> {
  try {
    return await enTransaction(pool, async (c) => {
      const r = await verrouillerReleve(c, id);
      if (r.statut !== 'BROUILLON') throw new ErreurRegistre('REGLE_REGISTRE', 'Seul un relevé en brouillon peut être envoyé.');
      await c.query(`UPDATE releves_commissions SET statut = 'ENVOYE', envoye_le = now() WHERE id = $1`, [id]);
      return { ...r, statut: 'ENVOYE' as const };
    });
  } catch (e) {
    if (e instanceof ErreurRegistre) throw e;
    traduire(e);
  }
}

/** Annule un relevé (brouillon, envoyé ou contesté) : ses opérations redeviennent facturables. */
export async function annulerReleve(pool: Pool, id: string, motif: string): Promise<ReleveVue> {
  if (motif.trim().length < 10) throw new ErreurRegistre('REGLE_REGISTRE', 'Motif d’annulation trop court (10 caractères minimum).');
  try {
    return await enTransaction(pool, async (c) => {
      const r = await verrouillerReleve(c, id);
      if (!['BROUILLON', 'ENVOYE', 'CONTESTE'].includes(r.statut)) throw new ErreurRegistre('REGLE_REGISTRE', `Un relevé ${r.statut === 'VALIDE' ? 'validé (facturé)' : 'annulé'} ne peut plus être annulé.`);
      await c.query(`UPDATE releves_commissions SET statut = 'ANNULE', motif_annulation = $2 WHERE id = $1`, [id, motif.trim()]);
      await c.query('DELETE FROM commissions WHERE releve_id = $1', [id]);
      return { ...r, statut: 'ANNULE' as const };
    });
  } catch (e) {
    if (e instanceof ErreurRegistre) throw e;
    traduire(e);
  }
}

export interface ContexteFacture {
  emetteur: Record<string, unknown> & { delai_paiement_jours: number };
  destinataire: Record<string, unknown>;
  taux_tva: number;
  aujourdhui: string;
}

/**
 * Décision de l'EMF sur un relevé envoyé. Validation : la facture est émise dans la même transaction,
 * avec le numéro suivant de l'année (réservé sous verrou : deux validations simultanées obtiennent deux
 * numéros consécutifs). Contestation : motif obligatoire ; NTÊMO annulera puis établira un relevé corrigé.
 */
export async function deciderReleve(
  pool: Pool,
  id: string,
  emfId: string,
  decision: { valider: true } | { valider: false; motif: string },
  par: Personne,
  ctx: ContexteFacture,
): Promise<{ statut: StatutReleve; facture: { id: string; numero: string; montant_ttc: number } | null }> {
  if (!decision.valider && decision.motif.trim().length < 20) throw new ErreurRegistre('REGLE_REGISTRE', 'Motif de contestation trop court (20 caractères minimum).');
  try {
    return await enTransaction(pool, async (c) => {
      const r = await verrouillerReleve(c, id);
      if (r.emf_id !== emfId) throw new ErreurRegistre('OPERATION_INTROUVABLE', 'Relevé introuvable.');
      if (r.statut !== 'ENVOYE') throw new ErreurRegistre('REGLE_REGISTRE', 'Ce relevé n’attend pas de décision.');
      if (!decision.valider) {
        await c.query(`UPDATE releves_commissions SET statut = 'CONTESTE', motif_contestation = $2, decide_par = $3, decide_par_nom = $4, decide_le = now() WHERE id = $1`, [
          id, decision.motif.trim(), par.uid, par.nom,
        ]);
        return { statut: 'CONTESTE' as const, facture: null };
      }
      await c.query(`UPDATE releves_commissions SET statut = 'VALIDE', decide_par = $2, decide_par_nom = $3, decide_le = now() WHERE id = $1`, [id, par.uid, par.nom]);
      const annee = Number(ctx.aujourdhui.slice(0, 4));
      const rang = (
        await c.query<{ dernier: number }>(
          `INSERT INTO compteurs_factures (annee, dernier) VALUES ($1, 1)
           ON CONFLICT (annee) DO UPDATE SET dernier = compteurs_factures.dernier + 1 RETURNING dernier`,
          [annee],
        )
      ).rows[0].dernier;
      const tva = montantTva(r.montant_ht, ctx.taux_tva);
      const echeance = new Date(`${ctx.aujourdhui}T12:00:00Z`);
      echeance.setUTCDate(echeance.getUTCDate() + Math.max(0, Math.round(ctx.emetteur.delai_paiement_jours)));
      const numero = numeroFacture(annee, rang);
      const facture = (
        await c.query<{ id: string }>(
          `INSERT INTO factures (numero, annee, rang, emf_id, releve_id, periode, date_emission, date_echeance, montant_ht, taux_tva, montant_tva, montant_ttc, emetteur, destinataire)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14) RETURNING id`,
          [
            numero, annee, rang, r.emf_id, id, r.periode, ctx.aujourdhui, echeance.toISOString().slice(0, 10), r.montant_ht, ctx.taux_tva, tva, r.montant_ht + tva,
            JSON.stringify(ctx.emetteur), JSON.stringify(ctx.destinataire),
          ],
        )
      ).rows[0].id;
      await c.query(
        `INSERT INTO lignes_facture (facture_id, rang, libelle, quantite, prix_unitaire_ht, montant_ht)
         SELECT $1, rang, libelle, quantite, prix_unitaire_ht, montant_ht FROM lignes_releve_commissions WHERE releve_id = $2`,
        [facture, id],
      );
      return { statut: 'VALIDE' as const, facture: { id: facture, numero, montant_ttc: r.montant_ht + tva } };
    });
  } catch (e) {
    if (e instanceof ErreurRegistre) throw e;
    traduire(e);
  }
}

export async function marquerPayee(pool: Pool, id: string, payeeLe: string, reference: string, par: Personne): Promise<void> {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(payeeLe)) throw new ErreurRegistre('REGLE_REGISTRE', 'Date de paiement invalide.');
  if (reference.trim().length < 3) throw new ErreurRegistre('REGLE_REGISTRE', 'Référence du paiement obligatoire (virement, chèque…).');
  try {
    const r = await pool.query(
      `UPDATE factures SET statut = 'PAYEE', payee_le = $2, reference_paiement = $3, modifie_par_nom = $4 WHERE id = $1 AND statut = 'EMISE' AND $2::date >= date_emission`,
      [id, payeeLe, reference.trim(), par.nom],
    );
    if (!r.rowCount) throw new ErreurRegistre('REGLE_REGISTRE', 'Facture introuvable, déjà payée ou annulée, ou date de paiement antérieure à l’émission.');
  } catch (e) {
    if (e instanceof ErreurRegistre) throw e;
    traduire(e);
  }
}

export function numeroAvoir(annee: number, rang: number): string {
  return `AV-${annee}-${String(rang).padStart(5, '0')}`;
}

/**
 * Émet un avoir sur une facture [FAC-05]. `montantHt` null : avoir total (annulation de la facture).
 * - Facture non payée : l'avoir réduit ce qui est dû ; s'il couvre tout le montant, la facture passe à ANNULEE.
 * - Facture déjà réduite par une déduction : l'avoir qui couvre exactement le reste la solde (PAYEE).
 * - Facture payée : l'avoir est une somme que NTÊMO doit à l'EMF (a_rembourser).
 * La TVA de l'avoir qui solde la facture est calculée par différence : la somme des avoirs
 * retombe exactement sur la TVA de la facture, sans écart d'arrondi.
 */
export async function emettreAvoir(
  pool: Pool,
  p: { factureId: string; montantHt: number | null; motif: string; aujourdhui: string; par: Personne },
): Promise<{ id: string; numero: string; montant_ttc: number; facture_statut: FactureVue['statut']; a_rembourser: boolean }> {
  const motif = p.motif.trim();
  if (motif.length < 20) throw new ErreurRegistre('REGLE_REGISTRE', 'Motif de l’avoir trop court (20 caractères minimum).');
  if (p.montantHt !== null && (!Number.isSafeInteger(p.montantHt) || p.montantHt <= 0)) {
    throw new ErreurRegistre('MONTANT_INVALIDE', 'Le montant de l’avoir doit être un entier positif (FCFA hors taxes).');
  }
  if (!/^[0-9a-f-]{36}$/i.test(p.factureId)) throw new ErreurRegistre('OPERATION_INTROUVABLE', 'Facture introuvable.');
  try {
    return await enTransaction(pool, async (c) => {
      const f = (await c.query<FactureVue>(`SELECT ${COLONNES_FACTURE} FROM factures WHERE id = $1 FOR UPDATE`, [p.factureId])).rows[0];
      if (!f) throw new ErreurRegistre('OPERATION_INTROUVABLE', 'Facture introuvable.');
      const resteHt = f.montant_ht - f.avoirs_ht;
      const dejaTva = (await c.query<{ t: number }>('SELECT coalesce(sum(montant_tva), 0)::bigint AS t FROM avoirs WHERE facture_id = $1', [f.id])).rows[0].t;
      if (f.statut === 'ANNULEE' && (f.avoirs_ht > 0 || p.montantHt !== null)) {
        throw new ErreurRegistre('REGLE_REGISTRE', 'Cette facture est annulée : seul un avoir total de régularisation est possible, une seule fois.');
      }
      if (resteHt <= 0) throw new ErreurRegistre('REGLE_REGISTRE', 'Cette facture est déjà entièrement couverte par des avoirs.');
      const total = p.montantHt === null;
      if (total && f.avoirs_ht > 0) throw new ErreurRegistre('REGLE_REGISTRE', 'Des avoirs partiels existent déjà : établissez un avoir partiel pour le reste.');
      const ht = p.montantHt ?? f.montant_ht;
      if (ht > resteHt) throw new ErreurRegistre('REGLE_REGISTRE', `L’avoir ne peut pas dépasser le reste de la facture (${resteHt} FCFA HT).`);
      const solde = ht === resteHt;
      const tva = solde ? f.montant_tva - dejaTva : Math.min(montantTva(ht, f.taux_tva), f.montant_tva - dejaTva);

      if (f.statut === 'EMISE' && f.deductions_ttc > 0 && ht + tva > f.montant_ttc - f.avoirs_ttc - f.deductions_ttc) {
        throw new ErreurRegistre(
          'REGLE_REGISTRE',
          'Un autre avoir a déjà été déduit de cette facture : cet avoir dépasse ce qu’il reste à payer. Enregistrez d’abord le paiement, l’avoir sera alors à rembourser.',
        );
      }

      const annee = Number(p.aujourdhui.slice(0, 4));
      const rang = (
        await c.query<{ dernier: number }>(
          `INSERT INTO compteurs_avoirs (annee, dernier) VALUES ($1, 1)
           ON CONFLICT (annee) DO UPDATE SET dernier = compteurs_avoirs.dernier + 1 RETURNING dernier`,
          [annee],
        )
      ).rows[0].dernier;
      const numero = numeroAvoir(annee, rang);
      const aRembourser = f.statut === 'PAYEE';
      const id = (
        await c.query<{ id: string }>(
          `INSERT INTO avoirs (numero, annee, rang, facture_id, emf_id, date_emission, total, motif, montant_ht, taux_tva, montant_tva, montant_ttc,
                               a_rembourser, emetteur, destinataire, emis_par, emis_par_nom)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17) RETURNING id`,
          [
            numero, annee, rang, f.id, f.emf_id, p.aujourdhui, total, motif, ht, f.taux_tva, tva, ht + tva, aRembourser,
            JSON.stringify(f.emetteur), JSON.stringify(f.destinataire), p.par.uid, p.par.nom,
          ],
        )
      ).rows[0].id;
      let statut = f.statut;
      if (f.statut === 'EMISE' && solde) {
        await c.query(`UPDATE factures SET statut = 'ANNULEE', motif_annulation = $2, modifie_par_nom = $3 WHERE id = $1`, [
          f.id, `Avoir ${numero} : ${motif}`, p.par.nom,
        ]);
        statut = 'ANNULEE';
      } else if (f.statut === 'EMISE' && f.deductions_ttc > 0 && ht + tva === f.montant_ttc - f.avoirs_ttc - f.deductions_ttc) {
        // Avoirs et déductions couvrent tout : il n'y a plus rien à payer.
        await c.query(`UPDATE factures SET statut = 'PAYEE', payee_le = $2, reference_paiement = $3, modifie_par_nom = $4 WHERE id = $1`, [
          f.id, p.aujourdhui, `Soldée par l’avoir ${numero}`, p.par.nom,
        ]);
        statut = 'PAYEE';
      }
      return { id, numero, montant_ttc: ht + tva, facture_statut: statut, a_rembourser: aRembourser };
    });
  } catch (e) {
    if (e instanceof ErreurRegistre) throw e;
    traduire(e);
  }
}

/** Annuler une facture émise et non payée = émettre son avoir total (son numéro reste attribué). */
export async function annulerFacture(pool: Pool, id: string, motif: string, par: Personne, aujourdhui: string) {
  const f = (await pool.query<{ statut: string }>('SELECT statut FROM factures WHERE id = $1', [id])).rows[0];
  if (!f || f.statut !== 'EMISE') throw new ErreurRegistre('REGLE_REGISTRE', 'Seule une facture émise et non payée peut être annulée. Pour une facture payée, établissez un avoir.');
  return emettreAvoir(pool, { factureId: id, montantHt: null, motif, aujourdhui, par });
}

/**
 * Enregistre le règlement d'un avoir à rembourser, en une fois et pour son montant entier.
 * Déduction qui solde la facture choisie : celle-ci passe à PAYEE, avec l'avoir pour référence.
 */
export async function reglerAvoir(
  pool: Pool,
  avoirId: string,
  reglement: { mode: 'REMBOURSEMENT'; regleLe: string; reference: string } | { mode: 'DEDUCTION'; factureId: string },
  par: Personne,
  aujourdhui: string,
): Promise<{ facture_soldee: boolean }> {
  const uuid = /^[0-9a-f-]{36}$/i;
  if (!uuid.test(avoirId)) throw new ErreurRegistre('OPERATION_INTROUVABLE', 'Avoir introuvable.');
  const regleLe = reglement.mode === 'REMBOURSEMENT' ? reglement.regleLe : aujourdhui;
  if (reglement.mode === 'REMBOURSEMENT') {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(regleLe) || regleLe > aujourdhui) throw new ErreurRegistre('REGLE_REGISTRE', 'Date de remboursement invalide ou dans le futur.');
    if (reglement.reference.trim().length < 3) throw new ErreurRegistre('REGLE_REGISTRE', 'Référence du remboursement obligatoire (virement, chèque…).');
  } else if (!uuid.test(reglement.factureId)) throw new ErreurRegistre('OPERATION_INTROUVABLE', 'Facture introuvable.');
  const factureId = reglement.mode === 'DEDUCTION' ? reglement.factureId : null;
  try {
    return await enTransaction(pool, async (c) => {
      const a = (await c.query<{ numero: string; montant_ttc: number }>('SELECT numero, montant_ttc FROM avoirs WHERE id = $1', [avoirId])).rows[0];
      if (!a) throw new ErreurRegistre('OPERATION_INTROUVABLE', 'Avoir introuvable.');
      if (factureId && !(await c.query('SELECT 1 FROM factures WHERE id = $1', [factureId])).rowCount) throw new ErreurRegistre('OPERATION_INTROUVABLE', 'Facture introuvable.');
      await c.query(
        `INSERT INTO reglements_avoirs (avoir_id, mode, facture_id, montant_ttc, regle_le, reference, par, par_nom) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
        [avoirId, reglement.mode, factureId, a.montant_ttc, regleLe, reglement.mode === 'REMBOURSEMENT' ? reglement.reference.trim() : null, par.uid, par.nom],
      );
      if (!factureId) return { facture_soldee: false };
      const f = (await c.query<FactureVue>(`SELECT ${COLONNES_FACTURE} FROM factures WHERE id = $1`, [factureId])).rows[0];
      if (f.montant_ttc - f.avoirs_ttc - f.deductions_ttc > 0) return { facture_soldee: false };
      await c.query(`UPDATE factures SET statut = 'PAYEE', payee_le = $2, reference_paiement = $3, modifie_par_nom = $4 WHERE id = $1`, [
        factureId, aujourdhui, `Déduction de l’avoir ${a.numero}`, par.nom,
      ]);
      return { facture_soldee: true };
    });
  } catch (e) {
    if (e instanceof ErreurRegistre) throw e;
    if ((e as { constraint?: string }).constraint === 'reglements_avoirs_pkey') throw new ErreurRegistre('REGLE_REGISTRE', 'Cet avoir est déjà réglé.');
    traduire(e);
  }
}
