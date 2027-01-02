import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { creerPool, enTransaction, migrer, type Pool } from '../src/base.ts';
import {
  alimenterCoffreClient,
  arreterPartage,
  cloturerCoffre,
  coffreParCode,
  coffresRejoints,
  creerCoffre,
  executerInteretsDus,
  interetsDuCoffre,
  mouvementsCoffresPeriode,
  participantsDuCoffre,
  partagerCoffre,
  rejoindreCoffre,
  retirerDuCoffre,
  retirerParticipant,
  verseParProprietaire,
} from '../src/coffres.ts';
import { ajouterJours, joursEntre, moisSuivant, type NouveauCoffre } from '../src/coffreClient.ts';
import { compteTechnique, controlerIntegrite, demanderDepotMobileMoney, ErreurRegistre, lireCompte, ouvrirCompte, traiterConfirmation, type Compte } from '../src/registre.ts';
import { demarrerPostgres, type PgTemporaire } from './pgTemporaire.ts';

let pg: PgTemporaire;
let pool: Pool;
let AUJOURDHUI: string;
const ref = (prefixe: string) => `${prefixe}-${randomUUID()}`;
const EMF = 'emf-p';

before(async () => {
  pg = await demarrerPostgres();
  pool = creerPool(pg.url);
  await migrer(pool);
  AUJOURDHUI = (await pool.query<{ j: string }>(`SELECT (now() AT TIME ZONE 'Africa/Brazzaville')::date::text AS j`)).rows[0].j;
});
after(async () => {
  await pool?.end();
  await pg?.arreter();
});

async function client(emfId = EMF, montant = 100_000): Promise<Compte> {
  const c = await enTransaction(pool, (x) =>
    ouvrirCompte(x, { emfId, type: 'EPARGNE_CLIENT', titulaireType: 'UTILISATEUR', titulaireId: randomUUID(), refCoreBanking: ref('CB') }),
  );
  const { operation } = await demanderDepotMobileMoney(pool, {
    reference: ref('dep'), emfId, operateur: 'MTN', numero: '+242060000000', compteClientId: c.id, montant, frais: 0,
    initiateur: { type: 'UTILISATEUR', id: c.titulaire_id },
  });
  await traiterConfirmation(pool, { operateur: 'MTN', refExterne: ref('mtn'), operationId: operation.id, statut: 'SUCCES', montant, signatureValide: true, payload: {} });
  return c;
}
const solde = async (id: string) => (await lireCompte(pool, id)).solde;
const nouveau = (e: Compte, x: Partial<NouveauCoffre> & { taux?: number } = {}) =>
  creerCoffre(pool, {
    reference: ref('cof'), nom: 'Mariage', categorie: 'FETE', objectif: 500_000, date_cible: null, bloque: false,
    ...x, emfId: e.emf_id, uid: e.titulaire_id, compteEpargneId: e.id, limite: null,
  });
const alimenter = (e: Compte, coffreId: string, montant: number, reference = ref('ali')) =>
  alimenterCoffreClient(pool, { reference, emfId: e.emf_id, uid: e.titulaire_id, compteEpargneId: e.id, coffreId, montant });
const rejoindre = (e: Compte, code: string, max = 10) =>
  rejoindreCoffre(pool, { emfId: e.emf_id, uid: e.titulaire_id, code, nom: 'Awa M.', max, maxRejoints: 10 });

