import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { creerPool, enTransaction, migrer, type Pool } from '../src/base.ts';
import { compteCollecte, demanderContributionCollecteMobileMoney, demanderDepotMobileMoney, lireCompte, ouvrirCompte } from '../src/registre.ts';
import {
  extraireConfirmationAirtel,
  extraireConfirmationMtn,
  signatureDepuisEntetes,
  signerCorpsHmac,
  traiterWebhookOperateur,
  verifierSignatureHmac,
} from '../src/webhooks.ts';
import { demarrerPostgres, type PgTemporaire } from './pgTemporaire.ts';

const EMF = 'emf-webhook';
const SECRET = 'secret-partage-test';
const CLIENT = { type: 'UTILISATEUR', id: 'client-wh' } as const;
let pg: PgTemporaire;
let pool: Pool;
const ref = (p: string) => `${p}-${randomUUID()}`;

before(async () => {
  pg = await demarrerPostgres();
  pool = creerPool(pg.url);
  await migrer(pool);
});
after(async () => {
  await pool?.end();
  await pg?.arreter();
});

async function depotEnAttente(montant: number, operateur: 'MTN' | 'AIRTEL' = 'MTN') {
  const compte = await enTransaction(pool, (c) => ouvrirCompte(c, { emfId: EMF, type: 'EPARGNE_CLIENT', titulaireType: 'UTILISATEUR', titulaireId: randomUUID() }));
  const { operation } = await demanderDepotMobileMoney(pool, {
    reference: ref('dep'), emfId: EMF, operateur, numero: '+242060000001', compteClientId: compte.id, montant, frais: 0, initiateur: CLIENT,
  });
  return { compte, operation };
}

/** Simule l'envoi HTTP : corps JSON brut, signé ou non. */
function envoyer(operateur: 'MTN' | 'AIRTEL', corps: unknown, signature?: string, secret: string | undefined = SECRET) {
  const brut = Buffer.from(JSON.stringify(corps));
  return traiterWebhookOperateur(pool, {
    operateur,
    corpsBrut: brut,
    corps,
    signatureRecue: signature === undefined ? signerCorpsHmac(brut, SECRET) : signature,
    secret,
  });
}

const solde = async (id: string) => Number((await lireCompte(pool, id)).solde);

describe('Signature HMAC', () => {
  test('hexadécimal, base64 et préfixe sha256= acceptés ; corps modifié refusé', () => {
    const corps = Buffer.from('{"a":1}');
    const hex = signerCorpsHmac(corps, SECRET);
    assert.ok(verifierSignatureHmac(corps, hex, SECRET));
    assert.ok(verifierSignatureHmac(corps, `sha256=${hex}`, SECRET));
    assert.ok(verifierSignatureHmac(corps, Buffer.from(hex, 'hex').toString('base64'), SECRET));
    assert.equal(verifierSignatureHmac(Buffer.from('{"a":2}'), hex, SECRET), false);
    assert.equal(verifierSignatureHmac(corps, hex, 'autre-secret'), false);
    assert.equal(verifierSignatureHmac(corps, undefined, SECRET), false);
  });
  test('en-têtes propres à chaque opérateur', () => {
    assert.equal(signatureDepuisEntetes({ 'x-mtn-signature': 'abc' }, 'MTN'), 'abc');
    assert.equal(signatureDepuisEntetes({ 'x-airtel-signature': ['def'] }, 'AIRTEL'), 'def');
    assert.equal(signatureDepuisEntetes({ 'x-mtn-signature': 'abc' }, 'AIRTEL'), undefined);
  });
});

describe('Lecture des messages des opérateurs', () => {
  test('MTN : statuts traduits, message incomplet rejeté', () => {
    const m = extraireConfirmationMtn({ externalId: 'op1', financialTransactionId: 'F1', amount: '5000', status: 'SUCCESSFUL' });
    assert.deepEqual(m, { operationId: 'op1', refExterne: 'F1', statut: 'SUCCES', montant: 5000, motif: undefined });
    assert.equal(extraireConfirmationMtn({ externalId: 'op1', financialTransactionId: 'F1', amount: 5000, status: 'FAILED', reason: 'LOW_BALANCE' })?.motif, 'LOW_BALANCE');
    assert.equal(extraireConfirmationMtn({ externalId: 'op1', amount: 5000, status: 'SUCCESSFUL' }), null);
    assert.equal(extraireConfirmationMtn({ externalId: 'op1', financialTransactionId: 'F1', amount: 12.5, status: 'SUCCESSFUL' }), null);
    assert.equal(extraireConfirmationMtn({ externalId: 'op1', financialTransactionId: 'F1', amount: 10, status: 'INCONNU' }), null);
  });
  test('Airtel : enveloppe transaction et codes TS/TF/TIP', () => {
    const a = extraireConfirmationAirtel({ transaction: { id: 'op2', airtel_money_id: 'A2', amount: 3000, status_code: 'TS' } });
    assert.equal(a?.statut, 'SUCCES');
    assert.equal(a?.refExterne, 'A2');
    assert.equal(extraireConfirmationAirtel({ transaction: { id: 'op2', amount: 3000, status_code: 'TF', message: 'Refusé' } })?.statut, 'ECHEC');
    assert.equal(extraireConfirmationAirtel({ transaction: { id: 'op2', amount: 3000, status_code: 'TIP' } })?.statut, 'EN_COURS');
  });
});

