/**
 * Coffres d'épargne dans le registre [COF-01..04] et déblocage anticipé [RG-08] (sql/006_coffres.sql).
 *
 * L'argent ne fait que passer du compte d'épargne au coffre et inversement : ce sont des virements
 * internes, comptabilisés aussitôt. Seul le déblocage anticipé d'un coffre bloqué attend le délai
 * fixé par l'EMF ; pendant ce délai, la somme reste dans le coffre et aucun autre retrait n'est permis.
 */
import { enTransaction, type Client, type Pool } from './base.ts';
import { coffreLibre, fraisAnticipe, type NouveauCoffre, type ParametresDeblocage } from './coffreClient.ts';
import {
  comptabiliser,
  compteDuClient,
  compteTechnique,
  creerOperation,
  ErreurRegistre,
  ouvrirCompte,
  traduire,
  type Initiateur,
  type Mouvement,
  type Operation,
} from './registre.ts';

export interface Coffre {
  id: string;
  compte_id: string;
  emf_id: string;
  utilisateur_id: string;
  nom: string;
  categorie: string;
  montant_objectif: number | null;
  date_cible: string | null;
  est_bloque: boolean;
  statut: 'ACTIF' | 'CLOTURE';
  cree_le: Date;
  solde: number;
}

export interface DemandeDeblocage {
  id: string;
  coffre_id: string;
  montant: number;
  frais: number;
  frais_pct: number;
  delai_jours: number;
  disponible_le: Date;
  statut: 'EN_DELAI' | 'EXECUTEE' | 'ANNULEE';
  operation_id: string | null;
  demandee_le: Date;
}

const COLONNES_COFFRE = `k.id, k.compte_id, k.emf_id, k.utilisateur_id, k.nom, k.categorie, k.montant_objectif,
  k.date_cible::text AS date_cible, k.est_bloque, k.statut, k.cree_le, c.solde`;
const COLONNES_DEMANDE = `d.id, d.coffre_id, d.montant, d.frais, d.frais_pct::float8 AS frais_pct, d.delai_jours,
  d.disponible_le, d.statut, d.operation_id, d.demandee_le`;

/** Coffre du client, verrouillé si demandé (pour sérialiser les retraits et la clôture). */
async function coffreDuClient(c: Client, coffreId: string, emfId: string, uid: string, verrou = false): Promise<Coffre> {
  const r = await c.query<Coffre>(
    `SELECT ${COLONNES_COFFRE} FROM coffres k JOIN comptes c ON c.id = k.compte_id
      WHERE k.id = $1 ${verrou ? 'FOR UPDATE OF k' : ''}`,
    [coffreId],
  );
  const k = r.rows[0];
  if (!k || k.emf_id !== emfId || k.utilisateur_id !== uid) throw new ErreurRegistre('COMPTE_INVALIDE', 'Ce coffre est introuvable.');
  return k;
}

function exigerActif(k: Coffre): void {
  if (k.statut !== 'ACTIF') throw new ErreurRegistre('COMPTE_INVALIDE', 'Ce coffre est clôturé.');
}

async function demandeEnCours(c: Client | Pool, coffreId: string): Promise<DemandeDeblocage | null> {
  const r = await c.query<DemandeDeblocage>(`SELECT ${COLONNES_DEMANDE} FROM demandes_deblocage d WHERE coffre_id = $1 AND statut = 'EN_DELAI'`, [
    coffreId,
  ]);
  return r.rows[0] ?? null;
}

/**
 * Crée un coffre et son compte [COF-01]. Idempotent sur la référence. `limite` = nombre maximum de
 * coffres actifs (null = illimité) ; le compte d'épargne est verrouillé pour que deux créations
 * simultanées ne dépassent pas la limite.
 */