describe('Coffres partagés', () => {
  test('partage avec un code, versements des participants, retraits réservés au propriétaire', async () => {
    const proprio = await client();
    const awa = await client();
    const { coffre } = await nouveau(proprio);

    const { code } = await partagerCoffre(pool, { emfId: EMF, uid: proprio.titulaire_id, coffreId: coffre.id, code: 'ABCD2345' });
    assert.equal(code, 'ABCD2345');
    const encore = await partagerCoffre(pool, { emfId: EMF, uid: proprio.titulaire_id, coffreId: coffre.id, code: 'ZZZZ9999' });
    assert.deepEqual(encore, { code: 'ABCD2345', deja: true }, 'le code reste le même');
    await assert.rejects(
      partagerCoffre(pool, { emfId: EMF, uid: awa.titulaire_id, coffreId: coffre.id, code: 'QQQQ2222' }),
      (x: ErreurRegistre) => x.code === 'COMPTE_INVALIDE',
      'seul le propriétaire partage',
    );

    assert.equal((await coffreParCode(pool, EMF, code))?.participants, 0);
    assert.equal(await coffreParCode(pool, 'autre-emf', code), null, 'invisible depuis un autre EMF');

    // Avant de rejoindre, impossible de verser.
    await assert.rejects(alimenter(awa, coffre.id, 1000), (x: ErreurRegistre) => x.code === 'COMPTE_INVALIDE');
    assert.equal((await rejoindre(awa, code)).deja, false);
    assert.equal((await rejoindre(awa, code)).deja, true, 'rejoindre deux fois ne change rien');
    await assert.rejects(rejoindre(proprio, code), /votre propre coffre/);

    const r = await alimenter(awa, coffre.id, 15_000);
    assert.equal(r.role, 'PARTICIPANT');
    await alimenter(proprio, coffre.id, 5_000);
    assert.equal(await solde(awa.id), 85_000);
    assert.equal(await solde(coffre.compte_id), 20_000);

    const [p] = await participantsDuCoffre(pool, coffre.id);
    assert.equal(p.utilisateur_id, awa.titulaire_id);
    assert.equal(p.verse, 15_000);
    assert.equal(await verseParProprietaire(pool, (await coffreParCode(pool, EMF, code))!.coffre), 5_000);
    const [rejoint] = await coffresRejoints(pool, EMF, awa.titulaire_id);
    assert.equal(rejoint.id, coffre.id);
    assert.equal(rejoint.verse, 15_000);
    assert.equal(rejoint.participants, 1);

    // Seul le propriétaire retire : l'argent va sur son épargne.
    await assert.rejects(
      retirerDuCoffre(pool, {
        reference: ref('ret'), emfId: EMF, uid: awa.titulaire_id, coffreId: coffre.id, montant: 1000,
        maintenant: new Date(), aujourdhui: AUJOURDHUI, conditions: { delai_jours: 0, frais_pct: 0 },
      }),
      (x: ErreurRegistre) => x.code === 'COMPTE_INVALIDE',
    );
    await retirerDuCoffre(pool, {
      reference: ref('ret'), emfId: EMF, uid: proprio.titulaire_id, coffreId: coffre.id, montant: 20_000,
      maintenant: new Date(), aujourdhui: AUJOURDHUI, conditions: { delai_jours: 0, frais_pct: 0 },
    });
    assert.equal(await solde(proprio.id), 115_000);

    // Quitter : plus de versement possible ; revenir avec le code réactive.
    await retirerParticipant(pool, { emfId: EMF, uid: awa.titulaire_id, coffreId: coffre.id, participantUid: awa.titulaire_id });
    await assert.rejects(alimenter(awa, coffre.id, 1000), (x: ErreurRegistre) => x.code === 'COMPTE_INVALIDE');
    assert.equal((await coffresRejoints(pool, EMF, awa.titulaire_id)).length, 0);
    await rejoindre(awa, code);
    assert.equal((await participantsDuCoffre(pool, coffre.id))[0].verse, 15_000, 'ses versements passés restent attribués');

    // Clôture : les participants sont retirés et le code ne marche plus.
    const fin = await cloturerCoffre(pool, { emfId: EMF, uid: proprio.titulaire_id, coffreId: coffre.id });
    assert.deepEqual(fin.participants, [awa.titulaire_id]);
    assert.equal(await coffreParCode(pool, EMF, code), null);
    assert.deepEqual(await controlerIntegrite(pool, EMF), []);
  });

  test('places limitées, autre EMF refusé, retrait par le propriétaire et arrêt du partage', async () => {
    const proprio = await client();
    const { coffre } = await nouveau(proprio);
    const { code } = await partagerCoffre(pool, { emfId: EMF, uid: proprio.titulaire_id, coffreId: coffre.id, code: 'PLACE234' });
    const a = await client();
    const b = await client();
    await rejoindre(a, code, 1);
    await assert.rejects(rejoindre(b, code, 1), (x: ErreurRegistre) => x.code === 'PLAFOND_DEPASSE');
    const ailleurs = await client('emf-autre');
    await assert.rejects(rejoindre(ailleurs, code), (x: ErreurRegistre) => x.code === 'COMPTE_INVALIDE');

    await assert.rejects(
      retirerParticipant(pool, { emfId: EMF, uid: b.titulaire_id, coffreId: coffre.id, participantUid: a.titulaire_id }),
      (x: ErreurRegistre) => x.code === 'COMPTE_INVALIDE',
      'un participant ne retire pas les autres',
    );
    await retirerParticipant(pool, { emfId: EMF, uid: proprio.titulaire_id, coffreId: coffre.id, participantUid: a.titulaire_id });
    await rejoindre(b, code, 1);

    // Nouveau code : l'ancien ne marche plus, les participants restent.
    await partagerCoffre(pool, { emfId: EMF, uid: proprio.titulaire_id, coffreId: coffre.id, code: 'NEUF2345', renouveler: true });
    await assert.rejects(rejoindre(a, code), (x: ErreurRegistre) => x.code === 'COMPTE_INVALIDE');
    assert.equal((await participantsDuCoffre(pool, coffre.id)).length, 1);

    const arret = await arreterPartage(pool, { emfId: EMF, uid: proprio.titulaire_id, coffreId: coffre.id });
    assert.deepEqual(arret.participants, [b.titulaire_id]);
    assert.equal((await participantsDuCoffre(pool, coffre.id)).length, 0);
    assert.equal(await coffreParCode(pool, EMF, 'NEUF2345'), null);
  });
});