describe('Traitement complet', () => {
  test('MTN signé : le dépôt est crédité une seule fois même si la notification est renvoyée', async () => {
    const { compte, operation } = await depotEnAttente(10_000);
    const corps = { externalId: operation.id, financialTransactionId: ref('F'), amount: 10_000, status: 'SUCCESSFUL' };
    const r1 = await envoyer('MTN', corps);
    assert.deepEqual([r1.codeHttp, r1.resultat], [200, 'CREDITE']);
    const r2 = await envoyer('MTN', corps);
    assert.equal(r2.codeHttp, 200);
    assert.equal(await solde(compte.id), 10_000);
  });

  test('signature fausse : 401, rien n’est crédité', async () => {
    const { compte, operation } = await depotEnAttente(8_000);
    const r = await envoyer('MTN', { externalId: operation.id, financialTransactionId: ref('F'), amount: 8_000, status: 'SUCCESSFUL' }, 'f'.repeat(64));
    assert.deepEqual([r.codeHttp, r.resultat], [401, 'SIGNATURE_INVALIDE']);
    assert.equal(await solde(compte.id), 0);
  });

  test('montant différent : 409 ; opération inconnue : 404 ; corps invalide : 400 ; secret absent : 503', async () => {
    const { compte, operation } = await depotEnAttente(7_000);
    const r = await envoyer('MTN', { externalId: operation.id, financialTransactionId: ref('F'), amount: 70_000, status: 'SUCCESSFUL' });
    assert.equal(r.codeHttp, 409);
    assert.equal(await solde(compte.id), 0);
    assert.equal((await envoyer('MTN', { externalId: randomUUID(), financialTransactionId: ref('F'), amount: 7_000, status: 'SUCCESSFUL' })).codeHttp, 404);
    assert.equal((await envoyer('MTN', { bonjour: true })).codeHttp, 400);
    assert.equal((await envoyer('MTN', { bonjour: true }, 'x'.repeat(64))).codeHttp, 401);
    assert.equal((await envoyer('MTN', {}, undefined, '')).codeHttp, 503);
  });

  test('statut intermédiaire signé : 202, l’opération reste en attente', async () => {
    const { compte, operation } = await depotEnAttente(6_000, 'AIRTEL');
    const r = await envoyer('AIRTEL', { transaction: { id: operation.id, airtel_money_id: ref('A'), amount: 6_000, status_code: 'TIP' } });
    assert.deepEqual([r.codeHttp, r.resultat], [202, 'EN_COURS']);
    assert.equal(await solde(compte.id), 0);
  });

  test('Airtel : un message signé par MTN pour une opération Airtel est refusé', async () => {
    const { compte, operation } = await depotEnAttente(5_000, 'AIRTEL');
    const r = await envoyer('MTN', { externalId: operation.id, financialTransactionId: ref('F'), amount: 5_000, status: 'SUCCESSFUL' });
    assert.equal(r.codeHttp, 409);
    assert.equal(await solde(compte.id), 0);
  });

  test('contribution à une collecte par mobile money : créditée à la confirmation, apresCredit appelé', async () => {
    const collecteId = randomUUID();
    const { operation } = await demanderContributionCollecteMobileMoney(pool, {
      reference: ref('col'), emfId: EMF, collecteId, operateur: 'AIRTEL', numero: '+242050000002', montant: 4_000, frais: 100, initiateur: CLIENT,
    });
    assert.equal(operation.statut, 'EN_ATTENTE_OPERATEUR');
    let appels = 0;
    const corps = { transaction: { id: operation.id, airtel_money_id: ref('A'), amount: 4_000, status_code: 'TS' } };
    const brut = Buffer.from(JSON.stringify(corps));
    const r = await traiterWebhookOperateur(pool, {
      operateur: 'AIRTEL', corpsBrut: brut, corps, signatureRecue: signerCorpsHmac(brut, SECRET), secret: SECRET,
      apresCredit: async () => { appels++; },
    });
    assert.equal(r.resultat, 'CREDITE');
    assert.equal(appels, 1);
    const collecte = await enTransaction(pool, (c) => compteCollecte(c, EMF, collecteId));
    assert.equal(Number(collecte.solde), 3_900);
  });
});
