/**
 * Exécution côté serveur de la détection anti-blanchiment [EMF-05, SFD-08].
 * Lit les opérations réelles du registre PostgreSQL, applique les règles configurées par l'EMF,
 * et crée les nouvelles alertes dans Firestore (en respectant la confidentialité : aucune trace
 * dans journal_audit).
 */
import { FieldValue, type Firestore } from 'firebase-admin/firestore';
import type { Pool } from './base.ts';
import { cribler, type EntreeListe, type TypeListe } from './criblage.ts';
import {
  detecter,
  PARAMETRES_LBC_PAR_DEFAUT,
  type AlerteDetectee,
  type OperationSurveillee,
  type ParametresLbc,
  type TypeOperation,
} from './detectionLbc.ts';

const TYPES_SURVEILLES: Record<string, TypeOperation> = {
  DEPOT_MM: 'DEPOT',
  DEPOT_ESPECES: 'DEPOT',
  RETRAIT_MM: 'RETRAIT',
  TRANSFERT_INTERNE: 'TRANSFERT_SORTANT',
};

/**
 * Charge les opérations réussies des 95 derniers jours d'un EMF rattachées à un compte client
 * (`EPARGNE_CLIENT`), en résolvant les retraits via leur réservation parente.
 */
export async function chargerOperationsSurveillees(
  pool: Pool,
  emfId: string,
  maintenant = new Date(),
  fenetreJours = 95,
): Promise<OperationSurveillee[]> {
  const depuis = new Date(maintenant.getTime() - fenetreJours * 86_400_000).toISOString();
  const r = await pool.query<{
    id: string;
    client_uid: string;
    date: string;
    type: string;
    montant: number;
    contrepartie: string | null;
  }>(
    `SELECT DISTINCT ON (o.id)
            o.id,
            c.titulaire_id AS client_uid,
            to_char(coalesce(o.terminee_le, o.initiee_le) AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS date,
            o.type,
            o.montant,
            o.numero_mobile_money AS contrepartie
       FROM operations o
       JOIN ecritures e ON e.operation_id = coalesce(o.operation_parente_id, o.id)
       JOIN comptes c ON c.id = e.compte_id
      WHERE o.emf_id = $1
        AND o.statut = 'REUSSIE'
        AND o.type IN ('DEPOT_MM', 'DEPOT_ESPECES', 'RETRAIT_MM', 'TRANSFERT_INTERNE')
        AND c.titulaire_type = 'UTILISATEUR'
        AND c.type = 'EPARGNE_CLIENT'
        AND coalesce(o.terminee_le, o.initiee_le) >= $2::timestamptz
      ORDER BY o.id, e.id`,
    [emfId, depuis],
  );

  return r.rows
    .filter((row) => row.type in TYPES_SURVEILLES)
    .map((row) => ({
      id: row.id,
      client_uid: row.client_uid,
      date: row.date,
      type: TYPES_SURVEILLES[row.type],
      montant: row.montant,
      contrepartie: row.contrepartie,
    }));
}

/** Fusionne les réglages enregistrés dans Firestore avec les valeurs par défaut. */
export function fusionnerParametresLbc(brut: Record<string, unknown> | undefined): ParametresLbc {
  if (!brut) return PARAMETRES_LBC_PAR_DEFAUT;
  return {
    MONTANT_ELEVE: { ...PARAMETRES_LBC_PAR_DEFAUT.MONTANT_ELEVE, ...(brut.MONTANT_ELEVE as object | undefined) },
    FRACTIONNEMENT: { ...PARAMETRES_LBC_PAR_DEFAUT.FRACTIONNEMENT, ...(brut.FRACTIONNEMENT as object | undefined) },
    FREQUENCE_ANORMALE: { ...PARAMETRES_LBC_PAR_DEFAUT.FREQUENCE_ANORMALE, ...(brut.FREQUENCE_ANORMALE as object | undefined) },
    ALLER_RETOUR: { ...PARAMETRES_LBC_PAR_DEFAUT.ALLER_RETOUR, ...(brut.ALLER_RETOUR as object | undefined) },
    TIERS_MULTIPLES: { ...PARAMETRES_LBC_PAR_DEFAUT.TIERS_MULTIPLES, ...(brut.TIERS_MULTIPLES as object | undefined) },
    VOLUME_INHABITUEL: { ...PARAMETRES_LBC_PAR_DEFAUT.VOLUME_INHABITUEL, ...(brut.VOLUME_INHABITUEL as object | undefined) },
  };
}

