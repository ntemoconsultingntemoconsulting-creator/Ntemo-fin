/**
 * Remplit le registre de DÉVELOPPEMENT avec 100 jours d'opérations de démonstration, cohérentes
 * avec les clients de l'émulateur Firestore (admin-tools/seed-clients-emulateur.mjs) :
 * seuls Paul et Sarah (EMF Démo) ont un compte d'épargne ouvert.
 *
 *   node outils/pg-dev.ts demarrer && node outils/seed-registre.ts
 *
 * Toutes les opérations passent par le VRAI registre (mêmes règles qu'en production) : soldes,
 * partie double et idempotence sont donc exacts par construction. Seule entorse, propre à la
 * démonstration : à la fin, les DATES sont reculées pour étaler l'historique sur 100 jours.
 * Refuse de s'exécuter ailleurs que sur une base locale.
 */
import { creerPool, enTransaction, migrer } from '../src/base.ts';
import { cloturerJournee, importerReleve, justifierEcart, etatJournee, type LigneReleve } from '../src/rapprochement.ts';
import { deciderReleve, envoyerReleve, etablirReleve, marquerPayee, type ConditionsConvention } from '../src/facturation.ts';
import {
  alimenterCoffre,
  comptabiliser,
  compteTechnique,
  creerOperation,
  demanderDepotMobileMoney,
  demanderRetraitMobileMoney,
  ouvrirCompte,
  traiterConfirmation,
  type Compte,
  type Operateur,
} from '../src/registre.ts';

const URL_REGISTRE = process.env.REGISTRE_URL ?? 'postgresql://postgres@localhost:5433/ntemo';
if (!/@(localhost|127\.0\.0\.1)[:/]/.test(URL_REGISTRE)) {
  console.error('Base non locale : arrêt par sécurité.');
  process.exit(1);
}
const pool = creerPool(URL_REGISTRE);

// Repartir de zéro (développement uniquement) : le registre interdit toute suppression, on recrée le schéma.
await pool.query('DROP SCHEMA IF EXISTS registre CASCADE');
await migrer(pool);

const EMF = 'emf-demo';
const ouvrir = (uid: string, ref: string) =>
  enTransaction(pool, (c) => ouvrirCompte(c, { emfId: EMF, type: 'EPARGNE_CLIENT', titulaireType: 'UTILISATEUR', titulaireId: uid, refCoreBanking: ref }));
const paul = await ouvrir('client-paul', 'EMFD-000102');
const sarah = await ouvrir('client-sarah', 'EMFD-000087');
const coffreSarah = await enTransaction(pool, (c) =>
  ouvrirCompte(c, { emfId: EMF, type: 'COFFRE', titulaireType: 'UTILISATEUR', titulaireId: 'client-sarah', compteParentId: sarah.id }),
);

const NUMEROS: Record<string, string> = { [paul.id]: '+242 06 555 00 11', [sarah.id]: '+242 05 444 12 12' };
const OPERATEUR: Record<string, Operateur> = { [paul.id]: 'MTN', [sarah.id]: 'AIRTEL' };
const maintenant = Date.now();
const ilYa = (jours: number, heure = 10, minute = 0) => {
  const d = new Date(maintenant - jours * 86_400_000);
  d.setUTCHours(heure - 1, minute, 0, 0); // heure de Brazzaville (UTC+1)
  return d;
};

/** Date voulue pour chaque opération (et ses opérations liées), appliquée à la fin. */
const dates = new Map<string, Date>();
let n = 0;
const reference = (p: string) => `demo-${p}-${String(++n).padStart(4, '0')}`;
const initiateur = (cpt: Compte) => ({ type: 'UTILISATEUR' as const, id: cpt.titulaire_id });
const fraisRetrait = (m: number) => Math.max(100, Math.round(m * 0.01));