describe('Rémunération des coffres bloqués', () => {
  test('intérêts jour par jour sur le solde, versés chaque mois puis à la date de déblocage', async () => {
    const e = await client(EMF, 500_000);
    const cible = ajouterJours(moisSuivant(AUJOURDHUI), 9); // le 10 du mois prochain
    const { coffre } = await nouveau(e, { bloque: true, date_cible: cible, taux: 3.5 });
    assert.equal(coffre.taux_remuneration, 3.5);
    const libre = await nouveau(e, { taux: 3.5 });
    assert.equal(libre.coffre.taux_remuneration, 0, 'un coffre libre n’est pas rémunéré');
    await alimenter(e, coffre.id, 365_000);

    const charges = (await enTransaction(pool, (c) => compteTechnique(c, EMF, 'CHARGES_EMF'))).id;
    const chargesAvant = await solde(charges);

    // Rien tant que le mois n'est pas fini ; l'estimation compte aujourd'hui au solde actuel.
    assert.deepEqual(await executerInteretsDus(pool, { aujourdhui: AUJOURDHUI, uid: e.titulaire_id }), []);
    const etat = await interetsDuCoffre(pool, coffre, AUJOURDHUI);
    assert.deepEqual(etat, { taux: 3.5, verses: 0, en_cours: 35, prochain_versement: moisSuivant(AUJOURDHUI) }); // 365 000 × 3,5 % / 365

    // Début du mois suivant : le mois de création est versé (365 000 × jours × 3,5 % / 365).
    const jours1 = joursEntre(AUJOURDHUI, moisSuivant(AUJOURDHUI));
    const v1 = await executerInteretsDus(pool, { aujourdhui: moisSuivant(AUJOURDHUI), uid: e.titulaire_id });
    assert.equal(v1.length, 1);
    assert.equal(v1[0].montant, 35 * jours1);
    assert.equal(await solde(coffre.compte_id), 365_000 + 35 * jours1);
    assert.deepEqual(await executerInteretsDus(pool, { aujourdhui: moisSuivant(AUJOURDHUI), uid: e.titulaire_id }), [], 'une seule fois');

    // Date de déblocage : les 9 derniers jours, sur le solde augmenté des premiers intérêts (dès le jour du versement).
    const v2 = await executerInteretsDus(pool, { aujourdhui: ajouterJours(cible, 5), uid: e.titulaire_id });
    assert.equal(v2.length, 1);
    assert.deepEqual(v2[0].periode, { debut: moisSuivant(AUJOURDHUI), fin: cible });
    assert.ok(v2[0].montant >= 35 * 9, 'au moins 9 jours au solde de départ');
    assert.deepEqual(await executerInteretsDus(pool, { aujourdhui: ajouterJours(cible, 60), uid: e.titulaire_id }), [], 'plus rien après le déblocage');

    const fin = await interetsDuCoffre(pool, coffre, ajouterJours(cible, 60));
    assert.equal(fin?.verses, v1[0].montant + v2[0].montant);
    assert.equal(fin?.prochain_versement, null);
    assert.equal(await solde(charges), chargesAvant + v1[0].montant + v2[0].montant, 'l’EMF paie les intérêts');

    // Relevé : le coffre bloqué montre ses versements et ses intérêts ; le coffre libre vide est là, à zéro.
    const maintenant = Date.now();
    const periode = await mouvementsCoffresPeriode(pool, {
      emfId: EMF, uid: e.titulaire_id, debut: new Date(maintenant - 86_400_000), fin: new Date(maintenant + 60_000),
    });
    const bloque = periode.find((k) => k.cree_le.getTime() === coffre.cree_le.getTime() && k.solde_cloture > 0)!;
    assert.deepEqual(
      { ouverture: bloque.solde_ouverture, versements: bloque.versements, retraits: bloque.retraits, interets: bloque.interets, cloture: bloque.solde_cloture },
      { ouverture: 0, versements: 365_000, retraits: 0, interets: v1[0].montant + v2[0].montant, cloture: await solde(coffre.compte_id) },
    );
    assert.equal(periode.length, 2);
    // Avant la création des coffres : rien.
    assert.deepEqual(await mouvementsCoffresPeriode(pool, { emfId: EMF, uid: e.titulaire_id, debut: new Date(maintenant - 2 * 86_400_000), fin: new Date(maintenant - 86_400_000) }), []);
    assert.deepEqual(await controlerIntegrite(pool, EMF), []);
  });
});
