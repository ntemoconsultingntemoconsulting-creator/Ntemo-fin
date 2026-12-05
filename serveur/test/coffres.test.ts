import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { creerPool, enTransaction, migrer, type Pool } from '../src/base.ts';
import {
  alimenterCoffreClient,
  annulerDeblocage,
  cloturerCoffre,
  coffresDuClient,
  creerCoffre,
  executerDeblocagesEchus,
  retirerDuCoffre,
} from '../src/coffres.ts';
import type { NouveauCoffre } from '../src/coffreClient.ts';
import {
  compteTechnique,
  controlerIntegrite,
  demanderDepotMobileMoney,
  ErreurRegistre,
  historiqueClient,
  lireCompte,
  ouvrirCompte,
  traiterConfirmation,
  type Compte,
} from '../src/registre.ts';
import { demarrerPostgres, type PgTemporaire } from './pgTemporaire.ts';

let pg: PgTemporaire;
let pool: Pool;
const ref = (prefixe: string) => `${prefixe}-${randomUUID()}`;
const JOUR = 86_400_000;
const MAINTENANT = new Date('2027-01-10T09:00:00Z');
const AUJOURDHUI = '2027-01-10';
const SANS_FRAIS = { delai_jours: 7, frais_pct: 0 };

before(async () => {
  pg = await demarrerPostgres();
  pool = creerPool(pg.url);
  await migrer(pool);
});
after(async () => {
  await pool?.end();
  await pg?.arreter();
});

async function client(emfId = 'emf-k', montant = 100_000): Promise<Compte> {
  const c = await enTransaction(pool, (x) =>
    ouvrirCompte(x, { emfId, type: 'EPARGNE_CLIENT', titulaireType: 'UTILISATEUR', titulaireId: randomUUID(), refCoreBanking: ref('CB') }),
  );
  if (montant > 0) {
    const { operation } = await demanderDepotMobileMoney(pool, {
      reference: ref('dep'), emfId, operateur: 'MTN', numero: '+242060000000', compteClientId: c.id, montant, frais: 0,
      initiateur: { type: 'UTILISATEUR', id: c.titulaire_id },
    });
    await traiterConfirmation(pool, { operateur: 'MTN', refExterne: ref('mtn'), operationId: operation.id, statut: 'SUCCES', montant, signatureValide: true, payload: {} });
  }
  return c;
}
const solde = async (id: string) => (await lireCompte(pool, id)).solde;

function nouveau(e: Compte, x: Partial<NouveauCoffre> = {}, limite: number | null = 3) {
  return creerCoffre(pool, {
    reference: ref('cof'), nom: 'Maison', categorie: 'MAISON', objectif: 500_000, date_cible: null, bloque: false,
    ...x, emfId: e.emf_id, uid: e.titulaire_id, compteEpargneId: e.id, limite,
  });
}
const alimenter = (e: Compte, coffreId: string, montant: number, reference = ref('ali')) =>
  alimenterCoffreClient(pool, { reference, emfId: e.emf_id, uid: e.titulaire_id, compteEpargneId: e.id, coffreId, montant });
const retirer = (e: Compte, coffreId: string, montant: number, x: { maintenant?: Date; aujourdhui?: string; conditions?: { delai_jours: number; frais_pct: number }; reference?: string } = {}) =>
  retirerDuCoffre(pool, {
    reference: x.reference ?? ref('ret'), emfId: e.emf_id, uid: e.titulaire_id, coffreId, montant,
    maintenant: x.maintenant ?? MAINTENANT, aujourdhui: x.aujourdhui ?? AUJOURDHUI, conditions: x.conditions ?? SANS_FRAIS,
  });