async function depot(cpt: Compte, quand: Date, montant: number, issue: 'OK' | 'ECHEC' | 'ATTENTE' | 'MONTANT_FAUX', motif?: string) {
  const op = OPERATEUR[cpt.id];
  const { operation } = await demanderDepotMobileMoney(pool, {
    reference: reference('dep'), emfId: EMF, operateur: op, numero: NUMEROS[cpt.id], compteClientId: cpt.id, montant, frais: 0, initiateur: initiateur(cpt),
  });
  dates.set(operation.id, quand);
  const refExt = `${op === 'MTN' ? 'MP' : 'AM'}${quand.toISOString().slice(2, 10).replace(/-/g, '')}.${String(n).padStart(4, '0')}`;
  if (issue === 'ATTENTE') return operation.id;
  if (issue === 'MONTANT_FAUX') {
    // L'opérateur annonce un autre montant : rien n'est crédité, à examiner.
    await traiterConfirmation(pool, { operateur: op, refExterne: `${refExt}X`, operationId: operation.id, statut: 'SUCCES', montant: montant * 10, signatureValide: true, payload: {} });
    return operation.id;
  }
  await traiterConfirmation(pool, {
    operateur: op, refExterne: refExt, operationId: operation.id, statut: issue === 'OK' ? 'SUCCES' : 'ECHEC', montant, signatureValide: true, payload: {}, motif,
  });
  return operation.id;
}

async function retrait(cpt: Compte, quand: Date, montant: number, ok: boolean, motif?: string) {
  const op = OPERATEUR[cpt.id];
  const { operation } = await demanderRetraitMobileMoney(pool, {
    reference: reference('ret'), emfId: EMF, operateur: op, numero: NUMEROS[cpt.id], compteClientId: cpt.id, montant, frais: fraisRetrait(montant), initiateur: initiateur(cpt),
  });
  dates.set(operation.id, quand);
  if (operation.operation_parente_id) dates.set(operation.operation_parente_id, quand);
  await traiterConfirmation(pool, {
    operateur: op, refExterne: `${op === 'MTN' ? 'MP' : 'AM'}R${String(n).padStart(5, '0')}`, operationId: operation.id, statut: ok ? 'SUCCES' : 'ECHEC', montant, signatureValide: true, payload: {}, motif,
  });
  return operation.id;
}

// Tontine des commerçants de Poto-Poto et collecte du mariage : comptes de groupe (seuls Paul et Sarah,
// qui ont un compte d'épargne, y sont simulés). Commission de 1 % (règles de démonstration de Firestore).
const ouvrirGroupe = (type: 'GROUPE_TONTINE' | 'GROUPE_COLLECTE', titulaireType: 'TONTINE' | 'COLLECTE', id: string) =>
  enTransaction(pool, (c) => ouvrirCompte(c, { emfId: EMF, type, titulaireType, titulaireId: id }));
const tontine = await ouvrirGroupe('GROUPE_TONTINE', 'TONTINE', 'tontine-commercants');
const collecte = await ouvrirGroupe('GROUPE_COLLECTE', 'COLLECTE', 'collecte-mariage');

/** Opération interne (sans opérateur), comptabilisée immédiatement. */
async function interne(type: string, quand: Date, montant: number, frais: number, mvts: [Compte | 'PRODUITS', 'DEBIT' | 'CREDIT', number][], contexte: { type: string; id: string }) {
  const id = await enTransaction(pool, async (c) => {
    const produits = await compteTechnique(c, EMF, 'PRODUITS_EMF');
    const { operation } = await creerOperation(
      c,
      { reference: reference(type.toLowerCase()), emfId: EMF, type, montant, frais, canal: 'SYSTEME', initiateur: { type: 'SYSTEME', id: 'moteur-groupes' }, contexte },
      mvts.map(([x, sens, m]) => ({ compteId: x === 'PRODUITS' ? produits.id : x.id, sens, montant: m })),
    );
    await comptabiliser(c, operation.id);
    return operation.id;
  });
  dates.set(id, quand);
}
const COMMISSION = 0.01;
let tour = 0;

