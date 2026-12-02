import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { creerPool, enTransaction, migrer, type Pool } from '../src/base.ts';
import {
  cloturerJournee,
  comparer,
  etatJournee,
  importerReleve,
  justifierEcart,
  listeJournees,
  statutSelonEcarts,
  syntheseRapprochements,
  tauxCouverture,
  tresorerie,
  type LigneReleve,
  type OperationRapprochee,
} from '../src/rapprochement.ts';
import { demanderDepotMobileMoney, demanderRetraitMobileMoney, ouvrirCompte, traiterConfirmation } from '../src/registre.ts';
import { demarrerPostgres, type PgTemporaire } from './pgTemporaire.ts';

const maintenant = () => new Date().toISOString();

describe('Comparaison d’un relevé (pur)', () => {
  const op = (id: string, ref: string | null, montant: number, type = 'DEPOT_MM', statut = 'REUSSIE'): OperationRapprochee => ({ id, type, statut, montant, ref_operateur: ref });
  const ligne = (ref: string, montant: number, sens: 'ENTREE' | 'SORTIE' = 'ENTREE'): LigneReleve => ({ ref_operateur: ref, montant, sens, horodatage: maintenant() });

  test('tout concorde : aucun écart', () => {
    const ops = [op('a', 'R1', 1000), op('b', 'R2', 500, 'RETRAIT_MM')];
    assert.deepEqual(comparer([ligne('R1', 1000), ligne('R2', 500, 'SORTIE')], ops, new Map(ops.map((o) => [o.ref_operateur!, o]))), []);
  });

  test('les quatre types d’écart', () => {
    const ops = [op('a', 'R1', 1000), op('b', 'R2', 500), op('c', 'R3', 700)];
    const parRef = new Map(ops.map((o) => [o.ref_operateur!, o]));
    const e = comparer([ligne('R1', 1000), ligne('R1', 1000), ligne('R2', 450), ligne('RX', 300)], ops, parRef);
    assert.deepEqual(e.map((x) => [x.type_ecart, x.ref_operateur]), [
      ['DOUBLON', 'R1'],
      ['MONTANT_DIFFERENT', 'R2'],
      ['MANQUANT_PLATEFORME', 'RX'],
      ['MANQUANT_OPERATEUR', 'R3'],
    ]);
  });

  test('sens inversé et opération non réussie dans le registre', () => {
    const r = op('r', 'R9', 500, 'RETRAIT_MM');
    const p = op('p', 'R8', 200, 'DEPOT_MM', 'ECHOUEE');
    const e = comparer([ligne('R9', 500, 'ENTREE'), ligne('R8', 200)], [r], new Map([['R9', r], ['R8', p]]));
    assert.deepEqual(e.map((x) => x.type_ecart), ['MONTANT_DIFFERENT', 'MANQUANT_PLATEFORME']);
    assert.match(e[0].detail, /Sens inversé/);
  });

  test('statut et taux de couverture', () => {
    assert.equal(statutSelonEcarts(0, 0), 'EN_COURS');
    assert.equal(statutSelonEcarts(3, 1), 'ECARTS');
    assert.equal(statutSelonEcarts(3, 0), 'JUSTIFIE');
    assert.equal(tauxCouverture(1_050_000, 1_000_000), 105);
    assert.equal(tauxCouverture(999, 1000), 99.9);
    assert.equal(tauxCouverture(10, 0), null);
  });
});

