import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { executerValidationApprouvee, ouvrirCompteEpargneClient } from '../src/automatisations.ts';
import { creerPool, enTransaction, migrer, type Pool } from '../src/base.ts';
import { demanderDepotMobileMoney, lireCompte, ouvrirCompte, traiterConfirmation } from '../src/registre.ts';
import { demarrerPostgres, type PgTemporaire } from './pgTemporaire.ts';

const EMF = 'emf-auto';
let pg: PgTemporaire;
let pool: Pool;

describe('Automatisations registre (KYC et double validation)', () => {
  before(async () => {
    pg = await demarrerPostgres();
    pool = creerPool(pg.url);
    await migrer(pool);
  });
  after(async () => {
    await pool.end();
    await pg.arreter();
  });

  test('ouverture de compte KYC idempotente et complétion de référence', async () => {
    const r1 = await ouvrirCompteEpargneClient(pool, { emfId: EMF, clientUid: 'client-1', refCoreBanking: null });
    assert.equal(r1.deja, false);
    assert.equal(r1.compte.solde, 0);
    assert.equal(r1.compte.ref_core_banking, null);

    const r2 = await ouvrirCompteEpargneClient(pool, { emfId: EMF, clientUid: 'client-1', refCoreBanking: 'EMFA-001' });
    assert.equal(r2.deja, true);
    assert.equal(r2.compte.id, r1.compte.id);
    assert.equal(r2.compte.ref_core_banking, 'EMFA-001');
  });

  test('exécution d’un réapprovisionnement marchand et idempotence', async () => {
    const r1 = await executerValidationApprouvee(pool, 'val-reappro-1', {
      emf_id: EMF,
      type: 'REAPPRO_MARCHAND',
      montant: 500_000,
      objet: { compte: 'MTN' },
    });
    assert.equal(r1.statut, 'EXECUTE');
    assert.equal(r1.deja, false);

    const r2 = await executerValidationApprouvee(pool, 'val-reappro-1', {
      emf_id: EMF,
      type: 'REAPPRO_MARCHAND',
      montant: 500_000,
      objet: { compte: 'MTN' },
    });
    assert.equal(r2.deja, true);
    assert.equal(r2.operation_id, r1.operation_id);

    const mtn = await pool.query<{ solde: number }>(`SELECT solde FROM comptes WHERE emf_id = $1 AND type = 'MARCHAND_MTN'`, [EMF]);
    const banque = await pool.query<{ solde: number }>(`SELECT solde FROM comptes WHERE emf_id = $1 AND type = 'BANQUE_EMF'`, [EMF]);
    assert.equal(mtn.rows[0].solde, 500_000);
    assert.equal(banque.rows[0].solde, -500_000);
  });

  test('exécution d’un retrait au-delà du seuil : réserve les fonds en attente de l’opérateur', async () => {
    const { compte } = await ouvrirCompteEpargneClient(pool, { emfId: EMF, clientUid: 'client-2', refCoreBanking: 'EMFA-002' });
    const dep = await demanderDepotMobileMoney(pool, {
      reference: 'dep-init-2',
      emfId: EMF,
      operateur: 'MTN',
      numero: '+242060001122',
      compteClientId: compte.id,
      montant: 1_000_000,
      frais: 0,
      initiateur: { type: 'UTILISATEUR', id: 'client-2' },
    });
    await traiterConfirmation(pool, {
      operateur: 'MTN',
      refExterne: 'MP-INIT-2',
      operationId: dep.operation.id,
      statut: 'SUCCES',
      montant: 1_000_000,
      signatureValide: true,
      payload: {},
    });

    const res = await executerValidationApprouvee(pool, 'val-ret-2', {
      emf_id: EMF,
      type: 'RETRAIT_SEUIL',
      montant: 750_000,
      objet: { client_uid: 'client-2', operateur: 'MTN', numero_mobile_money: '+242060001122' },
    });
    assert.equal(res.statut, 'EN_ATTENTE_OPERATEUR');
    const apres = await lireCompte(pool, compte.id);
    assert.equal(apres.solde, 250_000);
  });

  test('exécution d’un retrait de collecte : bloque les fonds si solde suffisant', async () => {
    const g = await enTransaction(pool, (c) =>
      ouvrirCompte(c, { emfId: EMF, type: 'GROUPE_COLLECTE', titulaireType: 'COLLECTE', titulaireId: 'col-1' }),
    );
    await assert.rejects(
      executerValidationApprouvee(pool, 'val-col-vide', {
        emf_id: EMF,
        type: 'RETRAIT_COLLECTE',
        montant: 100_000,
        objet: { collecte_id: 'col-1' },
      }),
      /insuffisant/,
    );
    assert.equal(g.solde, 0);
  });
});