/**
 * Exécute la détection LBC sur les opérations du registre d'un EMF et inscrit dans Firestore
 * uniquement les alertes dont la `cle` n'existe pas encore (idempotent).
 */
export async function analyserLbcEmf(
  pool: Pool,
  db: Firestore,
  emfId: string,
  maintenant = new Date(),
): Promise<{ nouvellesAlertes: number; totalAnalysees: number; alertesListes: number }> {
  const [ops, snapRegles, snapExistantes] = await Promise.all([
    chargerOperationsSurveillees(pool, emfId, maintenant),
    db.doc(`emf/${emfId}/regles_lbc/parametres`).get(),
    db.collection('alertes_lbc').where('emf_id', '==', emfId).get(),
  ]);

  const reglesBrutes = snapRegles.exists ? (snapRegles.data()?.regles as Record<string, unknown> | undefined) : undefined;
  const params = fusionnerParametresLbc(reglesBrutes);
  const detectees = detecter(ops, params, maintenant);
  const clesExistantes = new Set(snapExistantes.docs.map((d) => d.data().cle).filter((x): x is string => typeof x === 'string'));
  const nouvelles: AlerteDetectee[] = detectees.filter((a) => !clesExistantes.has(a.cle));

  const listes = await criblerClients(db, emfId);
  if (nouvelles.length === 0) return { nouvellesAlertes: listes.nouvellesAlertes, totalAnalysees: ops.length, alertesListes: listes.nouvellesAlertes };

  const parId = new Map(ops.map((o) => [o.id, o]));
  const clientsUids = [...new Set(nouvelles.map((a) => a.client_uid))];
  const noms = new Map<string, string>();
  await Promise.all(
    clientsUids.map(async (uid) => {
      const snap = await db.doc(`utilisateurs/${uid}`).get();
      if (snap.exists) {
        const d = snap.data()!;
        const nom = [d.prenoms, d.nom].filter(Boolean).join(' ').trim();
        if (nom) noms.set(uid, nom);
      }
    }),
  );

  for (const a of nouvelles) {
    const operations = a.operation_ids
      .map((id) => parId.get(id))
      .filter((o): o is OperationSurveillee => !!o)
      .map(({ id, date, type, montant, contrepartie }) => ({ id, date, type, montant, contrepartie }));

    await db.collection('alertes_lbc').add({
      emf_id: emfId,
      regle: a.regle,
      client_uid: a.client_uid,
      client_nom: noms.get(a.client_uid) ?? a.client_uid,
      gravite: a.gravite,
      description: a.description,
      operations,
      montant_total: a.montant_total,
      statut: 'NOUVELLE',
      cle: a.cle,
      created_at: FieldValue.serverTimestamp(),
    });
  }

  return { nouvellesAlertes: nouvelles.length + listes.nouvellesAlertes, totalAnalysees: ops.length, alertesListes: listes.nouvellesAlertes };
}

// ---------------------------------------------------------------- Listes de sanctions et PPE [KYC-06]

const REGLE_LISTE: Record<TypeListe, 'LISTE_SANCTIONS' | 'PPE'> = { SANCTIONS: 'LISTE_SANCTIONS', PPE: 'PPE' };