export async function creerCoffre(
  pool: Pool,
  p: NouveauCoffre & { emfId: string; uid: string; compteEpargneId: string; limite: number | null },
): Promise<{ coffre: Coffre; deja: boolean }> {
  return enTransaction(pool, async (c) => {
    const epargne = await compteDuClient(c, p.emfId, p.compteEpargneId);
    if (epargne.titulaire_id !== p.uid) throw new ErreurRegistre('COMPTE_INVALIDE', 'Ce compte n’est pas le vôtre.');
    await c.query('SELECT 1 FROM comptes WHERE id = $1 FOR UPDATE', [epargne.id]);
    const deja = await c.query<{ id: string; utilisateur_id: string }>('SELECT id, utilisateur_id FROM coffres WHERE reference_creation = $1', [
      p.reference,
    ]);
    if (deja.rowCount) {
      if (deja.rows[0].utilisateur_id !== p.uid) throw new ErreurRegistre('CONFLIT_IDEMPOTENCE', 'Référence déjà utilisée.');
      return { coffre: await coffreDuClient(c, deja.rows[0].id, p.emfId, p.uid), deja: true };
    }
    if (epargne.statut !== 'OUVERT') throw new ErreurRegistre('COMPTE_INVALIDE', 'Votre compte d’épargne est gelé.');
    if (p.limite !== null) {
      const n = await c.query<{ n: number }>(`SELECT count(*)::int AS n FROM coffres WHERE emf_id = $1 AND utilisateur_id = $2 AND statut = 'ACTIF'`, [
        p.emfId,
        p.uid,
      ]);
      if (n.rows[0].n >= p.limite) {
        throw new ErreurRegistre('PLAFOND_DEPASSE', `Votre offre permet ${p.limite} coffre${p.limite > 1 ? 's' : ''} à la fois. Clôturez-en un vide ou changez d’offre.`);
      }
    }
    const compte = await ouvrirCompte(c, {
      emfId: p.emfId,
      type: 'COFFRE',
      titulaireType: 'UTILISATEUR',
      titulaireId: p.uid,
      compteParentId: epargne.id,
    });
    try {
      const r = await c.query<{ id: string }>(
        `INSERT INTO coffres (compte_id, emf_id, utilisateur_id, nom, categorie, montant_objectif, date_cible, est_bloque, reference_creation)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9) RETURNING id`,
        [compte.id, p.emfId, p.uid, p.nom, p.categorie, p.objectif, p.date_cible, p.bloque, p.reference],
      );
      return { coffre: await coffreDuClient(c, r.rows[0].id, p.emfId, p.uid), deja: false };
    } catch (e) {
      traduire(e);
    }
  });
}

export interface CoffreAvecDemande extends Coffre {
  demande: DemandeDeblocage | null;
}

/** Coffres actifs du client, du plus ancien au plus récent, avec la demande de déblocage en cours. */
export async function coffresDuClient(pool: Pool, emfId: string, uid: string): Promise<CoffreAvecDemande[]> {
  const r = await pool.query<Coffre>(
    `SELECT ${COLONNES_COFFRE} FROM coffres k JOIN comptes c ON c.id = k.compte_id
      WHERE k.emf_id = $1 AND k.utilisateur_id = $2 AND k.statut = 'ACTIF' ORDER BY k.cree_le, k.id`,
    [emfId, uid],
  );
  if (!r.rowCount) return [];
  const d = await pool.query<DemandeDeblocage>(
    `SELECT ${COLONNES_DEMANDE} FROM demandes_deblocage d WHERE coffre_id = ANY($1::uuid[]) AND statut = 'EN_DELAI'`,
    [r.rows.map((k) => k.id)],
  );
  return r.rows.map((k) => ({ ...k, demande: d.rows.find((x) => x.coffre_id === k.id) ?? null }));
}

/** Verse de l'argent du compte d'épargne vers un coffre [COF-02]. */
export async function alimenterCoffreClient(
  pool: Pool,
  p: { reference: string; emfId: string; uid: string; compteEpargneId: string; coffreId: string; montant: number },
): Promise<{ operation: Operation; deja: boolean }> {
  return enTransaction(pool, async (c) => {
    const k = await coffreDuClient(c, p.coffreId, p.emfId, p.uid);
    const epargne = await compteDuClient(c, p.emfId, p.compteEpargneId);
    if (epargne.titulaire_id !== p.uid) throw new ErreurRegistre('COMPTE_INVALIDE', 'Ce compte n’est pas le vôtre.');
    const res = await creerOperation(
      c,
      {
        reference: p.reference,
        emfId: p.emfId,
        type: 'ALIMENTATION_COFFRE',
        montant: p.montant,
        canal: 'APP',
        initiateur: { type: 'UTILISATEUR', id: p.uid },
        contexte: { type: 'COFFRE', id: k.id },
      },
      [
        { compteId: epargne.id, sens: 'DEBIT', montant: p.montant },
        { compteId: k.compte_id, sens: 'CREDIT', montant: p.montant },
      ],
    );
    if (res.deja) return res;
    exigerActif(k);
    if (epargne.statut !== 'OUVERT') throw new ErreurRegistre('COMPTE_INVALIDE', 'Votre compte d’épargne est gelé.');
    res.operation = (await comptabiliser(c, res.operation.id)).operation;
    return res;
  });
}

