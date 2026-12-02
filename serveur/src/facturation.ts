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
}

const date = (col: string) => `to_char(${col} AT TIME ZONE '${FUSEAU}', 'YYYY-MM-DD"T"HH24:MI:SS')`;
const COLONNES_RELEVE = `r.id, r.emf_id, r.periode, r.statut, r.convention_reference, r.part_ntemo_pct::float8 AS part_ntemo_pct, r.total_commissions,
  r.part_ntemo, r.montant_ht, r.etabli_par_nom, ${date('r.etabli_le')} AS etabli_le, ${date('r.envoye_le')} AS envoye_le, r.decide_par_nom,
  ${date('r.decide_le')} AS decide_le, r.motif_contestation, r.motif_annulation, f.id AS facture_id, f.numero AS facture_numero`;
const COLONNES_FACTURE = `id, numero, emf_id, releve_id, periode, to_char(date_emission, 'YYYY-MM-DD') AS date_emission,
  to_char(date_echeance, 'YYYY-MM-DD') AS date_echeance, montant_ht, taux_tva::float8 AS taux_tva, montant_tva, montant_ttc, emetteur, destinataire,
  statut, to_char(payee_le, 'YYYY-MM-DD') AS payee_le, reference_paiement, motif_annulation, modifie_par_nom`;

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

export async function detailFacture(pool: Pool, id: string, emfId: string | null): Promise<{ facture: FactureVue; lignes: Omit<LigneReleve, 'detail'>[] } | null> {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return null;
  const f = (await pool.query<FactureVue>(`SELECT ${COLONNES_FACTURE} FROM factures WHERE id = $1`, [id])).rows[0];
  if (!f || (emfId && f.emf_id !== emfId)) return null;
  const lignes = await pool.query('SELECT rang, libelle, quantite, prix_unitaire_ht, montant_ht FROM lignes_facture WHERE facture_id = $1 ORDER BY rang', [id]);
  return { facture: f, lignes: lignes.rows };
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

/** Annulation d'une facture émise : son numéro reste attribué (pas de trou) ; un avoir sera nécessaire en comptabilité. */
export async function annulerFacture(pool: Pool, id: string, motif: string, par: Personne): Promise<void> {
  if (motif.trim().length < 20) throw new ErreurRegistre('REGLE_REGISTRE', 'Motif d’annulation trop court (20 caractères minimum).');
  try {
    const r = await pool.query(`UPDATE factures SET statut = 'ANNULEE', motif_annulation = $2, modifie_par_nom = $3 WHERE id = $1 AND statut = 'EMISE'`, [id, motif.trim(), par.nom]);
    if (!r.rowCount) throw new ErreurRegistre('REGLE_REGISTRE', 'Seule une facture émise et non payée peut être annulée.');
  } catch (e) {
    if (e instanceof ErreurRegistre) throw e;
    traduire(e);
  }
}