describe('Rapprochement d’une journée (base)', () => {
  let pg: PgTemporaire;
  let pool: Pool;
  const EMF = 'emf-r';
  const MOI = { uid: 'gest-r', nom: 'Gestionnaire R' };
  const jour = new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Brazzaville' }).format(new Date());
  const CLIENT = { type: 'UTILISATEUR', id: 'cli' } as const;
  let enAttente: string;

  before(async () => {
    pg = await demarrerPostgres();
    pool = creerPool(pg.url);
    await migrer(pool);
    const cpt = await enTransaction(pool, (c) => ouvrirCompte(c, { emfId: EMF, type: 'EPARGNE_CLIENT', titulaireType: 'UTILISATEUR', titulaireId: 'cli' }));
    const depot = async (montant: number, ref: string | null) => {
      const { operation } = await demanderDepotMobileMoney(pool, { reference: `d-${randomUUID()}`, emfId: EMF, operateur: 'MTN', numero: '+242060000001', compteClientId: cpt.id, montant, frais: 0, initiateur: CLIENT });
      if (ref) await traiterConfirmation(pool, { operateur: 'MTN', refExterne: ref, operationId: operation.id, statut: 'SUCCES', montant, signatureValide: true, payload: {} });
      return operation.id;
    };
    await depot(50_000, 'MP1');
    await depot(30_000, 'MP2');
    const { operation } = await demanderRetraitMobileMoney(pool, { reference: `r-${randomUUID()}`, emfId: EMF, operateur: 'MTN', numero: '+242060000001', compteClientId: cpt.id, montant: 10_000, frais: 0, initiateur: CLIENT });
    await traiterConfirmation(pool, { operateur: 'MTN', refExterne: 'MP3', operationId: operation.id, statut: 'SUCCES', montant: 10_000, signatureValide: true, payload: {} });
    enAttente = await depot(20_000, null);
  });
  after(async () => {
    await pool?.end();
    await pg?.arreter();
  });

  const L = (ref: string, montant: number, sens: 'ENTREE' | 'SORTIE' = 'ENTREE'): LigneReleve => ({ ref_operateur: ref, montant, sens, horodatage: maintenant() });

  test('avant tout import : relevé MTN à importer, opération en attente ; Airtel sans activité ne bloque pas', async () => {
    const e = await etatJournee(pool, EMF, jour);
    assert.equal(e.rapprochement, null);
    assert.deepEqual(e.operateurs.MTN.plateforme, { nombre: 3, entrees: 80_000, sorties: 10_000 });
    assert.equal(e.operateurs.AIRTEL.plateforme.nombre, 0);
    assert.deepEqual(e.blocages, ['Relevé MTN à importer.', '1 opération(s) de la journée encore en attente de l’opérateur.']);
  });

  test('une ligne datée d’un autre jour est refusée', async () => {
    await assert.rejects(importerReleve(pool, EMF, jour, 'MTN', [{ ...L('MP1', 50_000), horodatage: '2020-01-01T10:00:00Z' }], MOI), /hors de la journée/);
  });

  test('import : quatre écarts détectés, statut ÉCARTS, clôture refusée', async () => {
    // MP1 en double, MP2 au mauvais montant, MP3 (retrait) absent, MPX inconnu du registre (le dépôt resté en attente).
    const r = await importerReleve(pool, EMF, jour, 'MTN', [L('MP1', 50_000), L('MP1', 50_000), L('MP2', 35_000), L('MPX', 20_000)], MOI);
    assert.deepEqual(r, { lignes: 4, ecarts: 4, statut: 'ECARTS' });
    const e = await etatJournee(pool, EMF, jour);
    assert.deepEqual(e.ecarts.map((x) => x.type_ecart).sort(), ['DOUBLON', 'MANQUANT_OPERATEUR', 'MANQUANT_PLATEFORME', 'MONTANT_DIFFERENT']);
    assert.deepEqual(e.operateurs.MTN.releve, { nombre: 4, entrees: 155_000, sorties: 0 });
    await assert.rejects(cloturerJournee(pool, EMF, jour, { mtn: 0, airtel: 0, banque: null }, MOI), /4 écart\(s\) à justifier/);
  });

  test('la base elle-même refuse la clôture avec un écart ouvert (RG-04)', async () => {
    await assert.rejects(pool.query(`UPDATE rapprochements SET statut = 'CLOTURE', cloture_le = now(), cloture_par = 'x', encours_clients = 0 WHERE emf_id = $1`, [EMF]), /écart\(s\) non justifié\(s\)/);
  });

  test('justifications : trop courte refusée, puis toutes justifiées ; réimport alors interdit', async () => {
    const e = await etatJournee(pool, EMF, jour);
    await assert.rejects(justifierEcart(pool, EMF, e.ecarts[0].id, 'vu', MOI), /trop courte/);
    await assert.rejects(justifierEcart(pool, 'autre-emf', e.ecarts[0].id, 'Justification suffisamment longue.', MOI), /introuvable/);
    let statut = '';
    for (const x of e.ecarts) statut = (await justifierEcart(pool, EMF, x.id, `Vérifié avec l’opérateur, ticket ${x.id} : régularisation prévue.`, MOI)).statut;
    assert.equal(statut, 'JUSTIFIE');
    await assert.rejects(justifierEcart(pool, EMF, e.ecarts[0].id, 'Une autre explication suffisamment longue.', MOI), /déjà justifié/);
    await assert.rejects(importerReleve(pool, EMF, jour, 'MTN', [L('MP1', 50_000)], MOI), /déjà justifiés/);
    await assert.rejects(pool.query(`UPDATE ecarts_rapprochement SET justification = 'Réécriture de l’histoire, interdite.'`), /justification ne se modifie pas/);
  });

  test('clôture : bloquée tant qu’une opération attend l’opérateur, puis acceptée ; la journée est alors figée', async () => {
    await assert.rejects(cloturerJournee(pool, EMF, jour, { mtn: 70_000, airtel: 0, banque: null }, MOI), /en attente de l’opérateur/);
    await traiterConfirmation(pool, { operateur: 'MTN', refExterne: 'MP4', operationId: enAttente, statut: 'ECHEC', montant: 20_000, signatureValide: true, payload: {}, motif: 'Délai dépassé' });
    const r = await cloturerJournee(pool, EMF, jour, { mtn: 70_000, airtel: 0, banque: 5_000 }, MOI);
    // Encours : 80 000 déposés − 10 000 retirés = 70 000 ; trésorerie constatée 75 000.
    assert.deepEqual(r, { encours_clients: 70_000, taux_couverture: 107.1 });
    await assert.rejects(importerReleve(pool, EMF, jour, 'AIRTEL', [], MOI), /clôturée/);
    await assert.rejects(pool.query('DELETE FROM lignes_releve'), /clôturée/);
    await assert.rejects(pool.query(`UPDATE rapprochements SET solde_constate_mtn = 1`), /clôturée/);
    await assert.rejects(cloturerJournee(pool, EMF, jour, { mtn: 1, airtel: 0, banque: null }, MOI), /déjà clôturée/);
  });

  test('liste des journées et trésorerie', async () => {
    const hier = new Date(Date.parse(`${jour}T12:00:00Z`) - 86_400_000).toISOString().slice(0, 10);
    const l = await listeJournees(pool, EMF, hier, jour);
    assert.deepEqual(l, [
      { journee: jour, operations: 3, statut: 'CLOTURE', ecarts_ouverts: 0 },
      { journee: hier, operations: 0, statut: null, ecarts_ouverts: 0 },
    ]);
    const t = await tresorerie(pool, EMF);
    assert.deepEqual(t.registre, { mtn: 70_000, airtel: 0, banque: 0, encours_clients: 70_000 });
    assert.equal(t.clotures[0].taux_couverture, 107.1);
    const syn = await syntheseRapprochements(pool, hier, jour);
    assert.deepEqual(syn, [
      {
        emf_id: EMF,
        jours_activite: 1,
        clotures: 1,
        en_cours: 0,
        ecarts_ouverts: 0,
        derniere_cloture: jour,
        dernier_taux_couverture: 107.1,
      },
    ]);
  });
});
