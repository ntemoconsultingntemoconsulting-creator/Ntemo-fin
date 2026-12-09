import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { creerPool, enTransaction, migrer, type Pool } from '../src/base.ts';
import { retirerCollecteVersEpargne, soldeCollecte } from '../src/collectes.ts';
import {
  collecteOuverte,
  commissionRetrait,
  exigerMontantContribution,
  idCollecte,
  idRetrait,
  retraitEnCours,
  validerNouvelleCollecte,
} from '../src/collecteClient.ts';
import {
  compteTechnique,
  contribuerCollecteDepuisEpargne,
  controlerIntegrite,
  demanderDepotMobileMoney,
  ErreurRegistre,
  lireCompte,
  ouvrirCompte,
  traiterConfirmation,
  type Compte,
} from '../src/registre.ts';
import { demarrerPostgres, type PgTemporaire } from './pgTemporaire.ts';

describe('Règles d’une collecte', () => {
  const base = { reference: 'ref-collecte-1', titre: '  Mariage   de Awa ', categorie: 'MARIAGE', validateur_telephone: '+242 06 123 45 67' };

  test('création : titre nettoyé, objectif et date facultatifs, validateur au format du Congo', () => {
    const v = validerNouvelleCollecte(base, '2026-12-09');
    assert.equal(v.titre, 'Mariage de Awa');
    assert.equal(v.montant_objectif, null);
    assert.equal(v.date_cloture, null);
    assert.equal(v.afficher_montants, true);
    assert.equal(v.validateur_telephone, '+242061234567');
    const w = validerNouvelleCollecte({ ...base, montant_objectif: 500_000, date_cloture: '2027-03-01', afficher_montants: false }, '2026-12-09');
    assert.equal(w.montant_objectif, 500_000);
    assert.equal(w.afficher_montants, false);
  });

  test('création : saisies refusées', () => {
    const j = '2026-12-09';
    assert.throws(() => validerNouvelleCollecte({ ...base, titre: 'ab' }, j), /3 à 60/);
    assert.throws(() => validerNouvelleCollecte({ ...base, categorie: 'FETE' }, j), /Catégorie/);
    assert.throws(() => validerNouvelleCollecte({ ...base, montant_objectif: 500 }, j), /objectif/);
    assert.throws(() => validerNouvelleCollecte({ ...base, date_cloture: j }, j), /clôture/);
    assert.throws(() => validerNouvelleCollecte({ ...base, date_cloture: '2028-01-01' }, j), /clôture/);
    assert.throws(() => validerNouvelleCollecte({ ...base, validateur_telephone: '+33612345678' }, j), /validateur/);
    assert.throws(() => validerNouvelleCollecte({ ...base, reference: 'x' }, j), /Référence/);
  });

  test('identifiants stables (un double appui ne crée rien de plus), montants et commission', () => {
    assert.equal(idCollecte('u1', 'r1'), idCollecte('u1', 'r1'));
    assert.notEqual(idCollecte('u1', 'r1'), idCollecte('u2', 'r1'));
    assert.match(idRetrait('col-1', 'r1'), /^ret-[0-9a-f]{16}$/);
    assert.equal(exigerMontantContribution(100), 100);
    assert.throws(() => exigerMontantContribution(99));
    assert.throws(() => exigerMontantContribution(10.5));
    assert.equal(commissionRetrait(100_000, 1), 1_000);
    assert.equal(commissionRetrait(12_345, 1), 123);
  });

  test('ouverte jusqu’à la date de clôture comprise ; retrait en cours tant qu’il n’est ni payé ni refusé', () => {
    assert.equal(collecteOuverte({ statut: 'OUVERTE', date_cloture: null }, '2026-12-09'), true);
    assert.equal(collecteOuverte({ statut: 'OUVERTE', date_cloture: '2026-12-09' }, '2026-12-09'), true);
    assert.equal(collecteOuverte({ statut: 'OUVERTE', date_cloture: '2026-12-08' }, '2026-12-09'), false);
    assert.equal(collecteOuverte({ statut: 'CLOTUREE', date_cloture: null }, '2026-12-09'), false);
    assert.equal(retraitEnCours({ statut: 'VALIDE_TRESORIER' }), true);
    assert.equal(retraitEnCours({ statut: 'VALIDE' }), true);
    assert.equal(retraitEnCours({ statut: 'EXECUTE' }), false);
    assert.equal(retraitEnCours({ statut: 'REJETE' }), false);
  });
});

describe('Argent d’une collecte', () => {
  let pg: PgTemporaire;
  let pool: Pool;
  const EMF = 'emf-c';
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

  async function client(montant: number): Promise<Compte> {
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

  test('contributions, puis retrait vers l’épargne du trésorier moins la commission ; rejoué sans double paiement', async () => {
    const [tresorier, proche] = [await client(10_000), await client(60_000)];
    const col = `col-${randomUUID().slice(0, 16)}`;
    for (const [c, m] of [[tresorier, 5_000], [proche, 45_000]] as const) {
      await contribuerCollecteDepuisEpargne(pool, { reference: ref('ctb'), emfId: EMF, collecteId: col, compteClientId: c.id, montant: m, initiateur: { type: 'UTILISATEUR', id: c.titulaire_id }, canal: 'APP' });
    }
    assert.equal(await soldeCollecte(pool, EMF, col), 50_000);
    const produits = await enTransaction(pool, (x) => compteTechnique(x, EMF, 'PRODUITS_EMF'));
    const avantProduits = await solde(produits.id);

    // Net 30 000, commission 1 % = 300 : 30 300 prélevés sur la collecte.
    const p = { reference: ref('ret'), emfId: EMF, collecteId: col, beneficiaireUid: tresorier.titulaire_id, montant: 30_300, commission: 300, initiateur: { type: 'UTILISATEUR' as const, id: 'validateur' } };
    const r1 = await retirerCollecteVersEpargne(pool, p);
    assert.equal(r1.deja, false);
    assert.equal(r1.operation.type, 'RETRAIT_COLLECTE');
    assert.equal(Number(r1.operation.frais), 300);
    assert.equal(await soldeCollecte(pool, EMF, col), 19_700);
    assert.equal(await solde(tresorier.id), 5_000 + 30_000);
    assert.equal((await solde(produits.id)) - avantProduits, 300);

    const r2 = await retirerCollecteVersEpargne(pool, p);
    assert.equal(r2.deja, true);
    assert.equal(r2.operation.id, r1.operation.id);
    assert.equal(await soldeCollecte(pool, EMF, col), 19_700);

    await assert.rejects(
      retirerCollecteVersEpargne(pool, { ...p, reference: ref('ret'), montant: 20_000, commission: 200 }),
      (e: unknown) => e instanceof ErreurRegistre && /pas assez/.test(e.message),
    );
    await assert.rejects(retirerCollecteVersEpargne(pool, { ...p, reference: ref('ret'), beneficiaireUid: randomUUID() }), ErreurRegistre);
    assert.equal(await soldeCollecte(pool, EMF, col), 19_700);
    assert.deepEqual(await controlerIntegrite(pool), []);
  });
});
