import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { creerPool, enTransaction, migrer, type Pool } from '../src/base.ts';
import { mouvementTontine, paiementsTontine, soldesTontine, type MouvementTontine } from '../src/tontines.ts';
import { compteTechnique, controlerIntegrite, demanderDepotMobileMoney, ErreurRegistre, lireCompte, ouvrirCompte, traiterConfirmation, type Compte } from '../src/registre.ts';
import { demarrerPostgres, type PgTemporaire } from './pgTemporaire.ts';

let pg: PgTemporaire;
let pool: Pool;
const EMF = 'emf-t';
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

async function membre(montant = 50_000): Promise<Compte> {
  const c = await enTransaction(pool, (x) =>
    ouvrirCompte(x, { emfId: EMF, type: 'EPARGNE_CLIENT', titulaireType: 'UTILISATEUR', titulaireId: randomUUID(), refCoreBanking: ref('CB') }),
  );
  const { operation } = await demanderDepotMobileMoney(pool, {
    reference: ref('dep'), emfId: EMF, operateur: 'MTN', numero: '+242060000000', compteClientId: c.id, montant, frais: 0, initiateur: { type: 'UTILISATEUR', id: c.titulaire_id },
  });
  await traiterConfirmation(pool, { operateur: 'MTN', refExterne: ref('mtn'), operationId: operation.id, statut: 'SUCCES', montant, signatureValide: true, payload: {} });
  return c;
}
const solde = async (id: string) => (await lireCompte(pool, id)).solde;

describe('Argent d’une tontine', () => {
  test('garanties, cotisations, tour versé avec commission, pénalité et restitution : tout s’équilibre', async () => {
    const [a, b, c] = [await membre(), await membre(), await membre()];
    const tid = `ton-${randomUUID().slice(0, 16)}`;
    const m = (x: Partial<MouvementTontine> & Pick<MouvementTontine, 'type' | 'membreUid' | 'montant'>) =>
      mouvementTontine(pool, { reference: ref('t'), emfId: EMF, tontineId: tid, tour: null, ...x });
    const produits = (await enTransaction(pool, (x) => compteTechnique(x, EMF, 'PRODUITS_EMF'))).id;
    const produitsAvant = await solde(produits);

    for (const x of [a, b, c]) await m({ type: 'GARANTIE_DEPOT', membreUid: x.titulaire_id, montant: 10_000 });
    for (const x of [a, b, c]) await m({ type: 'COTISATION', tour: 1, membreUid: x.titulaire_id, montant: 10_000 });
    assert.deepEqual(await soldesTontine(pool, EMF, tid), { groupe: 30_000, garanties: 30_000 });
    assert.equal(await solde(a.id), 30_000);

    const reference = `${tid}-tour-1`;
    await m({ reference, type: 'VERSEMENT_TOUR', tour: 1, membreUid: a.titulaire_id, montant: 30_000, frais: 300 });
    const rejeu = await m({ reference, type: 'VERSEMENT_TOUR', tour: 1, membreUid: a.titulaire_id, montant: 30_000, frais: 300 });
    assert.equal(rejeu.deja, true);
    await assert.rejects(m({ type: 'VERSEMENT_TOUR', tour: 1, membreUid: a.titulaire_id, montant: 30_000, frais: 300 }), /déjà été versé/);
    assert.equal(await solde(a.id), 30_000 + 29_700);
    assert.equal(await solde(produits), produitsAvant + 300);

    await m({ type: 'COTISATION', tour: 2, membreUid: a.titulaire_id, montant: 10_000 });
    await assert.rejects(m({ type: 'COTISATION', tour: 2, membreUid: a.titulaire_id, montant: 10_000 }), /déjà réglée/);
    await m({ type: 'GARANTIE_MOBILISEE', tour: 2, membreUid: b.titulaire_id, montant: 10_000 });
    await assert.rejects(m({ type: 'COTISATION', tour: 2, membreUid: b.titulaire_id, montant: 10_000 }), /déjà réglée/, 'cotisation couverte par la garantie');
    await m({ type: 'PENALITE', membreUid: c.titulaire_id, montant: 500 });
    await m({ type: 'RESTITUTION_GARANTIE', membreUid: c.titulaire_id, montant: 9_500 });
    assert.deepEqual(await soldesTontine(pool, EMF, tid), { groupe: 20_000, garanties: 10_000 });
    assert.equal(await solde(produits), produitsAvant + 800);

    const p = await paiementsTontine(pool, tid);
    assert.equal(p.length, 11);
    assert.deepEqual(p.find((x) => x.type === 'VERSEMENT_TOUR'), { ...p.find((x) => x.type === 'VERSEMENT_TOUR')!, tour: 1, membre_uid: a.titulaire_id, montant: 29_700 });
    assert.match(p[0].date, /^\d{4}-\d{2}-\d{2}$/);
  });

  test('cotisation sans argent sur l’épargne, ou membre d’un autre EMF : refusé, rien n’est écrit', async () => {
    const pauvre = await membre(5_000);
    const tid = `ton-${randomUUID().slice(0, 16)}`;
    await assert.rejects(
      mouvementTontine(pool, { reference: ref('t'), emfId: EMF, tontineId: tid, type: 'COTISATION', tour: 1, membreUid: pauvre.titulaire_id, montant: 10_000 }),
      (e: ErreurRegistre) => e.code === 'SOLDE_INSUFFISANT',
    );
    await assert.rejects(
      mouvementTontine(pool, { reference: ref('t'), emfId: 'emf-autre', tontineId: tid, type: 'COTISATION', tour: 1, membreUid: pauvre.titulaire_id, montant: 1_000 }),
      (e: ErreurRegistre) => e.code === 'COMPTE_INTROUVABLE',
    );
    assert.deepEqual(await paiementsTontine(pool, tid), []);
    await assert.rejects(pool.query(`DELETE FROM tontine_paiements`), /ni ne se supprime/);
  });

  test('intégrité : chaque solde est égal à la somme de ses écritures', async () => {
    assert.deepEqual(await controlerIntegrite(pool), []);
  });
});
