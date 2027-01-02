/**
 * Coffres d'épargne dans le registre [COF-01..04] et déblocage anticipé [RG-08] (sql/006_coffres.sql).
 *
 * L'argent ne fait que passer du compte d'épargne au coffre et inversement : ce sont des virements
 * internes, comptabilisés aussitôt. Seul le déblocage anticipé d'un coffre bloqué attend le délai
 * fixé par l'EMF ; pendant ce délai, la somme reste dans le coffre et aucun autre retrait n'est permis.
 */
import { enTransaction, type Client, type Pool } from './base.ts';
import {
  ajouterJours,
  coffreLibre,
  fraisAnticipe,
  montantInterets,
  periodeEnCours,
  periodesTerminees,
  type NouveauCoffre,
  type ParametresDeblocage,
  type Periode,
} from './coffreClient.ts';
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

export type Role = 'PROPRIETAIRE' | 'PARTICIPANT';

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
  /** Date de création à Brazzaville (AAAA-MM-JJ) : les intérêts courent à partir de ce jour. */
  cree_jour: string;
  taux_remuneration: number;
  code_partage: string | null;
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
  k.date_cible::text AS date_cible, k.est_bloque, k.statut, k.cree_le,
  (k.cree_le AT TIME ZONE 'Africa/Brazzaville')::date::text AS cree_jour,
  k.taux_remuneration::float8 AS taux_remuneration, k.code_partage, c.solde`;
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
  p: NouveauCoffre & { emfId: string; uid: string; compteEpargneId: string; limite: number | null; taux?: number },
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
        `INSERT INTO coffres (compte_id, emf_id, utilisateur_id, nom, categorie, montant_objectif, date_cible, est_bloque, reference_creation, taux_remuneration)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10) RETURNING id`,
        // Seul un coffre bloqué est rémunéré, au taux de l'EMF du jour de sa création [COF-06].
        [compte.id, p.emfId, p.uid, p.nom, p.categorie, p.objectif, p.date_cible, p.bloque, p.reference, p.bloque ? (p.taux ?? 0) : 0],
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

/**
 * Coffre que le client peut alimenter : le sien, ou un coffre partagé dont il est participant
 * actif [COF-05]. Le rôle dit lequel.
 */
async function coffreAlimentable(c: Client, coffreId: string, emfId: string, uid: string): Promise<{ k: Coffre; role: Role }> {
  const r = await c.query<Coffre>(`SELECT ${COLONNES_COFFRE} FROM coffres k JOIN comptes c ON c.id = k.compte_id WHERE k.id = $1`, [coffreId]);
  const k = r.rows[0];
  if (k && k.emf_id === emfId && k.utilisateur_id === uid) return { k, role: 'PROPRIETAIRE' };
  if (k && k.emf_id === emfId) {
    const m = await c.query(`SELECT 1 FROM coffre_participants WHERE coffre_id = $1 AND utilisateur_id = $2 AND statut = 'ACTIF'`, [k.id, uid]);
    if (m.rowCount) return { k, role: 'PARTICIPANT' };
  }
  throw new ErreurRegistre('COMPTE_INVALIDE', 'Ce coffre est introuvable.');
}

/** Verse de l'argent du compte d'épargne vers un coffre [COF-02], le sien ou un coffre partagé [COF-05]. */
export async function alimenterCoffreClient(
  pool: Pool,
  p: { reference: string; emfId: string; uid: string; compteEpargneId: string; coffreId: string; montant: number },
): Promise<{ operation: Operation; deja: boolean; role: Role; coffre: Coffre }> {
  return enTransaction(pool, async (c) => {
    const { k, role } = await coffreAlimentable(c, p.coffreId, p.emfId, p.uid);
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
    if (res.deja) return { ...res, role, coffre: k };
    exigerActif(k);
    if (epargne.statut !== 'OUVERT') throw new ErreurRegistre('COMPTE_INVALIDE', 'Votre compte d’épargne est gelé.');
    res.operation = (await comptabiliser(c, res.operation.id)).operation;
    return { ...res, role, coffre: k };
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

/** Clôture un coffre vide, et son compte [COF-01]. Renvoie les participants qui en sont retirés. */
export async function cloturerCoffre(pool: Pool, p: { emfId: string; uid: string; coffreId: string }): Promise<{ participants: string[] }> {
  let participants: string[] = [];
  await enTransaction(pool, async (c) => {
    const k = await coffreDuClient(c, p.coffreId, p.emfId, p.uid, true);
    if (k.statut === 'CLOTURE') return;
    if (k.solde !== 0) throw new ErreurRegistre('REGLE_REGISTRE', 'Videz d’abord le coffre : il contient encore de l’argent.');
    if (await demandeEnCours(c, k.id)) throw new ErreurRegistre('REGLE_REGISTRE', 'Un déblocage est en cours pour ce coffre.');
    try {
      // Un coffre clôturé n'est plus partagé : ses participants le quittent.
      const r = await c.query<{ utilisateur_id: string }>(
        `UPDATE coffre_participants SET statut = 'RETIRE', retire_le = now() WHERE coffre_id = $1 AND statut = 'ACTIF' RETURNING utilisateur_id`,
        [k.id],
      );
      participants = r.rows.map((x) => x.utilisateur_id);
      await c.query(`UPDATE coffres SET statut = 'CLOTURE', cloture_le = now(), code_partage = NULL WHERE id = $1`, [k.id]);
      await c.query(`UPDATE comptes SET statut = 'CLOTURE', cloture_le = now() WHERE id = $1`, [k.compte_id]);
    } catch (e) {
      traduire(e);
    }
  });
  return { participants };
}

// ---------------------------------------------------------------- Coffres partagés [COF-05]

export interface Participant {
  utilisateur_id: string;
  nom: string;
  rejoint_le: Date;
  /** Total versé dans ce coffre par cette personne (opérations réussies). */
  verse: number;
}

/** Total versé dans un coffre, par personne (propriétaire compris). */
async function versesParPersonne(c: Client | Pool, coffreId: string): Promise<Map<string, number>> {
  const r = await c.query<{ uid: string; total: string }>(
    `SELECT initiateur_id AS uid, sum(montant) AS total FROM operations
      WHERE contexte_type = 'COFFRE' AND contexte_id = $1 AND type = 'ALIMENTATION_COFFRE' AND statut = 'REUSSIE'
        AND initiateur_type = 'UTILISATEUR'
      GROUP BY initiateur_id`,
    [coffreId],
  );
  return new Map(r.rows.map((x) => [x.uid, Number(x.total)]));
}

/** Participants actifs d'un coffre, du plus ancien au plus récent, avec ce que chacun a versé. */
export async function participantsDuCoffre(c: Client | Pool, coffreId: string): Promise<Participant[]> {
  const r = await c.query<Omit<Participant, 'verse'>>(
    `SELECT utilisateur_id, nom, rejoint_le FROM coffre_participants WHERE coffre_id = $1 AND statut = 'ACTIF' ORDER BY rejoint_le, utilisateur_id`,
    [coffreId],
  );
  const verses = await versesParPersonne(c, coffreId);
  return r.rows.map((x) => ({ ...x, verse: verses.get(x.utilisateur_id) ?? 0 }));
}

/** Ce que le propriétaire lui-même a versé dans son coffre. */
export async function verseParProprietaire(pool: Pool, k: Coffre): Promise<number> {
  return (await versesParPersonne(pool, k.id)).get(k.utilisateur_id) ?? 0;
}

/**
 * Ouvre le partage d'un coffre avec un code [COF-05]. Si le coffre est déjà partagé, garde son code
 * (sauf `renouveler` : l'ancien code ne marche plus, les participants restent).
 */
export async function partagerCoffre(
  pool: Pool,
  p: { emfId: string; uid: string; coffreId: string; code: string; renouveler?: boolean },
): Promise<{ code: string; deja: boolean }> {
  return enTransaction(pool, async (c) => {
    const k = await coffreDuClient(c, p.coffreId, p.emfId, p.uid, true);
    exigerActif(k);
    if (k.code_partage && !p.renouveler) return { code: k.code_partage, deja: true };
    try {
      await c.query('UPDATE coffres SET code_partage = $2 WHERE id = $1', [k.id, p.code]);
    } catch (e) {
      // Code déjà pris par un autre coffre : l'appelant en tire un autre.
      if ((e as { code?: string }).code === '23505') throw new ErreurRegistre('CONFLIT_IDEMPOTENCE', 'Ce code est déjà utilisé.');
      traduire(e);
    }
    return { code: p.code, deja: false };
  });
}

/** Arrête le partage : le code ne marche plus et tous les participants sont retirés. */
export async function arreterPartage(pool: Pool, p: { emfId: string; uid: string; coffreId: string }): Promise<{ participants: string[] }> {
  return enTransaction(pool, async (c) => {
    const k = await coffreDuClient(c, p.coffreId, p.emfId, p.uid, true);
    exigerActif(k);
    const r = await c.query<{ utilisateur_id: string }>(
      `UPDATE coffre_participants SET statut = 'RETIRE', retire_le = now() WHERE coffre_id = $1 AND statut = 'ACTIF' RETURNING utilisateur_id`,
      [k.id],
    );
    await c.query('UPDATE coffres SET code_partage = NULL WHERE id = $1', [k.id]);
    return { participants: r.rows.map((x) => x.utilisateur_id) };
  });
}

/** Coffre partagé à partir de son code, dans l'EMF du client (pour l'aperçu avant de rejoindre). */
export async function coffreParCode(pool: Pool, emfId: string, code: string): Promise<{ coffre: Coffre; participants: number } | null> {
  const r = await pool.query<Coffre>(
    `SELECT ${COLONNES_COFFRE} FROM coffres k JOIN comptes c ON c.id = k.compte_id WHERE k.code_partage = $1 AND k.statut = 'ACTIF'`,
    [code],
  );
  const k = r.rows[0];
  if (!k || k.emf_id !== emfId) return null;
  const n = await pool.query<{ n: number }>(`SELECT count(*)::int AS n FROM coffre_participants WHERE coffre_id = $1 AND statut = 'ACTIF'`, [k.id]);
  return { coffre: k, participants: n.rows[0].n };
}

/**
 * Rejoint un coffre partagé avec son code. Idempotent : rejoindre un coffre dont on est déjà
 * participant ne change rien. Le coffre est verrouillé pour que deux arrivées simultanées ne
 * dépassent pas le nombre de places.
 */
export async function rejoindreCoffre(
  pool: Pool,
  p: { emfId: string; uid: string; code: string; nom: string; max: number; maxRejoints: number },
): Promise<{ coffre: Coffre; deja: boolean }> {
  return enTransaction(pool, async (c) => {
    const r = await c.query<Coffre>(
      `SELECT ${COLONNES_COFFRE} FROM coffres k JOIN comptes c ON c.id = k.compte_id WHERE k.code_partage = $1 FOR UPDATE OF k`,
      [p.code],
    );
    const k = r.rows[0];
    if (!k || k.emf_id !== p.emfId || k.statut !== 'ACTIF') throw new ErreurRegistre('COMPTE_INVALIDE', 'Aucun coffre partagé avec ce code dans votre établissement.');
    if (k.utilisateur_id === p.uid) throw new ErreurRegistre('REGLE_REGISTRE', 'C’est votre propre coffre.');
    const deja = await c.query<{ statut: string }>('SELECT statut FROM coffre_participants WHERE coffre_id = $1 AND utilisateur_id = $2', [k.id, p.uid]);
    if (deja.rows[0]?.statut === 'ACTIF') return { coffre: k, deja: true };
    const n = await c.query<{ n: number }>(`SELECT count(*)::int AS n FROM coffre_participants WHERE coffre_id = $1 AND statut = 'ACTIF'`, [k.id]);
    if (n.rows[0].n >= p.max) throw new ErreurRegistre('PLAFOND_DEPASSE', `Ce coffre a déjà ${p.max} participants.`);
    const m = await c.query<{ n: number }>(
      `SELECT count(*)::int AS n FROM coffre_participants cp JOIN coffres k ON k.id = cp.coffre_id
        WHERE cp.utilisateur_id = $1 AND cp.statut = 'ACTIF' AND k.statut = 'ACTIF'`,
      [p.uid],
    );
    if (m.rows[0].n >= p.maxRejoints) throw new ErreurRegistre('PLAFOND_DEPASSE', `Vous participez déjà à ${p.maxRejoints} coffres partagés.`);
    try {
      await c.query(
        `INSERT INTO coffre_participants (coffre_id, utilisateur_id, nom) VALUES ($1, $2, $3)
         ON CONFLICT (coffre_id, utilisateur_id) DO UPDATE SET statut = 'ACTIF', retire_le = NULL, rejoint_le = now(), nom = EXCLUDED.nom`,
        [k.id, p.uid, p.nom],
      );
    } catch (e) {
      traduire(e);
    }
    return { coffre: k, deja: false };
  });
}

/**
 * Retire un participant : lui-même (il quitte le coffre) ou le propriétaire. L'argent déjà versé
 * reste dans le coffre. Renvoie le propriétaire et le nom du coffre, pour prévenir l'autre partie.
 */
export async function retirerParticipant(
  pool: Pool,
  p: { emfId: string; uid: string; coffreId: string; participantUid: string },
): Promise<{ coffre: Coffre }> {
  return enTransaction(pool, async (c) => {
    const r = await c.query<Coffre>(`SELECT ${COLONNES_COFFRE} FROM coffres k JOIN comptes c ON c.id = k.compte_id WHERE k.id = $1 FOR UPDATE OF k`, [
      p.coffreId,
    ]);
    const k = r.rows[0];
    const autorise = k && k.emf_id === p.emfId && (k.utilisateur_id === p.uid || p.participantUid === p.uid);
    if (!autorise) throw new ErreurRegistre('COMPTE_INVALIDE', 'Ce coffre est introuvable.');
    const u = await c.query(
      `UPDATE coffre_participants SET statut = 'RETIRE', retire_le = now() WHERE coffre_id = $1 AND utilisateur_id = $2 AND statut = 'ACTIF'`,
      [k.id, p.participantUid],
    );
    if (!u.rowCount) throw new ErreurRegistre('OPERATION_TERMINEE', 'Cette personne ne participe plus à ce coffre.');
    return { coffre: k };
  });
}

export interface CoffrePartageAvecMoi extends Coffre {
  proprietaire_nom: string | null;
  participants: number;
  /** Ce que la personne connectée a versé. */
  verse: number;
}

/** Coffres partagés dont le client est participant actif. `noms` : uid du propriétaire → nom affiché. */
export async function coffresRejoints(pool: Pool, emfId: string, uid: string): Promise<Omit<CoffrePartageAvecMoi, 'proprietaire_nom'>[]> {
  const r = await pool.query<Coffre & { participants: number }>(
    `SELECT ${COLONNES_COFFRE},
            (SELECT count(*)::int FROM coffre_participants x WHERE x.coffre_id = k.id AND x.statut = 'ACTIF') AS participants
       FROM coffre_participants cp JOIN coffres k ON k.id = cp.coffre_id JOIN comptes c ON c.id = k.compte_id
      WHERE cp.utilisateur_id = $2 AND cp.statut = 'ACTIF' AND k.emf_id = $1 AND k.statut = 'ACTIF'
      ORDER BY cp.rejoint_le, k.id`,
    [emfId, uid],
  );
  const res = [];
  for (const k of r.rows) res.push({ ...k, verse: (await versesParPersonne(pool, k.id)).get(uid) ?? 0 });
  return res;
}

// ---------------------------------------------------------------- Intérêts des coffres bloqués [COF-06]

/** Somme des soldes de fin de journée d'un compte, de `debut` à la veille de `fin` (dates de Brazzaville). */
async function nombresPeriode(c: Client | Pool, compteId: string, debut: string, fin: string): Promise<number> {
  const r = await c.query<{ nombres: string }>(
    `SELECT coalesce(sum(coalesce((
              SELECT e.solde_apres FROM ecritures e
               WHERE e.compte_id = $1 AND e.cree_le < ((g.j::date + 1)::timestamp AT TIME ZONE 'Africa/Brazzaville')
               ORDER BY e.id DESC LIMIT 1), 0)), 0)::text AS nombres
       FROM generate_series($2::date, $3::date - 1, interval '1 day') AS g(j)`,
    [compteId, debut, fin],
  );
  return Number(r.rows[0].nombres);
}

export interface InteretsVerses {
  coffre_id: string;
  utilisateur_id: string;
  nom: string;
  montant: number;
  periode: Periode;
  operation_id: string;
}

/**
 * Calcule et verse les intérêts des périodes terminées des coffres bloqués rémunérés (pour un client,
 * ou pour tous). Chaque coffre dans sa propre transaction ; une période n'est jamais calculée deux
 * fois (clé coffre + début de période). Renvoie les versements faits, pour prévenir les clients.
 */
export async function executerInteretsDus(pool: Pool, p: { aujourdhui: string; emfId?: string; uid?: string }): Promise<InteretsVerses[]> {
  const r = await pool.query<{ id: string }>(
    `SELECT k.id FROM coffres k
      WHERE k.statut = 'ACTIF' AND k.est_bloque AND k.taux_remuneration > 0
        AND ($1::text IS NULL OR k.emf_id = $1) AND ($2::text IS NULL OR k.utilisateur_id = $2)
      ORDER BY k.cree_le`,
    [p.emfId ?? null, p.uid ?? null],
  );
  const verses: InteretsVerses[] = [];
  for (const { id } of r.rows) {
    const faits = await enTransaction(pool, async (c) => {
      const k = (await c.query<Coffre>(`SELECT ${COLONNES_COFFRE} FROM coffres k JOIN comptes c ON c.id = k.compte_id WHERE k.id = $1 FOR UPDATE OF k`, [id]))
        .rows[0];
      if (k.statut !== 'ACTIF' || !k.date_cible) return [];
      const dernier = await c.query<{ fin: string | null }>('SELECT max(periode_fin)::text AS fin FROM interets_coffres WHERE coffre_id = $1', [k.id]);
      const res: InteretsVerses[] = [];
      for (const periode of periodesTerminees(dernier.rows[0].fin ?? k.cree_jour, k.date_cible, p.aujourdhui)) {
        const nombres = await nombresPeriode(c, k.compte_id, periode.debut, periode.fin);
        const montant = montantInterets(nombres, k.taux_remuneration);
        let operationId: string | null = null;
        if (montant > 0) {
          const { operation } = await creerOperation(
            c,
            {
              reference: `interets-${k.id}-${periode.debut}`,
              emfId: k.emf_id,
              type: 'INTERETS_COFFRE',
              montant,
              canal: 'SYSTEME',
              initiateur: { type: 'SYSTEME', id: 'interets-coffres' },
              contexte: { type: 'COFFRE', id: k.id },
            },
            [
              { compteId: (await compteTechnique(c, k.emf_id, 'CHARGES_EMF')).id, sens: 'DEBIT', montant },
              { compteId: k.compte_id, sens: 'CREDIT', montant },
            ],
          );
          operationId = (await comptabiliser(c, operation.id)).operation.id;
          res.push({ coffre_id: k.id, utilisateur_id: k.utilisateur_id, nom: k.nom, montant, periode, operation_id: operationId });
        }
        await c.query(
          `INSERT INTO interets_coffres (coffre_id, periode_debut, periode_fin, taux, nombres, montant, operation_id) VALUES ($1, $2, $3, $4, $5, $6, $7)`,
          [k.id, periode.debut, periode.fin, k.taux_remuneration, nombres, montant, operationId],
        );
      }
      return res;
    }).catch((e) => {
      console.error('Intérêts non calculés', id, e);
      return [] as InteretsVerses[];
    });
    verses.push(...faits);
  }
  return verses;
}

export interface EtatInterets {
  taux: number;
  /** Total déjà versé dans le coffre. */
  verses: number;
  /** Intérêts acquis depuis le dernier versement (estimation, solde du jour compris). */
  en_cours: number;
  /** Date du prochain versement, ou null si les intérêts ont cessé. */
  prochain_versement: string | null;
}

/** Intérêts d'un coffre rémunéré, tels que le client les voit ; null si le coffre n'est pas rémunéré. */
export async function interetsDuCoffre(pool: Pool, k: Coffre, aujourdhui: string): Promise<EtatInterets | null> {
  if (!(k.taux_remuneration > 0) || !k.date_cible) return null;
  const r = await pool.query<{ verses: string; fin: string | null }>(
    'SELECT coalesce(sum(montant), 0)::text AS verses, max(periode_fin)::text AS fin FROM interets_coffres WHERE coffre_id = $1',
    [k.id],
  );
  const depuis = r.rows[0].fin ?? k.cree_jour;
  const periode = periodeEnCours(depuis, k.date_cible, aujourdhui);
  let enCours = 0;
  if (periode) {
    // Journées passées de la période, plus aujourd'hui au solde actuel.
    const fin = [ajouterJours(aujourdhui, 1), periode.fin].sort()[0];
    if (fin > periode.debut) enCours = montantInterets(await nombresPeriode(pool, k.compte_id, periode.debut, fin), k.taux_remuneration);
  }
  return { taux: k.taux_remuneration, verses: Number(r.rows[0].verses), en_cours: enCours, prochain_versement: periode?.fin ?? null };
}

// ---------------------------------------------------------------- Coffres sur le relevé mensuel [CPT-08]

export interface MouvementsCoffreMois {
  nom: string;
  statut: 'ACTIF' | 'CLOTURE';
  cree_le: Date;
  solde_ouverture: number;
  versements: number;
  retraits: number;
  interets: number;
  solde_cloture: number;
}

/**
 * Coffres du client ouverts à un moment de [debut, fin[ : soldes au début et à la fin, versements
 * (depuis l'épargne, les participants, un versement programmé), retraits et intérêts de la période.
 */
export async function mouvementsCoffresPeriode(pool: Pool, p: { emfId: string; uid: string; debut: Date; fin: Date }): Promise<MouvementsCoffreMois[]> {
  const r = await pool.query<{ nom: string; statut: 'ACTIF' | 'CLOTURE'; cree_le: Date; ouverture: string; cloture: string; versements: string; retraits: string; interets: string }>(
    `SELECT k.nom, k.statut, k.cree_le,
            coalesce((SELECT x.solde_apres FROM ecritures x WHERE x.compte_id = k.compte_id AND x.cree_le < $3 ORDER BY x.id DESC LIMIT 1), 0) AS ouverture,
            coalesce((SELECT x.solde_apres FROM ecritures x WHERE x.compte_id = k.compte_id AND x.cree_le < $4 ORDER BY x.id DESC LIMIT 1), 0) AS cloture,
            coalesce(sum(e.montant) FILTER (WHERE e.sens = 'CREDIT' AND o.type <> 'INTERETS_COFFRE'), 0) AS versements,
            coalesce(sum(e.montant) FILTER (WHERE e.sens = 'DEBIT'), 0) AS retraits,
            coalesce(sum(e.montant) FILTER (WHERE e.sens = 'CREDIT' AND o.type = 'INTERETS_COFFRE'), 0) AS interets
       FROM coffres k
       LEFT JOIN ecritures e ON e.compte_id = k.compte_id AND e.cree_le >= $3 AND e.cree_le < $4
       LEFT JOIN operations o ON o.id = e.operation_id
      WHERE k.emf_id = $1 AND k.utilisateur_id = $2 AND k.cree_le < $4 AND (k.cloture_le IS NULL OR k.cloture_le >= $3)
      GROUP BY k.id
      ORDER BY k.cree_le, k.id`,
    [p.emfId, p.uid, p.debut, p.fin],
  );
  return r.rows.map((k) => ({
    nom: k.nom,
    statut: k.statut,
    cree_le: k.cree_le,
    solde_ouverture: Number(k.ouverture),
    versements: Number(k.versements),
    retraits: Number(k.retraits),
    interets: Number(k.interets),
    solde_cloture: Number(k.cloture),
  }));
}