describe('Création des coffres', () => {
  test('création idempotente, limite de l’offre, et coffre d’un autre client inaccessible', async () => {
    const e = await client();
    const reference = ref('cof');
    const a = await nouveau(e, { reference });
    const rejeu = await nouveau(e, { reference });
    assert.equal(rejeu.deja, true);
    assert.equal(rejeu.coffre.id, a.coffre.id);
    await nouveau(e, { nom: 'Études', categorie: 'ETUDES' });
    await assert.rejects(nouveau(e, {}, 2), (x: ErreurRegistre) => x.code === 'PLAFOND_DEPASSE');
    await nouveau(e, {}, null);
    assert.equal((await coffresDuClient(pool, e.emf_id, e.titulaire_id)).length, 3);

    const intrus = await client();
    await assert.rejects(alimenter(intrus, a.coffre.id, 1000), (x: ErreurRegistre) => x.code === 'COMPTE_INVALIDE');
  });
});

describe('Argent d’un coffre', () => {
  test('coffre libre : versement puis retrait immédiat, sans frais, visibles dans l’historique', async () => {
    const e = await client();
    const { coffre } = await nouveau(e);
    const reference = ref('ali');
    await alimenter(e, coffre.id, 30_000, reference);
    await alimenter(e, coffre.id, 30_000, reference); // double appui
    assert.equal(await solde(e.id), 70_000);
    assert.equal(await solde(coffre.compte_id), 30_000);
    await assert.rejects(alimenter(e, coffre.id, 80_000), (x: ErreurRegistre) => x.code === 'SOLDE_INSUFFISANT');

    const r = await retirer(e, coffre.id, 10_000);
    assert.equal(r.mode, 'IMMEDIAT');
    assert.equal(await solde(e.id), 80_000);
    assert.equal(await solde(coffre.compte_id), 20_000);
    await assert.rejects(retirer(e, coffre.id, 25_000), (x: ErreurRegistre) => x.code === 'SOLDE_INSUFFISANT');

    const h = await historiqueClient(pool, e.id);
    assert.deepEqual(h.slice(0, 3).map((l) => [l.type, l.effet]), [
      ['DEBLOCAGE_COFFRE', 10_000],
      ['ALIMENTATION_COFFRE', -30_000],
      ['DEPOT_MM', 100_000],
    ]);
  });

  test('coffre bloqué : déblocage anticipé après le délai, frais à l’EMF ; un seul à la fois', async () => {
    const e = await client();
    const produits = (await enTransaction(pool, (c) => compteTechnique(c, e.emf_id, 'PRODUITS_EMF'))).id;
    const produitsAvant = await solde(produits);
    const { coffre } = await nouveau(e, { bloque: true, date_cible: '2027-06-30' });
    await alimenter(e, coffre.id, 50_000);

    const r = await retirer(e, coffre.id, 20_000, { conditions: { delai_jours: 7, frais_pct: 2.5 } });
    assert.equal(r.mode, 'ANTICIPE');
    assert.ok(r.mode === 'ANTICIPE' && r.demande.statut === 'EN_DELAI' && r.demande.frais === 500);
    assert.equal(await solde(coffre.compte_id), 50_000, 'l’argent reste dans le coffre pendant le délai');
    await assert.rejects(retirer(e, coffre.id, 1000), /déjà en cours/);
    await assert.rejects(cloturerCoffre(pool, { emfId: e.emf_id, uid: e.titulaire_id, coffreId: coffre.id }));

    assert.equal(await executerDeblocagesEchus(pool, { maintenant: new Date(MAINTENANT.getTime() + 6 * JOUR), uid: e.titulaire_id }), 0);
    assert.equal(await executerDeblocagesEchus(pool, { maintenant: new Date(MAINTENANT.getTime() + 7 * JOUR), uid: e.titulaire_id }), 1);
    assert.equal(await executerDeblocagesEchus(pool, { maintenant: new Date(MAINTENANT.getTime() + 8 * JOUR), uid: e.titulaire_id }), 0, 'une seule exécution');
    assert.equal(await solde(coffre.compte_id), 30_000);
    assert.equal(await solde(e.id), 50_000 + 19_500);
    assert.equal(await solde(produits), produitsAvant + 500);
    const [k] = await coffresDuClient(pool, e.emf_id, e.titulaire_id);
    assert.equal(k.demande, null);
  });

  test('délai de 0 jour : exécution immédiate ; date de déblocage atteinte : retrait libre sans frais', async () => {
    const e = await client();
    const { coffre } = await nouveau(e, { bloque: true, date_cible: '2027-03-01' });
    await alimenter(e, coffre.id, 40_000);
    const r = await retirer(e, coffre.id, 10_000, { conditions: { delai_jours: 0, frais_pct: 10 } });
    assert.ok(r.mode === 'ANTICIPE' && r.demande.statut === 'EXECUTEE' && r.operation?.statut === 'REUSSIE');
    assert.equal(await solde(e.id), 60_000 + 9_000);

    const libre = await retirer(e, coffre.id, 30_000, { aujourdhui: '2027-03-01', conditions: { delai_jours: 7, frais_pct: 10 } });
    assert.equal(libre.mode, 'IMMEDIAT');
    assert.equal(await solde(e.id), 99_000);
  });

  test('annulation d’un déblocage, puis clôture d’un coffre vide uniquement', async () => {
    const e = await client();
    const { coffre } = await nouveau(e, { bloque: true, date_cible: '2027-12-31' });
    await alimenter(e, coffre.id, 5_000);
    const reference = ref('ret');
    await retirer(e, coffre.id, 5_000, { reference });
    const rejeu = await retirer(e, coffre.id, 5_000, { reference });
    assert.equal(rejeu.deja, true);
    const d = await annulerDeblocage(pool, { emfId: e.emf_id, uid: e.titulaire_id, coffreId: coffre.id });
    assert.equal(d.statut, 'ANNULEE');
    assert.equal(await solde(coffre.compte_id), 5_000);
    await assert.rejects(cloturerCoffre(pool, { emfId: e.emf_id, uid: e.titulaire_id, coffreId: coffre.id }), /Videz/);

    const vide = await nouveau(e, { bloque: false });
    await cloturerCoffre(pool, { emfId: e.emf_id, uid: e.titulaire_id, coffreId: vide.coffre.id });
    assert.equal((await lireCompte(pool, vide.coffre.compte_id)).statut, 'CLOTURE');
    await assert.rejects(alimenter(e, vide.coffre.id, 1000), /clôturé/);
    assert.equal((await coffresDuClient(pool, e.emf_id, e.titulaire_id)).length, 1);
  });
});