// ---------------------------------------------------------------- Scénario (du plus ancien au plus récent)
// Paul, entrepreneur : dépôts MTN importants et réguliers, quelques retraits.
// Sarah, infirmière : petits dépôts Airtel, épargne dans un coffre « Projet maison ».
// Tous deux cotisent chaque semaine à la tontine ; Paul est trésorier de la collecte du mariage.
for (let j = 100; j >= 1; j--) {
  if (j === 100) {
    await depot(paul, ilYa(j, 9, 0), 600_000, 'OK');
    await depot(sarah, ilYa(j, 17, 30), 300_000, 'OK');
  }
  if ((j - 2) % 7 === 0 && j <= 98) {
    const ctx = { type: 'TONTINE', id: 'tontine-commercants' };
    await interne('COTISATION_TONTINE', ilYa(j, 8, 0), 25_000, 0, [[paul, 'DEBIT', 25_000], [tontine, 'CREDIT', 25_000]], ctx);
    await interne('COTISATION_TONTINE', ilYa(j, 8, 30), 25_000, 0, [[sarah, 'DEBIT', 25_000], [tontine, 'CREDIT', 25_000]], ctx);
    const commission = Math.round(50_000 * COMMISSION);
    const beneficiaire = tour++ % 2 === 0 ? paul : sarah;
    await interne('VERSEMENT_TOUR', ilYa(j, 18, 0), 50_000, commission, [[tontine, 'DEBIT', 50_000], [beneficiaire, 'CREDIT', 50_000 - commission], ['PRODUITS', 'CREDIT', commission]], ctx);
  }
  for (const [jc, contributions, retraitCollecte] of [
    [60, [[paul, 100_000], [sarah, 50_000]], null],
    [55, [], 120_000],
    [40, [[paul, 80_000]], null],
    [35, [], 70_000],
  ] as const) {
    if (j !== jc) continue;
    const ctx = { type: 'COLLECTE', id: 'collecte-mariage' };
    for (const [qui, m] of contributions) await interne('CONTRIBUTION_COLLECTE', ilYa(j, 12, 0), m, 0, [[qui, 'DEBIT', m], [collecte, 'CREDIT', m]], ctx);
    if (retraitCollecte) {
      const commission = Math.round(retraitCollecte * COMMISSION);
      await interne('RETRAIT_COLLECTE', ilYa(j, 15, 0), retraitCollecte, commission, [[collecte, 'DEBIT', retraitCollecte], [paul, 'CREDIT', retraitCollecte - commission], ['PRODUITS', 'CREDIT', commission]], ctx);
    }
  }
  if (j > 45) continue;
  if (j % 4 === 1) await depot(paul, ilYa(j, 9, 15), 50_000 + ((j * 37_000) % 250_000), 'OK');
  if (j % 7 === 3) await depot(sarah, ilYa(j, 18, 40), 25_000 + ((j * 11_000) % 55_000), 'OK');
  if (j % 9 === 5) await retrait(paul, ilYa(j, 14, 5), 40_000 + ((j * 7_000) % 60_000), true);
  if (j % 14 === 6) {
    const { operation } = await alimenterCoffre(pool, { reference: reference('cof'), emfId: EMF, compteClientId: sarah.id, coffreId: coffreSarah.id, montant: 15_000, initiateur: initiateur(sarah) });
    dates.set(operation.id, ilYa(j, 19, 0));
  }
  if (j === 30) await depot(sarah, ilYa(j, 20, 10), 30_000, 'ECHEC', 'Solde insuffisant chez l’opérateur');
  if (j === 17) await depot(paul, ilYa(j, 11, 30), 150_000, 'ECHEC', 'Délai de confirmation dépassé');
  if (j === 12) await retrait(sarah, ilYa(j, 8, 45), 20_000, false, 'Numéro de réception inactif');
  if (j === 8) await depot(paul, ilYa(j, 16, 0), 80_000, 'MONTANT_FAUX');
  if (j === 3) await depot(sarah, ilYa(j, 7, 50), 10_000, 'ECHEC', 'Solde insuffisant chez l’opérateur');
}
// Aujourd'hui : un retrait de Sarah, un dépôt de Paul bloqué chez l'opérateur depuis 40 minutes
// (attente anormale), et un dépôt de Sarah qui vient d'être lancé (attente normale).
await retrait(sarah, new Date(maintenant - 3 * 3_600_000), 15_000, true);
await depot(paul, new Date(maintenant - 40 * 60_000), 120_000, 'ATTENTE');
await depot(sarah, new Date(maintenant - 2 * 60_000), 5_000, 'ATTENTE');
// Une fausse confirmation (signature invalide) reçue il y a deux jours : enregistrée, sans effet.
await traiterConfirmation(pool, { operateur: 'MTN', refExterne: 'MP-FAUX-0001', operationId: '00000000-0000-0000-0000-000000000000', statut: 'SUCCES', montant: 500_000, signatureValide: false, payload: { source: 'inconnue' } });

