import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { creerPool, enTransaction, migrer, type Pool } from '../src/base.ts';
import { calculerFrais, type LigneFrais } from '../src/frais.ts';
import {
  compteBanqueEmf,
  compteCollecte,
  contribuerCollecteDepuisEpargne,
  controlerIntegrite,
  deposerEspecesGuichet,
  ErreurRegistre,
  lireCompte,
  ouvrirCompte,
  type Compte,
  type PlafondsDepot,
} from '../src/registre.ts';
import { demarrerPostgres, type PgTemporaire } from './pgTemporaire.ts';

const EMF = 'emf-guichet';
const AGENT = { type: 'PERSONNEL', id: 'gestionnaire-1' } as const;
const PLAFONDS: PlafondsDepot = {
  niveau: 2,
  solde_max: 1_000_000,
  depot_max_operation: 300_000,
  cumul_max_jour: 500_000,
  cumul_max_mois: 2_000_000,
  nb_operations_max_jour: 3,
};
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

async function nouveauClient(): Promise<Compte> {
  return enTransaction(pool, (c) => ouvrirCompte(c, { emfId: EMF, type: 'EPARGNE_CLIENT', titulaireType: 'UTILISATEUR', titulaireId: randomUUID() }));
}
const solde = async (id: string) => Number((await lireCompte(pool, id)).solde);
const deposer = (compte: Compte, montant: number, extra: Partial<Parameters<typeof deposerEspecesGuichet>[1]> = {}) =>
  deposerEspecesGuichet(pool, { reference: ref('g'), emfId: EMF, compteClientId: compte.id, montant, initiateur: AGENT, plafonds: PLAFONDS, ...extra });
const refusPlafond = (e: unknown) => e instanceof ErreurRegistre && e.code === 'PLAFOND_DEPASSE';

describe('Dépôt en espèces au guichet', () => {
  test('crédite aussitôt le client, frais à l’EMF, contrepartie en banque', async () => {
    const client = await nouveauClient();
    const banqueAvant = Number((await enTransaction(pool, (c) => compteBanqueEmf(c, EMF))).solde);
    const { operation, deja } = await deposer(client, 50_000, { frais: 500, note: 'Agence centre' });
    assert.equal(deja, false);
    assert.equal(operation.statut, 'REUSSIE');
    assert.equal(operation.canal, 'WEB');
    assert.equal(operation.contexte_type, 'GUICHET');
    assert.equal(await solde(client.id), 49_500);
    const banque = await enTransaction(pool, (c) => compteBanqueEmf(c, EMF));
    assert.equal(Number(banque.solde), banqueAvant + 50_000, "les espèces encaissées augmentent la trésorerie");
    assert.deepEqual(await controlerIntegrite(pool), []);
  });

  test('rejouer la même référence ne crédite pas deux fois', async () => {
    const client = await nouveauClient();
    const reference = ref('double-clic');
    await deposer(client, 20_000, { reference });
    const r2 = await deposer(client, 20_000, { reference });
    assert.equal(r2.deja, true);
    assert.equal(await solde(client.id), 20_000);
  });

  test('refuse sans plafonds définis, et au-delà du maximum par opération ou du solde maximum', async () => {
    const client = await nouveauClient();
    await assert.rejects(deposer(client, 10_000, { plafonds: null }), refusPlafond);
    await assert.rejects(deposer(client, 300_001), refusPlafond);
    await deposer(client, 300_000);
    await assert.rejects(deposer(client, 10_000, { plafonds: { ...PLAFONDS, solde_max: 305_000 } }), refusPlafond);
    assert.equal(await solde(client.id), 300_000);
  });

  test('cumul du jour et nombre d’opérations par jour', async () => {
    const client = await nouveauClient();
    await deposer(client, 250_000);
    await deposer(client, 200_000);
    await assert.rejects(deposer(client, 60_000), refusPlafond, 'cumul jour 510 000 > 500 000');
    await deposer(client, 50_000);
    await assert.rejects(deposer(client, 1, { plafonds: { ...PLAFONDS, cumul_max_jour: 10_000_000 } }), refusPlafond, '4e opération du jour');
  });

  test('deux dépôts simultanés ne dépassent pas ensemble le plafond', async () => {
    const client = await nouveauClient();
    const r = await Promise.allSettled([deposer(client, 300_000), deposer(client, 300_000)]);
    assert.equal(r.filter((x) => x.status === 'fulfilled').length, 1);
    assert.ok(r.some((x) => x.status === 'rejected' && refusPlafond(x.reason)));
    assert.equal(await solde(client.id), 300_000);
  });

  test('refuse un compte qui n’est pas un compte d’épargne de l’EMF', async () => {
    const autre = await enTransaction(pool, (c) => ouvrirCompte(c, { emfId: 'emf-autre', type: 'EPARGNE_CLIENT', titulaireType: 'UTILISATEUR', titulaireId: randomUUID() }));
    await assert.rejects(deposer(autre, 1_000), (e: unknown) => e instanceof ErreurRegistre && e.code === 'COMPTE_INVALIDE');
  });
});