/** Écrit le retour de l'argent du coffre vers l'épargne, frais de déblocage anticipé déduits. */
async function virerVersEpargne(
  c: Client,
  k: Coffre,
  p: { reference: string; type: 'DEBLOCAGE_COFFRE' | 'RETRAIT_ANTICIPE_COFFRE'; montant: number; frais: number; initiateur: Initiateur },
): Promise<{ operation: Operation; deja: boolean }> {
  const epargne = await c.query<{ id: string }>('SELECT compte_parent_id AS id FROM comptes WHERE id = $1', [k.compte_id]);
  const mouvements: Mouvement[] = [
    { compteId: k.compte_id, sens: 'DEBIT', montant: p.montant },
    { compteId: epargne.rows[0].id, sens: 'CREDIT', montant: p.montant - p.frais },
  ];
  if (p.frais > 0) mouvements.push({ compteId: (await compteTechnique(c, k.emf_id, 'PRODUITS_EMF')).id, sens: 'CREDIT', montant: p.frais });
  const res = await creerOperation(
    c,
    {
      reference: p.reference,
      emfId: k.emf_id,
      type: p.type,
      montant: p.montant,
      frais: p.frais,
      canal: p.initiateur.type === 'SYSTEME' ? 'SYSTEME' : 'APP',
      initiateur: p.initiateur,
      contexte: { type: 'COFFRE', id: k.id },
    },
    mouvements,
  );
  if (!res.deja) res.operation = (await comptabiliser(c, res.operation.id)).operation;
  return res;
}

export type ResultatRetraitCoffre =
  | { mode: 'IMMEDIAT'; operation: Operation; deja: boolean }
  | { mode: 'ANTICIPE'; demande: DemandeDeblocage; operation: Operation | null; deja: boolean };

/**
 * Retire de l'argent d'un coffre vers l'épargne. Coffre libre : virement immédiat, sans frais.
 * Coffre bloqué avant sa date : demande de déblocage anticipé [RG-08], frais et délai de l'EMF ;
 * exécutée tout de suite si le délai est de 0 jour.
 */
export async function retirerDuCoffre(
  pool: Pool,
  p: { reference: string; emfId: string; uid: string; coffreId: string; montant: number; maintenant: Date; aujourdhui: string; conditions: ParametresDeblocage },
): Promise<ResultatRetraitCoffre> {
  return enTransaction(pool, async (c) => {
    const k = await coffreDuClient(c, p.coffreId, p.emfId, p.uid, true);
    const initiateur: Initiateur = { type: 'UTILISATEUR', id: p.uid };
    // Rejeu d'une demande déjà faite : même réponse, rien de plus.
    const dejaDemande = await c.query<DemandeDeblocage>(`SELECT ${COLONNES_DEMANDE} FROM demandes_deblocage d WHERE reference = $1`, [p.reference]);
    if (dejaDemande.rowCount) {
      const d = dejaDemande.rows[0];
      if (d.coffre_id !== k.id || d.montant !== p.montant) throw new ErreurRegistre('CONFLIT_IDEMPOTENCE', 'Référence déjà utilisée.');
      const op = d.operation_id ? (await c.query<Operation>('SELECT * FROM operations WHERE id = $1', [d.operation_id])).rows[0] : null;
      return { mode: 'ANTICIPE', demande: d, operation: op, deja: true };
    }
    const dejaOp = await c.query<Operation>('SELECT * FROM operations WHERE reference_unique = $1', [p.reference]);
    if (dejaOp.rowCount) {
      const op = dejaOp.rows[0];
      if (op.type !== 'DEBLOCAGE_COFFRE' || op.montant !== p.montant) throw new ErreurRegistre('CONFLIT_IDEMPOTENCE', 'Référence déjà utilisée.');
      return { mode: 'IMMEDIAT', operation: op, deja: true };
    }
    exigerActif(k);
    if (await demandeEnCours(c, k.id)) {
      throw new ErreurRegistre('REGLE_REGISTRE', 'Un déblocage est déjà en cours pour ce coffre. Attendez-le ou annulez-le.');
    }
    if (p.montant > k.solde) throw new ErreurRegistre('SOLDE_INSUFFISANT', 'Le coffre ne contient pas ce montant.');

    if (coffreLibre(k, p.aujourdhui)) {
      const res = await virerVersEpargne(c, k, { reference: p.reference, type: 'DEBLOCAGE_COFFRE', montant: p.montant, frais: 0, initiateur });
      return { mode: 'IMMEDIAT', ...res };
    }

    const frais = fraisAnticipe(p.montant, p.conditions.frais_pct);
    if (frais >= p.montant) throw new ErreurRegistre('MONTANT_INVALIDE', 'Montant trop faible : les frais de déblocage anticipé le dépassent.');
    const disponible = new Date(p.maintenant.getTime() + p.conditions.delai_jours * 86_400_000);
    const r = await c.query<{ id: string }>(
      `INSERT INTO demandes_deblocage (coffre_id, montant, frais, frais_pct, delai_jours, disponible_le, reference)
       VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING id`,
      [k.id, p.montant, frais, p.conditions.frais_pct, p.conditions.delai_jours, disponible, p.reference],
    );
    let demande = (await c.query<DemandeDeblocage>(`SELECT ${COLONNES_DEMANDE} FROM demandes_deblocage d WHERE id = $1`, [r.rows[0].id])).rows[0];
    let operation: Operation | null = null;
    if (p.conditions.delai_jours === 0) {
      ({ demande, operation } = await executerDemande(c, k, demande, initiateur));
    }
    return { mode: 'ANTICIPE', demande, operation, deja: false };
  });
}

