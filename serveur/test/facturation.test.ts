import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { creerPool, enTransaction, migrer, type Pool } from '../src/base.ts';
import {
  annulerFacture,
  annulerReleve,
  apercuReleve,
  bornesPeriode,
  calculerReleve,
  deciderReleve,
  detailFacture,
  detailReleve,
  emettreAvoir,
  envoyerReleve,
  listerAvoirs,
  numeroAvoir,
  etablirReleve,
  listerFactures,
  marquerPayee,
  montantTva,
  numeroFacture,
  partNtemo,
  reglerAvoir,
  type ConditionsConvention,
} from '../src/facturation.ts';
import { indicateursFinanciers } from '../src/lectures.ts';
import { compteTechnique, comptabiliser, creerOperation, ouvrirCompte, type Compte } from '../src/registre.ts';
import { demarrerPostgres, type PgTemporaire } from './pgTemporaire.ts';

const CONV: ConditionsConvention = { reference: 'CONV-2026-01', part_ntemo_pct: 40, licence_mode: 'MIXTE', licence_forfait_mensuel: 25_000, licence_prix_par_client: 500 };

describe('Calculs de facturation (purs)', () => {
  test('part NTÊMO, bornes de période, numéro, TVA', () => {
    assert.equal(partNtemo(1001, 40), 400); // le franc restant va à l'EMF
    assert.equal(partNtemo(250, 33.33), 83);
    assert.deepEqual(bornesPeriode('2026-12'), { debut: '2026-12-01', fin: '2027-01-01' });
    assert.throws(() => bornesPeriode('2026-13'));
    assert.equal(numeroFacture(2026, 7), 'NTF-2026-00007');
    assert.equal(montantTva(54_600, 0.189), 10_319);
  });

  test('relevé : commissions par type, licence forfait + clients actifs, opérations sans commission ignorées', () => {
    const r = calculerReleve(
      [
        { id: 'a', type: 'VERSEMENT_TOUR', montant: 100_000, frais: 2_000 },
        { id: 'b', type: 'VERSEMENT_TOUR', montant: 50_000, frais: 1_001 },
        { id: 'c', type: 'RETRAIT_COLLECTE', montant: 80_000, frais: 1_200 },
        { id: 'd', type: 'DEPOT_MM', montant: 10_000, frais: 100 },
        { id: 'e', type: 'RETRAIT_COLLECTE', montant: 5_000, frais: 0 },
      ],
      3,
      CONV,
    );
    assert.deepEqual(r.commissions.map((c) => [c.operation_id, c.part_ntemo]), [['a', 800], ['b', 400], ['c', 480]]);
    assert.deepEqual(r.lignes.map((l) => [l.libelle.slice(0, 30), l.quantite, l.montant_ht]), [
      ['Part NTÊMO des commissions sur', 1, 1_200],
      ['Part NTÊMO des commissions sur', 1, 480],
      ['Licence de la plateforme : for', 1, 25_000],
      ['Licence de la plateforme : cli', 3, 1_500],
    ]);
    assert.equal(r.total_commissions, 4_201);
    assert.equal(r.part_ntemo, 1_680);
    assert.equal(r.montant_ht, 28_180);
    assert.equal(calculerReleve([], 10, { ...CONV, licence_mode: 'AUCUNE' }).montant_ht, 0);
  });
});

