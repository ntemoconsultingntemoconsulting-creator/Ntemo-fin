import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { ouvrirCompteEpargneClient } from '../src/automatisations.ts';
import { creerPool, migrer, type Pool } from '../src/base.ts';
import { detecter, PARAMETRES_LBC_PAR_DEFAUT } from '../src/detectionLbc.ts';
import { chargerOperationsSurveillees } from '../src/lbc.ts';
import { demanderDepotMobileMoney, demanderRetraitMobileMoney, traiterConfirmation } from '../src/registre.ts';
import { demarrerPostgres, type PgTemporaire } from './pgTemporaire.ts';

const EMF = 'emf-lbc';
let pg: PgTemporaire;
let pool: Pool;

describe('Détection anti-blanchiment sur le registre', () => {
  before(async () => {
    pg = await demarrerPostgres();
    pool = creerPool(pg.url);
    await migrer(pool);
  });
  after(async () => {
    await pool.end();
    await pg.arreter();
  });

  test('extrait dépôts et retraits (via réservation parente) et détecte un aller-retour', async () => {
    const { compte } = await ouvrirCompteEpargneClient(pool, { emfId: EMF, clientUid: 'client-lbc', refCoreBanking: 'LBC-01' });

    const d = await demanderDepotMobileMoney(pool, {
      reference: 'lbc-dep-1',
      emfId: EMF,
      operateur: 'MTN',
      numero: '+242061112233',
      compteClientId: compte.id,
      montant: 2_500_000,
      frais: 0,
      initiateur: { type: 'UTILISATEUR', id: 'client-lbc' },
    });
    await traiterConfirmation(pool, {
      operateur: 'MTN',
      refExterne: 'MP-LBC-1',
      operationId: d.operation.id,
      statut: 'SUCCES',
      montant: 2_500_000,
      signatureValide: true,
      payload: {},
    });

    const ret = await demanderRetraitMobileMoney(pool, {
      reference: 'lbc-ret-1',
      emfId: EMF,
      compteClientId: compte.id,
      operateur: 'MTN',
      numero: '+242061112233',
      montant: 2_400_000,
      frais: 0,
      initiateur: { type: 'UTILISATEUR', id: 'client-lbc' },
    });
    await traiterConfirmation(pool, {
      operateur: 'MTN',
      refExterne: 'MP-LBC-2',
      operationId: ret.operation.id,
      statut: 'SUCCES',
      montant: 2_400_000,
      signatureValide: true,
      payload: {},
    });

    const ops = await chargerOperationsSurveillees(pool, EMF);
    assert.equal(ops.length, 2);
    assert.equal(ops.filter((o) => o.type === 'DEPOT').length, 1);
    assert.equal(ops.filter((o) => o.type === 'RETRAIT').length, 1);

    const alertes = detecter(ops, PARAMETRES_LBC_PAR_DEFAUT, new Date());
    assert.ok(alertes.some((a) => a.regle === 'MONTANT_ELEVE'));
    assert.ok(alertes.some((a) => a.regle === 'ALLER_RETOUR'));
  });
});