async function executerDemande(
  c: Client,
  k: Coffre,
  d: DemandeDeblocage,
  initiateur: Initiateur,
): Promise<{ demande: DemandeDeblocage; operation: Operation }> {
  const { operation } = await virerVersEpargne(c, k, {
    reference: `deblocage-${d.id}`,
    type: 'RETRAIT_ANTICIPE_COFFRE',
    montant: d.montant,
    frais: d.frais,
    initiateur,
  });
  await c.query(`UPDATE demandes_deblocage SET statut = 'EXECUTEE', operation_id = $2, terminee_le = now() WHERE id = $1`, [d.id, operation.id]);
  const demande = (await c.query<DemandeDeblocage>(`SELECT ${COLONNES_DEMANDE} FROM demandes_deblocage d WHERE id = $1`, [d.id])).rows[0];
  return { demande, operation };
}

/**
 * Exécute les déblocages anticipés dont le délai est écoulé (pour un client, ou pour tous si `uid`
 * est absent). Chaque demande dans sa propre transaction : un échec n'empêche pas les autres.
 */
export async function executerDeblocagesEchus(pool: Pool, p: { maintenant: Date; emfId?: string; uid?: string }): Promise<number> {
  const r = await pool.query<{ id: string }>(
    `SELECT d.id FROM demandes_deblocage d JOIN coffres k ON k.id = d.coffre_id
      WHERE d.statut = 'EN_DELAI' AND d.disponible_le <= $1
        AND ($2::text IS NULL OR k.emf_id = $2) AND ($3::text IS NULL OR k.utilisateur_id = $3)
      ORDER BY d.disponible_le`,
    [p.maintenant, p.emfId ?? null, p.uid ?? null],
  );
  let n = 0;
  for (const { id } of r.rows) {
    const fait = await enTransaction(pool, async (c) => {
      const d = (await c.query<DemandeDeblocage>(`SELECT ${COLONNES_DEMANDE} FROM demandes_deblocage d WHERE id = $1 FOR UPDATE`, [id])).rows[0];
      if (d.statut !== 'EN_DELAI') return false;
      const k = (await c.query<Coffre>(`SELECT ${COLONNES_COFFRE} FROM coffres k JOIN comptes c ON c.id = k.compte_id WHERE k.id = $1 FOR UPDATE OF k`, [d.coffre_id]))
        .rows[0];
      await executerDemande(c, k, d, { type: 'SYSTEME', id: 'deblocage-coffres' });
      return true;
    });
    if (fait) n++;
  }
  return n;
}

/** Annule la demande de déblocage en cours : l'argent reste dans le coffre, aucun frais. */
export async function annulerDeblocage(pool: Pool, p: { emfId: string; uid: string; coffreId: string }): Promise<DemandeDeblocage> {
  return enTransaction(pool, async (c) => {
    const k = await coffreDuClient(c, p.coffreId, p.emfId, p.uid, true);
    const d = await demandeEnCours(c, k.id);
    if (!d) throw new ErreurRegistre('OPERATION_TERMINEE', 'Aucun déblocage en cours pour ce coffre.');
    await c.query(`UPDATE demandes_deblocage SET statut = 'ANNULEE', terminee_le = now() WHERE id = $1`, [d.id]);
    return (await c.query<DemandeDeblocage>(`SELECT ${COLONNES_DEMANDE} FROM demandes_deblocage d WHERE id = $1`, [d.id])).rows[0];
  });
}

/** Clôture un coffre vide, et son compte [COF-01]. */
export async function cloturerCoffre(pool: Pool, p: { emfId: string; uid: string; coffreId: string }): Promise<void> {
  await enTransaction(pool, async (c) => {
    const k = await coffreDuClient(c, p.coffreId, p.emfId, p.uid, true);
    if (k.statut === 'CLOTURE') return;
    if (k.solde !== 0) throw new ErreurRegistre('REGLE_REGISTRE', 'Videz d’abord le coffre : il contient encore de l’argent.');
    if (await demandeEnCours(c, k.id)) throw new ErreurRegistre('REGLE_REGISTRE', 'Un déblocage est en cours pour ce coffre.');
    try {
      await c.query(`UPDATE coffres SET statut = 'CLOTURE', cloture_le = now() WHERE id = $1`, [k.id]);
      await c.query(`UPDATE comptes SET statut = 'CLOTURE', cloture_le = now() WHERE id = $1`, [k.compte_id]);
    } catch (e) {
      traduire(e);
    }
  });
}