describe('Contribution à une collecte depuis l’épargne', () => {
  test('débite le client et crédite le compte de la collecte, refuse sans solde', async () => {
    const client = await nouveauClient();
    await deposer(client, 30_000);
    const collecteId = randomUUID();
    await contribuerCollecteDepuisEpargne(pool, { reference: ref('c'), emfId: EMF, collecteId, compteClientId: client.id, montant: 10_000, initiateur: AGENT });
    const collecte = await enTransaction(pool, (c) => compteCollecte(c, EMF, collecteId));
    assert.equal(Number(collecte.solde), 10_000);
    assert.equal(await solde(client.id), 20_000);
    await assert.rejects(
      contribuerCollecteDepuisEpargne(pool, { reference: ref('c'), emfId: EMF, collecteId, compteClientId: client.id, montant: 50_000, initiateur: AGENT }),
      (e: unknown) => e instanceof ErreurRegistre && e.code === 'SOLDE_INSUFFISANT',
    );
  });
});

describe('Calcul des frais côté serveur', () => {
  const ligne = (l: Partial<LigneFrais>): LigneFrais => ({
    type_operation: 'DEPOT_ESPECES', operateur: 'TOUS', mode: 'FIXE', valeur: 100, minimum: null, maximum: null,
    tranche_min: 1, tranche_max: 10_000, payeur: 'CLIENT', actif: true, ...l,
  });
  const grille = [
    ligne({}),
    ligne({ mode: 'POURCENTAGE', valeur: 1.5, minimum: 200, maximum: 5_000, tranche_min: 10_001, tranche_max: null }),
    ligne({ operateur: 'MTN', valeur: 50 }),
    ligne({ type_operation: 'DEPOT_MM', payeur: 'NTEMO' }),
  ];

  test('tranches, minimum et maximum', () => {
    assert.equal(calculerFrais(grille, 'DEPOT_ESPECES', null, 5_000)?.frais, 100);
    assert.equal(calculerFrais(grille, 'DEPOT_ESPECES', null, 12_000)?.frais, 200);
    assert.equal(calculerFrais(grille, 'DEPOT_ESPECES', null, 100_000)?.frais, 1_500);
    assert.equal(calculerFrais(grille, 'DEPOT_ESPECES', null, 1_000_000)?.frais, 5_000);
  });
  test('sans opérateur, une ligne propre à MTN ne s’applique pas', () => {
    assert.equal(calculerFrais(grille, 'DEPOT_ESPECES', null, 5_000)?.frais, 100);
    assert.equal(calculerFrais(grille, 'DEPOT_ESPECES', 'MTN', 5_000)?.frais, 50);
  });
  test('frais pris en charge par NTÊMO : rien retenu au client ; montant non couvert : refus', () => {
    const r = calculerFrais(grille, 'DEPOT_MM', 'AIRTEL', 5_000);
    assert.equal(r?.frais, 100);
    assert.equal(r?.fraisClient, 0);
    assert.equal(calculerFrais(grille, 'DEPOT_MM', 'AIRTEL', 50_000), null);
    assert.equal(calculerFrais(grille.map((l) => ({ ...l, actif: false })), 'DEPOT_ESPECES', null, 5_000), null);
  });
});