// ---------------------------------------------------------------- Dates (démonstration uniquement)
// session_replication_role = replica suspend les déclencheurs de protection le temps de cette
// transaction : on ne touche QU'AUX DATES, jamais aux montants, aux soldes ni aux statuts.
await enTransaction(pool, async (c) => {
  await c.query('SET LOCAL session_replication_role = replica');
  for (const [id, quand] of dates) {
    await c.query(
      `UPDATE operations SET initiee_le = $2, terminee_le = CASE WHEN terminee_le IS NULL THEN NULL ELSE $2::timestamptz + interval '40 seconds' END
        WHERE id = $1 OR (operation_parente_id = $1 AND type = 'LIBERATION_RESERVATION')`,
      [id, quand],
    );
  }
  await c.query(`UPDATE ecritures e SET cree_le = coalesce(o.terminee_le, o.initiee_le) FROM operations o WHERE o.id = e.operation_id`);
  await c.query(`UPDATE callbacks_operateur cb SET recu_le = o.terminee_le FROM operations o WHERE o.id = cb.operation_id AND o.terminee_le IS NOT NULL`);
  await c.query(`UPDATE callbacks_operateur cb SET recu_le = o.initiee_le + interval '30 seconds' FROM operations o WHERE o.id = cb.operation_id AND o.terminee_le IS NULL`);
  await c.query(`UPDATE callbacks_operateur SET recu_le = now() - interval '2 days' WHERE ref_externe = 'MP-FAUX-0001'`);
  await c.query(`UPDATE comptes SET ouvert_le = now() - interval '60 days'`);
});

// ---------------------------------------------------------------- Rapprochements passés (démonstration)
// Journées déjà rapprochées et clôturées (relevés conformes), une clôturée avec un écart justifié,
// une restée ouverte avec un écart (le dépôt dont l'opérateur a annoncé un montant faux).
const GESTIONNAIRE = { uid: 'seed', nom: 'Grâce GESTION' };
const jourIlYa = (j: number) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Brazzaville' }).format(new Date(maintenant - j * 86_400_000));

/** Relevé conforme d'une journée : exactement les opérations réussies de l'opérateur. */
async function releveConforme(journee: string, operateur: Operateur): Promise<LigneReleve[]> {
  const r = await pool.query<{ ref_operateur: string; type: string; montant: number; horodatage: string }>(
    `SELECT ref_operateur, type, montant, to_char(terminee_le AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') AS horodatage FROM operations
      WHERE emf_id = $1 AND operateur = $2 AND statut = 'REUSSIE' AND type IN ('DEPOT_MM', 'RETRAIT_MM')
        AND (terminee_le AT TIME ZONE 'Africa/Brazzaville')::date = $3::date ORDER BY terminee_le`,
    [EMF, operateur, journee],
  );
  return r.rows.map((o) => ({ ref_operateur: o.ref_operateur, sens: o.type === 'RETRAIT_MM' ? 'SORTIE' : 'ENTREE', montant: o.montant, horodatage: o.horodatage }));
}

/** Solde d'un compte marchand selon le registre à la fin d'une journée (pour des soldes constatés plausibles). */
async function soldeFinDeJournee(type: string, journee: string): Promise<number> {
  const r = await pool.query<{ s: number }>(
    `SELECT coalesce(sum(CASE WHEN e.sens = 'DEBIT' THEN e.montant ELSE -e.montant END), 0)::bigint AS s
       FROM ecritures e JOIN comptes c ON c.id = e.compte_id
      WHERE c.emf_id = $1 AND c.type = $2 AND e.cree_le < (($3::date) + 1)::timestamp AT TIME ZONE 'Africa/Brazzaville'`,
    [EMF, type, journee],
  );
  return r.rows[0].s;
}