describe('Relevés et factures (base)', () => {
  let pg: PgTemporaire;
  let pool: Pool;
  const MOI = { uid: 'admin', nom: 'Alain ADMIN' };
  const GEST = { uid: 'gest', nom: 'Grâce GESTION' };
  const aujourdhui = new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Brazzaville' }).format(new Date());
  const moisCourant = aujourdhui.slice(0, 7);
  const [a, m] = moisCourant.split('-').map(Number);
  const moisPrecedent = m === 1 ? `${a - 1}-12` : `${a}-${String(m - 1).padStart(2, '0')}`;
  const ctx = (emf: string) => ({
    emetteur: { raison_sociale: 'NTÊMO Fin', delai_paiement_jours: 30 },
    destinataire: { code: emf, raison_sociale: `EMF ${emf}` },
    taux_tva: 0.189,
    aujourdhui,
  });

  /** Un EMF avec deux clients, une tontine (2 tours versés) et une collecte (1 retrait), datés du mois précédent. */
  async function emfAvecActivite(emf: string) {
    const ouvrir = (type: 'EPARGNE_CLIENT' | 'GROUPE_TONTINE' | 'GROUPE_COLLECTE', titulaireType: 'UTILISATEUR' | 'TONTINE' | 'COLLECTE', id: string) =>
      enTransaction(pool, (c) => ouvrirCompte(c, { emfId: emf, type, titulaireType, titulaireId: id }));
    const [c1, c2, ton, col] = [await ouvrir('EPARGNE_CLIENT', 'UTILISATEUR', 'c1'), await ouvrir('EPARGNE_CLIENT', 'UTILISATEUR', 'c2'), await ouvrir('GROUPE_TONTINE', 'TONTINE', 't1'), await ouvrir('GROUPE_COLLECTE', 'COLLECTE', 'k1')];
    const op = (type: string, montant: number, frais: number, mvts: [Compte | string, 'DEBIT' | 'CREDIT', number][]) =>
      enTransaction(pool, async (c) => {
        const ids = await Promise.all(mvts.map(async ([x]) => (typeof x === 'string' ? (await compteTechnique(c, emf, x as 'MARCHAND_MTN' | 'PRODUITS_EMF')).id : x.id)));
        const { operation } = await creerOperation(
          c,
          { reference: `${type}-${randomUUID()}`, emfId: emf, type, montant, frais, canal: 'SYSTEME', initiateur: { type: 'SYSTEME', id: 'test' } },
          mvts.map(([, sens, mt], i) => ({ compteId: ids[i], sens, montant: mt })),
        );
        await comptabiliser(c, operation.id);
        return operation.id;
      });
    // Dépôts en espèces pour alimenter les clients, puis cotisations, tours et collecte.
    for (const cl of [c1, c2]) await op('DEPOT_ESPECES', 200_000, 0, [['MARCHAND_MTN', 'DEBIT', 200_000], [cl, 'CREDIT', 200_000]]);
    for (const cl of [c1, c2, c1, c2]) await op('COTISATION_TONTINE', 50_000, 0, [[cl, 'DEBIT', 50_000], [ton, 'CREDIT', 50_000]]);
    await op('VERSEMENT_TOUR', 100_000, 2_000, [[ton, 'DEBIT', 100_000], [c1, 'CREDIT', 98_000], ['PRODUITS_EMF', 'CREDIT', 2_000]]);
    await op('VERSEMENT_TOUR', 100_000, 2_000, [[ton, 'DEBIT', 100_000], [c2, 'CREDIT', 98_000], ['PRODUITS_EMF', 'CREDIT', 2_000]]);
    await op('CONTRIBUTION_COLLECTE', 80_000, 0, [[c1, 'DEBIT', 80_000], [col, 'CREDIT', 80_000]]);
    await op('RETRAIT_COLLECTE', 80_000, 1_200, [[col, 'DEBIT', 80_000], [c2, 'CREDIT', 78_800], ['PRODUITS_EMF', 'CREDIT', 1_200]]);
    // Tout est daté du 10 du mois précédent (démonstration : seules les dates bougent).
    await enTransaction(pool, async (c) => {
      await c.query('SET LOCAL session_replication_role = replica');
      const quand = `${moisPrecedent}-10T10:00:00+01:00`;
      await c.query(`UPDATE operations SET initiee_le = $2, terminee_le = $2 WHERE emf_id = $1`, [emf, quand]);
      await c.query(`UPDATE ecritures e SET cree_le = $2 FROM comptes cp WHERE cp.id = e.compte_id AND cp.emf_id = $1`, [emf, quand]);
    });
  }

  before(async () => {
    pg = await demarrerPostgres();
    pool = creerPool(pg.url);
    await migrer(pool);
    await emfAvecActivite('emf-f');
    await emfAvecActivite('emf-g');
    await emfAvecActivite('emf-h');
  });
  after(async () => {
    await pool?.end();
    await pg?.arreter();
  });

  let releveId = '';

  test('aperçu du mois : commissions réellement prélevées et clients actifs', async () => {
    const r = await apercuReleve(pool, 'emf-f', moisPrecedent, CONV);
    assert.equal(r.clients_actifs, 2);
    assert.equal(r.total_commissions, 5_200);
    assert.equal(r.part_ntemo, 2_080); // 40 % de 4 000 + 40 % de 1 200
    assert.equal(r.montant_ht, 2_080 + 25_000 + 2 * 500);
  });

  test('établissement : mois en cours refusé, un seul relevé par mois, opérations réservées', async () => {
    await assert.rejects(etablirReleve(pool, 'emf-f', moisCourant, aujourdhui, CONV, MOI), /mois terminé/);
    releveId = (await etablirReleve(pool, 'emf-f', moisPrecedent, aujourdhui, CONV, MOI)).id;
    await assert.rejects(etablirReleve(pool, 'emf-f', moisPrecedent, aujourdhui, CONV, MOI), /existe déjà/);
    // Les opérations incluses ne sont plus proposées : impossible de les facturer deux fois.
    assert.equal((await apercuReleve(pool, 'emf-f', moisPrecedent, CONV)).total_commissions, 0);
    const d = await detailReleve(pool, releveId, 'emf-f');
    assert.equal(d?.commissions.length, 3);
    assert.equal(await detailReleve(pool, releveId, 'emf-f', true), null, 'brouillon invisible pour l’EMF');
  });

  test('contestation par l’EMF, annulation par NTÊMO, nouveau relevé', async () => {
    await assert.rejects(deciderReleve(pool, releveId, 'emf-f', { valider: true }, GEST, ctx('emf-f')), /n’attend pas de décision/);
    await envoyerReleve(pool, releveId);
    await assert.rejects(deciderReleve(pool, releveId, 'emf-g', { valider: true }, GEST, ctx('emf-g')), /introuvable/);
    await assert.rejects(deciderReleve(pool, releveId, 'emf-f', { valider: false, motif: 'non' }, GEST, ctx('emf-f')), /trop court/);
    const r = await deciderReleve(pool, releveId, 'emf-f', { valider: false, motif: 'Le forfait de licence devait être de 20 000 FCFA ce mois-ci.' }, GEST, ctx('emf-f'));
    assert.deepEqual(r, { statut: 'CONTESTE', facture: null });
    await annulerReleve(pool, releveId, 'Contestation fondée : forfait corrigé.');
    assert.equal((await apercuReleve(pool, 'emf-f', moisPrecedent, CONV)).total_commissions, 5_200, 'opérations de nouveau facturables');
    releveId = (await etablirReleve(pool, 'emf-f', moisPrecedent, aujourdhui, { ...CONV, licence_forfait_mensuel: 20_000 }, MOI)).id;
    await envoyerReleve(pool, releveId);
  });

  test('validation : facture émise avec numéro, TVA et lignes du relevé', async () => {
    const r = await deciderReleve(pool, releveId, 'emf-f', { valider: true }, GEST, ctx('emf-f'));
    assert.equal(r.statut, 'VALIDE');
    assert.equal(r.facture?.numero, numeroFacture(Number(aujourdhui.slice(0, 4)), 1));
    const ht = 2_080 + 20_000 + 1_000;
    assert.equal(r.facture?.montant_ttc, ht + montantTva(ht, 0.189));
    const f = await detailFacture(pool, r.facture!.id, 'emf-f');
    assert.equal(f?.lignes.length, 4);
    assert.equal(f?.facture.taux_tva, 0.189);
    assert.equal(await detailFacture(pool, r.facture!.id, 'emf-g'), null);
    await assert.rejects(annulerReleve(pool, releveId, 'Trop tard pour annuler.'), /validé/);
  });

  test('deux validations simultanées : deux numéros consécutifs, sans trou ni doublon', async () => {
    const ids = [];
    for (const emf of ['emf-g', 'emf-h']) {
      const { id } = await etablirReleve(pool, emf, moisPrecedent, aujourdhui, CONV, MOI);
      await envoyerReleve(pool, id);
      ids.push([id, emf]);
    }
    const r = await Promise.all(ids.map(([id, emf]) => deciderReleve(pool, id, emf, { valider: true }, GEST, ctx(emf))));
    const an = Number(aujourdhui.slice(0, 4));
    assert.deepEqual(r.map((x) => x.facture!.numero).sort(), [numeroFacture(an, 2), numeroFacture(an, 3)]);
    assert.deepEqual((await listerFactures(pool, null)).map((f) => f.numero), [3, 2, 1].map((n) => numeroFacture(an, n)));
  });

  test('la base interdit : trou dans la numérotation, facture modifiée ou supprimée, opération facturée deux fois', async () => {
    await assert.rejects(enTransaction(pool, (c) => c.query('UPDATE compteurs_factures SET dernier = dernier + 1')), /trou dans la numérotation/);
    await assert.rejects(pool.query('UPDATE factures SET montant_ht = 1'), /ne se modifie pas/);
    await assert.rejects(pool.query('DELETE FROM factures'), /ne se supprime pas/);
    await assert.rejects(pool.query('UPDATE lignes_facture SET montant_ht = 1'), /ajout seul/);
    await assert.rejects(pool.query(`UPDATE releves_commissions SET statut = 'ANNULE', motif_annulation = 'x' WHERE statut = 'VALIDE'`), /transition de relevé interdite/);
    const { rows } = await pool.query<{ operation_id: string }>('SELECT operation_id FROM commissions LIMIT 1');
    await assert.rejects(
      enTransaction(pool, async (c) => {
        const id = (await c.query<{ id: string }>(
          `INSERT INTO releves_commissions (emf_id, periode, convention_reference, part_ntemo_pct, total_commissions, part_ntemo, montant_ht, etabli_par, etabli_par_nom)
           VALUES ('emf-x', '2020-01', 'C', 40, 0, 0, 0, 'x', 'x') RETURNING id`,
        )).rows[0].id;
        await c.query(`INSERT INTO commissions VALUES ($1, $2, 'TOUR_TONTINE', 1, 1, 0)`, [rows[0].operation_id, id]);
      }),
      /duplicate key|commissions_pkey/,
    );
  });

  test('paiement puis tentative d’annulation', async () => {
    const [f] = (await listerFactures(pool, 'emf-f'));
    await assert.rejects(marquerPayee(pool, f.id, '2000-01-01', 'VIR-001', MOI), /antérieure/);
    await marquerPayee(pool, f.id, aujourdhui, 'VIR-2026-1188', MOI);
    await assert.rejects(annulerFacture(pool, f.id, 'Annulation demandée après coup par erreur.', MOI, aujourdhui), /non payée/);
    const g = (await listerFactures(pool, 'emf-g'))[0];
    const av = await annulerFacture(pool, g.id, 'Erreur sur le destinataire, avoir à établir.', MOI, aujourdhui);
    const d = await detailFacture(pool, g.id, null);
    assert.equal(d?.facture.statut, 'ANNULEE');
    assert.match(d!.facture.motif_annulation!, /^Avoir AV-/);
    // Annuler = émettre l'avoir total : mêmes montants que la facture, rien à rembourser.
    assert.equal(av.numero, numeroAvoir(Number(aujourdhui.slice(0, 4)), 1));
    assert.equal(d!.avoirs.length, 1);
    assert.equal(d!.avoirs[0].total, true);
    assert.equal(d!.avoirs[0].montant_ttc, d!.facture.montant_ttc);
    assert.equal(d!.avoirs[0].a_rembourser, false);
    assert.equal(d!.facture.avoirs_ttc, d!.facture.montant_ttc);
    await assert.rejects(emettreAvoir(pool, { factureId: g.id, montantHt: null, motif: 'Deuxième avoir total sur la même facture.', aujourdhui, par: MOI }), /annulée/);
  });

  test('avoirs partiels sur une facture payée : à rembourser, TVA soldée sans écart d’arrondi', async () => {
    const f = (await listerFactures(pool, 'emf-f'))[0];
    assert.equal(f.statut, 'PAYEE');
    await assert.rejects(emettreAvoir(pool, { factureId: f.id, montantHt: 1_001, motif: 'trop court', aujourdhui, par: MOI }), /trop court/);
    const a1 = await emettreAvoir(pool, { factureId: f.id, montantHt: 1_001, motif: 'Commission d’un tour versé par erreur, à rembourser.', aujourdhui, par: MOI });
    assert.equal(a1.a_rembourser, true);
    assert.equal(a1.facture_statut, 'PAYEE', 'une facture payée reste payée');
    await assert.rejects(emettreAvoir(pool, { factureId: f.id, montantHt: null, motif: 'Avoir total alors que des partiels existent.', aujourdhui, par: MOI }), /partiels existent/);
    await assert.rejects(emettreAvoir(pool, { factureId: f.id, montantHt: f.montant_ht, motif: 'Avoir supérieur au reste de la facture.', aujourdhui, par: MOI }), /reste de la facture/);
    await emettreAvoir(pool, { factureId: f.id, montantHt: f.montant_ht - 1_001, motif: 'Solde de la facture : convention résiliée au 1er du mois.', aujourdhui, par: MOI });
    const d = (await detailFacture(pool, f.id, null))!;
    assert.equal(d.avoirs.length, 2);
    assert.equal(d.avoirs.reduce((x, a) => x + a.montant_tva, 0), d.facture.montant_tva, 'la TVA des avoirs retombe exactement sur celle de la facture');
    assert.equal(d.facture.avoirs_ttc, d.facture.montant_ttc);
    await assert.rejects(emettreAvoir(pool, { factureId: f.id, montantHt: 1, motif: 'Encore un avoir sur une facture déjà soldée.', aujourdhui, par: MOI }), /entièrement couverte/);
  });

  test('avoirs partiels sur une facture émise : elle passe à ANNULEE quand ils couvrent tout', async () => {
    const h = (await listerFactures(pool, 'emf-h'))[0];
    assert.equal(h.statut, 'EMISE');
    const a = await emettreAvoir(pool, { factureId: h.id, montantHt: 5_000, motif: 'Licence d’un client compté deux fois dans le relevé.', aujourdhui, par: MOI });
    assert.equal(a.facture_statut, 'EMISE');
    assert.equal(a.a_rembourser, false);
    const b = await emettreAvoir(pool, { factureId: h.id, montantHt: h.montant_ht - 5_000, motif: 'Reste de la facture : relevé repris intégralement.', aujourdhui, par: MOI });
    assert.equal(b.facture_statut, 'ANNULEE');
    assert.equal((await listerAvoirs(pool, 'emf-h')).length, 2);
    assert.deepEqual((await listerAvoirs(pool, null)).map((x) => x.numero), [5, 4, 3, 2, 1].map((n) => numeroAvoir(Number(aujourdhui.slice(0, 4)), n)));
  });

  test('la base interdit : avoir modifié ou supprimé, trou de numérotation, avoirs au-delà de la facture', async () => {
    await assert.rejects(pool.query('UPDATE avoirs SET montant_ht = 1'), /ne se modifie ni ne se supprime/);
    await assert.rejects(pool.query('DELETE FROM avoirs'), /ne se modifie ni ne se supprime/);
    await assert.rejects(enTransaction(pool, (c) => c.query('UPDATE compteurs_avoirs SET dernier = dernier + 1')), /trou dans la numérotation/);
    const h = (await listerFactures(pool, 'emf-h'))[0];
    await assert.rejects(
      enTransaction(pool, async (c) => {
        const an = Number(aujourdhui.slice(0, 4));
        const r = (await c.query<{ dernier: number }>('UPDATE compteurs_avoirs SET dernier = dernier + 1 WHERE annee = $1 RETURNING dernier', [an])).rows[0].dernier;
        await c.query(
          `INSERT INTO avoirs (numero, annee, rang, facture_id, emf_id, date_emission, total, motif, montant_ht, taux_tva, montant_tva, montant_ttc, a_rembourser, emetteur, destinataire, emis_par, emis_par_nom)
           VALUES ($1, $2, $3, $4, 'emf-h', $5, false, 'Tentative directe en SQL au-delà du montant.', 1, 0.189, 0, 1, false, '{}', '{}', 'x', 'x')`,
          [`AV-X-${r}`, an, r, h.id, aujourdhui],
        );
      }),
      /facture annulée|dépasserait/,
    );
  });

  test('règlement des avoirs : remboursement ou déduction, une seule fois, sans jamais perdre la somme due', async () => {
    const motif = 'Correction convenue avec l’établissement pour ce test.';
    /** Facture de licence (forfait seul) pour un mois ancien sans activité : 25 000 HT, 29 725 TTC. */
    const facturer = async (emf: string, periode: string) => {
      const r = await etablirReleve(pool, emf, periode, aujourdhui, CONV, MOI);
      await envoyerReleve(pool, r.id);
      return (await deciderReleve(pool, r.id, emf, { valider: true }, GEST, ctx(emf))).facture!;
    };
    const lire = async (id: string) => (await detailFacture(pool, id, null))!;

    // Les revenus du mois déduisent les avoirs : la facture payée d'emf-f est entièrement couverte.
    const ind = await indicateursFinanciers(pool, 'emf-f', moisPrecedent, 1);
    assert.equal(ind.parMoisEmf[0].revenus_ht, 0);

    const payee = (await listerFactures(pool, 'emf-f')).find((f) => f.statut === 'PAYEE')!;
    const [petit, grand] = (await lire(payee.id)).avoirs;
    const b = await facturer('emf-f', '2020-01');
    const autreEmf = await facturer('emf-g', '2020-01');

    await assert.rejects(reglerAvoir(pool, petit.id, { mode: 'DEDUCTION', factureId: autreEmf.id }, MOI, aujourdhui), /même EMF/);
    await assert.rejects(reglerAvoir(pool, petit.id, { mode: 'DEDUCTION', factureId: payee.id }, MOI, aujourdhui), /à payer/);
    assert.deepEqual(await reglerAvoir(pool, petit.id, { mode: 'DEDUCTION', factureId: b.id }, MOI, aujourdhui), { facture_soldee: false });
    let d = await lire(b.id);
    assert.equal(d.facture.statut, 'EMISE');
    assert.equal(d.facture.deductions_ttc, petit.montant_ttc);
    assert.deepEqual(d.deductions.map((x) => x.numero), [petit.numero]);
    await assert.rejects(reglerAvoir(pool, petit.id, { mode: 'REMBOURSEMENT', regleLe: aujourdhui, reference: 'VIR-1' }, MOI, aujourdhui), /déjà réglé/);

    // La facture B, déjà réduite, ne peut plus être annulée : la déduction serait perdue pour l'EMF.
    await assert.rejects(emettreAvoir(pool, { factureId: b.id, montantHt: null, motif, aujourdhui, par: MOI }), /déjà été déduit/);

    // Remboursement par virement : date et référence obligatoires.
    await assert.rejects(reglerAvoir(pool, grand.id, { mode: 'REMBOURSEMENT', regleLe: '2999-01-01', reference: 'VIR-2' }, MOI, aujourdhui), /futur/);
    await assert.rejects(reglerAvoir(pool, grand.id, { mode: 'REMBOURSEMENT', regleLe: aujourdhui, reference: ' ' }, MOI, aujourdhui), /Référence/);
    await reglerAvoir(pool, grand.id, { mode: 'REMBOURSEMENT', regleLe: aujourdhui, reference: 'VIR-2' }, MOI, aujourdhui);
    assert.equal((await lire(payee.id)).avoirs[1].reglement_mode, 'REMBOURSEMENT');

    // Deux déductions simultanées sur une même facture : une seule passe, et elle la solde.
    const c = await facturer('emf-f', '2020-02');
    const avoirs = [];
    for (const periode of ['2020-03', '2020-04']) {
      const f = await facturer('emf-f', periode);
      await marquerPayee(pool, f.id, aujourdhui, 'VIR-TEST', MOI);
      avoirs.push(await emettreAvoir(pool, { factureId: f.id, montantHt: null, motif, aujourdhui, par: MOI }));
    }
    const r = await Promise.allSettled(avoirs.map((a) => reglerAvoir(pool, a.id, { mode: 'DEDUCTION', factureId: c.id }, MOI, aujourdhui)));
    assert.deepEqual(r.map((x) => x.status).sort(), ['fulfilled', 'rejected']);
    d = await lire(c.id);
    assert.equal(d.facture.statut, 'PAYEE');
    assert.match(d.facture.reference_paiement!, /^Déduction de l’avoir AV-/);

    // Avoir partiel égal au reste d'une facture déjà réduite par une déduction : plus rien à payer, elle est soldée.
    const source = await facturer('emf-f', '2020-05');
    await marquerPayee(pool, source.id, aujourdhui, 'VIR-TEST', MOI);
    const du = await emettreAvoir(pool, { factureId: source.id, montantHt: 5000, motif, aujourdhui, par: MOI });
    const e = await facturer('emf-f', '2020-06');
    await reglerAvoir(pool, du.id, { mode: 'DEDUCTION', factureId: e.id }, MOI, aujourdhui);
    const dernier = await emettreAvoir(pool, { factureId: e.id, montantHt: 20000, motif, aujourdhui, par: MOI });
    assert.equal(dernier.facture_statut, 'PAYEE');
    assert.equal(dernier.a_rembourser, false);
    d = await lire(e.id);
    assert.equal(d.facture.statut, 'PAYEE');
    assert.equal(d.facture.montant_ttc - d.facture.avoirs_avant_paiement_ttc - d.facture.deductions_ttc, 0);

    // Un avoir qui a déjà réduit sa facture n'est pas remboursable ; un règlement est figé.
    const annulee = (await listerAvoirs(pool, 'emf-h'))[0];
    await assert.rejects(reglerAvoir(pool, annulee.id, { mode: 'REMBOURSEMENT', regleLe: aujourdhui, reference: 'VIR-3' }, MOI, aujourdhui), /pas à rembourser/);
    await assert.rejects(pool.query('UPDATE reglements_avoirs SET montant_ttc = 1'), /ne se modifie ni ne se supprime/);
    await assert.rejects(pool.query('DELETE FROM reglements_avoirs'), /ne se modifie ni ne se supprime/);
  });
});