describe('La base protège les coffres', () => {
  test('un blocage ne se lève pas, une demande terminée ne se rejoue pas, rien ne se supprime', async () => {
    const e = await client();
    const { coffre } = await nouveau(e, { bloque: true, date_cible: '2027-12-31' });
    await assert.rejects(pool.query('UPDATE coffres SET est_bloque = false WHERE id = $1', [coffre.id]), /ne changent/);
    await assert.rejects(pool.query(`UPDATE coffres SET date_cible = '2027-01-11' WHERE id = $1`, [coffre.id]), /ne changent/);
    await assert.rejects(pool.query('DELETE FROM coffres WHERE id = $1', [coffre.id]), /ne se supprime pas/);
    await alimenter(e, coffre.id, 1_000);
    await retirer(e, coffre.id, 1_000);
    const d = await annulerDeblocage(pool, { emfId: e.emf_id, uid: e.titulaire_id, coffreId: coffre.id });
    await assert.rejects(pool.query(`UPDATE demandes_deblocage SET statut = 'EN_DELAI', terminee_le = NULL WHERE id = $1`, [d.id]), /déjà terminée/);
  });

  test('intégrité : chaque solde est égal à la somme de ses écritures', async () => {
    assert.deepEqual(await controlerIntegrite(pool), []);
  });
});