async function rapprocher(j: number, options: { cloturer: boolean; omettreUneLigneMtn?: boolean; ligneEnPlusMtn?: LigneReleve }) {
  const journee = jourIlYa(j);
  for (const op of ['MTN', 'AIRTEL'] as const) {
    let lignes = await releveConforme(journee, op);
    if (op === 'MTN' && options.omettreUneLigneMtn) lignes = lignes.slice(1);
    if (op === 'MTN' && options.ligneEnPlusMtn) lignes = [...lignes, options.ligneEnPlusMtn];
    const etat = await etatJournee(pool, EMF, journee);
    if (lignes.length || etat.operateurs[op].plateforme.nombre) await importerReleve(pool, EMF, journee, op, lignes, GESTIONNAIRE);
  }
  if (options.omettreUneLigneMtn) {
    for (const e of (await etatJournee(pool, EMF, journee)).ecarts) {
      await justifierEcart(pool, EMF, e.id, 'Mouvement passé chez MTN à 23 h 58, présent sur le relevé du lendemain (vérifié).', GESTIONNAIRE);
    }
  }
  if (options.cloturer) {
    const [mtn, airtel] = await Promise.all([soldeFinDeJournee('MARCHAND_MTN', journee), soldeFinDeJournee('MARCHAND_AIRTEL', journee)]);
    await cloturerJournee(pool, EMF, journee, { mtn, airtel, banque: 150_000 }, GESTIONNAIRE);
  }
  return journee;
}

const clotures = [];
for (const j of [15, 14, 13, 12, 11, 10, 9, 7, 6]) clotures.push(await rapprocher(j, { cloturer: true }));
clotures.push(await rapprocher(5, { cloturer: true, omettreUneLigneMtn: true }));
// Jour 8 : l'opérateur a bien encaissé 80 000 FCFA, mais le registre n'a jamais reçu de confirmation valable.
const j8 = jourIlYa(8);
const op8 = (await pool.query<{ initiee_le: string }>(
  `SELECT to_char(initiee_le AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') AS initiee_le FROM operations
    WHERE emf_id = $1 AND statut = 'EN_ATTENTE_OPERATEUR' AND montant = 80000`,
  [EMF],
)).rows[0];
await rapprocher(8, { cloturer: false, ligneEnPlusMtn: { ref_operateur: `MP${j8.slice(2).replace(/-/g, '')}.R080`, sens: 'ENTREE', montant: 80_000, horodatage: op8.initiee_le } });

// Dates des rapprochements : importés et clôturés le lendemain matin.
await enTransaction(pool, async (c) => {
  await c.query('SET LOCAL session_replication_role = replica');
  await c.query(`UPDATE rapprochements SET cree_le = ((journee + 1) + time '08:30') AT TIME ZONE 'Africa/Brazzaville',
                   releve_mtn_importe_le = CASE WHEN releve_mtn_importe_le IS NULL THEN NULL ELSE ((journee + 1) + time '08:30') AT TIME ZONE 'Africa/Brazzaville' END,
                   releve_airtel_importe_le = CASE WHEN releve_airtel_importe_le IS NULL THEN NULL ELSE ((journee + 1) + time '08:35') AT TIME ZONE 'Africa/Brazzaville' END,
                   cloture_le = CASE WHEN cloture_le IS NULL THEN NULL ELSE ((journee + 1) + time '09:10') AT TIME ZONE 'Africa/Brazzaville' END`);
  await c.query(`UPDATE ecarts_rapprochement e SET resolu_le = r.cloture_le - interval '5 minutes' FROM rapprochements r WHERE r.id = e.rapprochement_id AND e.resolu_le IS NOT NULL`);
});
console.log(`✔ Rapprochements : ${clotures.length} journées clôturées (dont une avec un écart justifié), le ${j8} ouverte avec un écart.`);