/**
 * Compare les clients d'un EMF (tous, ou ceux de `uids`) aux listes actives et crée une alerte par
 * correspondance nouvelle (clé LISTE:{entrée}:{client} : jamais deux fois la même, même classée).
 * Sanctions : gravité élevée ; PPE : vigilance renforcée, gravité moyenne (élevée si correspondance forte).
 */
export async function criblerClients(db: Firestore, emfId: string, uids?: readonly string[]): Promise<{ nouvellesAlertes: number; clientsCribles: number }> {
  const [snapListes, snapExistantes, clients] = await Promise.all([
    db.collection('listes_surveillance').where('actif', '==', true).get(),
    db.collection('alertes_lbc').where('emf_id', '==', emfId).get(),
    uids
      ? Promise.all(uids.map((u) => db.doc(`utilisateurs/${u}`).get())).then((l) => l.filter((d) => d.exists && d.data()?.emf_id === emfId))
      : db.collection('utilisateurs').where('emf_id', '==', emfId).get().then((q) => q.docs),
  ]);
  if (snapListes.empty) return { nouvellesAlertes: 0, clientsCribles: clients.length };
  const entrees = new Map(
    snapListes.docs.map((d) => {
      const x = d.data();
      const e: EntreeListe & { source: string; reference: string | null; fonction: string | null; nationalite: string | null } = {
        id: d.id,
        liste: x.liste,
        nom_complet: String(x.nom_complet ?? ''),
        alias: Array.isArray(x.alias) ? x.alias.filter((a: unknown): a is string => typeof a === 'string') : [],
        date_naissance: typeof x.date_naissance === 'string' ? x.date_naissance : null,
        actif: x.actif === true,
        source: String(x.source ?? ''),
        reference: typeof x.reference === 'string' ? x.reference : null,
        fonction: typeof x.fonction === 'string' ? x.fonction : null,
        nationalite: typeof x.nationalite === 'string' ? x.nationalite : null,
      };
      return [d.id, e];
    }),
  );
  const cles = new Set(snapExistantes.docs.map((d) => d.data().cle));
  let nouvelles = 0;
  for (const c of clients) {
    const d = c.data()!;
    const nom = [d.prenoms, d.nom].filter(Boolean).join(' ').trim();
    const correspondances = cribler(
      { prenoms: String(d.prenoms ?? ''), nom: String(d.nom ?? ''), date_naissance: typeof d.date_naissance === 'string' ? d.date_naissance : null },
      [...entrees.values()],
    );
    for (const k of correspondances) {
      const cle = `LISTE:${k.entree_id}:${c.id}`;
      if (cles.has(cle)) continue;
      const e = entrees.get(k.entree_id)!;
      const quelle = e.liste === 'SANCTIONS' ? 'liste de sanctions' : 'liste des personnes politiquement exposées';
      await db.collection('alertes_lbc').add({
        emf_id: emfId,
        regle: REGLE_LISTE[e.liste],
        client_uid: c.id,
        client_nom: nom || c.id,
        gravite: e.liste === 'SANCTIONS' || k.niveau === 'FORTE' ? 'ELEVEE' : 'MOYENNE',
        description: `Correspondance ${k.niveau === 'FORTE' ? 'forte' : 'possible'} avec « ${k.nom_liste} » (${quelle}, source ${e.source}${e.reference ? `, réf. ${e.reference}` : ''}).`,
        operations: [],
        montant_total: 0,
        correspondance: {
          entree_id: e.id,
          liste: e.liste,
          niveau: k.niveau,
          nom_liste: k.nom_liste,
          source: e.source,
          reference: e.reference,
          date_naissance: e.date_naissance,
          fonction: e.fonction,
          nationalite: e.nationalite,
        },
        statut: 'NOUVELLE',
        cle,
        created_at: FieldValue.serverTimestamp(),
      });
      cles.add(cle);
      nouvelles++;
    }
  }
  return { nouvellesAlertes: nouvelles, clientsCribles: clients.length };
}