// ---------------------------------------------------------------- Facturation (démonstration)
// Conditions identiques à la convention d'EMF Démo dans Firestore (admin-tools/seed-clients-emulateur.mjs).
const CONVENTION: ConditionsConvention = { reference: 'CONV-EMFD-2026-01', part_ntemo_pct: 40, licence_mode: 'MIXTE', licence_forfait_mensuel: 25_000, licence_prix_par_client: 500 };
const ADMIN = { uid: 'seed', nom: 'Alain ADMIN' };
const contexteFacture = (aujourdhui: string) => ({
  emetteur: {
    raison_sociale: 'NTÊMO Fin SAS (démonstration)', forme_juridique: 'SAS', adresse: '12, avenue de la Démonstration, Plateau', ville: 'Brazzaville',
    rccm: 'CG-BZV-01-2026-B12-DEMO', niu: 'M-DEMO-000000001', telephone: '+242 06 000 00 00', email: 'facturation@ntemo.example',
    coordonnees_bancaires: 'Banque de démonstration · RIB 30001 00001 00000000000 00', delai_paiement_jours: 30,
  },
  destinataire: { code: EMF, raison_sociale: 'Mutuelle de Démonstration', sigle: 'EMF Démo', adresse: null, ville: 'Brazzaville' },
  taux_tva: 0.189,
  aujourdhui,
});
const moisIlYa = (n: number) => {
  const d = new Date(maintenant);
  d.setUTCDate(1);
  d.setUTCMonth(d.getUTCMonth() - n);
  return d.toISOString().slice(0, 7);
};
const factures: { periode: string; emission: string }[] = [];
for (const [n, payer] of [[3, true], [2, false]] as const) {
  const periode = moisIlYa(n);
  const emission = `${moisIlYa(n - 1)}-05`;
  const { id } = await etablirReleve(pool, EMF, periode, emission, CONVENTION, ADMIN);
  await envoyerReleve(pool, id);
  const r = await deciderReleve(pool, id, EMF, { valider: true }, { uid: 'seed', nom: 'Grâce GESTION' }, contexteFacture(emission));
  if (payer) await marquerPayee(pool, r.facture!.id, `${moisIlYa(n - 1)}-20`, 'VIR-DEMO-0001', ADMIN);
  factures.push({ periode, emission });
}
// Dates des relevés : établis le 2, envoyés le 2, validés le 5 du mois suivant.
await enTransaction(pool, async (c) => {
  await c.query('SET LOCAL session_replication_role = replica');
  await c.query(`UPDATE releves_commissions SET etabli_le = ((periode || '-01')::date + interval '1 month 1 day' + time '09:00') AT TIME ZONE 'Africa/Brazzaville',
                   envoye_le = ((periode || '-01')::date + interval '1 month 1 day' + time '09:30') AT TIME ZONE 'Africa/Brazzaville',
                   decide_le = ((periode || '-01')::date + interval '1 month 4 days' + time '11:00') AT TIME ZONE 'Africa/Brazzaville'`);
  await c.query(`UPDATE factures SET emise_le = (date_emission + time '11:00') AT TIME ZONE 'Africa/Brazzaville'`);
});
console.log(`✔ Facturation : relevés ${factures.map((f) => f.periode).join(' et ')} validés (le premier payé) ; ${moisIlYa(1)} reste à établir.`);

const totaux = await pool.query(
  `SELECT count(*) FILTER (WHERE statut = 'REUSSIE')::int AS reussies, count(*) FILTER (WHERE statut IN ('ECHOUEE','ANNULEE'))::int AS echouees,
          count(*) FILTER (WHERE statut IN ('INITIEE','EN_ATTENTE_OPERATEUR'))::int AS en_attente FROM operations`,
);
const soldes = await pool.query(`SELECT titulaire_id, type, solde FROM comptes WHERE titulaire_type = 'UTILISATEUR' ORDER BY titulaire_id, type`);
const integrite = await pool.query(
  `SELECT count(*)::int AS ecarts FROM (SELECT c.id FROM comptes c LEFT JOIN ecritures e ON e.compte_id = c.id GROUP BY c.id
     HAVING c.solde <> coalesce(sum(CASE WHEN (c.nature = 'ACTIF') = (e.sens = 'DEBIT') THEN e.montant ELSE -e.montant END), 0)) x`,
);
const t = totaux.rows[0];
console.log(`✔ Registre de démonstration : ${t.reussies} opérations réussies, ${t.echouees} échouées, ${t.en_attente} en attente.`);
for (const s of soldes.rows) console.log(`  ${s.titulaire_id} ${s.type} : ${s.solde.toLocaleString('fr-FR')} FCFA`);
console.log(`✔ Contrôle d'intégrité : ${integrite.rows[0].ecarts} écart.`);
await pool.end();
