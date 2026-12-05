import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { creerPool, enTransaction, migrer, type Pool } from '../src/base.ts';
import {
  alimenterCoffre,
  compteTechnique,
  comptabiliser,
  controlerIntegrite,
  creerOperation,
  demanderDepotMobileMoney,
  demanderRetraitMobileMoney,
  ErreurRegistre,
  historiqueClient,
  lireCompte,
  ouvrirCompte,
  releve,
  traiterConfirmation,
  type Compte,
} from '../src/registre.ts';
import { demarrerPostgres, type PgTemporaire } from './pgTemporaire.ts';

let pg: PgTemporaire;
let pool: Pool;
const CLIENT = { type: 'UTILISATEUR', id: 'client-test' } as const;
const ref = (prefixe: string) => `${prefixe}-${randomUUID()}`;

before(async () => {
  pg = await demarrerPostgres();
  pool = creerPool(pg.url);
  await migrer(pool);
});
after(async () => {
  await pool?.end();
  await pg?.arreter();
});

/** Nouveau client avec son compte d'épargne, dans un EMF donné. */
async function nouveauClient(emfId = 'emf-a'): Promise<Compte> {
  return enTransaction(pool, (c) =>
    ouvrirCompte(c, { emfId, type: 'EPARGNE_CLIENT', titulaireType: 'UTILISATEUR', titulaireId: randomUUID(), refCoreBanking: ref('CB') }),
  );
}
const solde = async (id: string) => (await lireCompte(pool, id)).solde;
async function technique(emfId: string, type: 'MARCHAND_MTN' | 'PRODUITS_EMF' | 'ATTENTE_RETRAIT') {
  return enTransaction(pool, (c) => compteTechnique(c, emfId, type));
}

/** Dépôt confirmé par l'opérateur : met de l'argent sur le compte d'un client pour les tests. */
async function crediter(compte: Compte, montant: number) {
  const { operation } = await demanderDepotMobileMoney(pool, {
    reference: ref('dep'), emfId: compte.emf_id, operateur: 'MTN', numero: '+242060000000', compteClientId: compte.id, montant, frais: 0, initiateur: CLIENT,
  });
  const r = await traiterConfirmation(pool, { operateur: 'MTN', refExterne: ref('mtn'), operationId: operation.id, statut: 'SUCCES', montant, signatureValide: true, payload: {} });
  assert.equal(r, 'CREDITE');
}

describe('Dépôt mobile money', () => {
  test('aucun crédit avant la confirmation de l’opérateur, puis crédit exact avec frais', async () => {
    const client = await nouveauClient();
    const produitsAvant = await solde((await technique('emf-a', 'PRODUITS_EMF')).id);
    const { operation } = await demanderDepotMobileMoney(pool, {
      reference: ref('dep'), emfId: 'emf-a', operateur: 'MTN', numero: '+242060000001', compteClientId: client.id, montant: 50_000, frais: 250, initiateur: CLIENT,
    });
    assert.equal(operation.statut, 'EN_ATTENTE_OPERATEUR');
    assert.equal(await solde(client.id), 0, 'rien n’est crédité avant confirmation (RG-02)');

    const r = await traiterConfirmation(pool, { operateur: 'MTN', refExterne: ref('mtn'), operationId: operation.id, statut: 'SUCCES', montant: 50_000, signatureValide: true, payload: { ok: true } });
    assert.equal(r, 'CREDITE');
    assert.equal(await solde(client.id), 49_750);
    assert.equal(await solde((await technique('emf-a', 'PRODUITS_EMF')).id), produitsAvant + 250);
    const lignes = await releve(pool, client.id);
    assert.equal(lignes.length, 1);
    assert.equal(lignes[0].solde_apres, 49_750);
  });

  test('la même confirmation reçue deux fois ne crédite qu’une fois', async () => {
    const client = await nouveauClient();
    const { operation } = await demanderDepotMobileMoney(pool, {
      reference: ref('dep'), emfId: 'emf-a', operateur: 'MTN', numero: '+242060000002', compteClientId: client.id, montant: 10_000, frais: 0, initiateur: CLIENT,
    });
    const confirmation = { operateur: 'MTN' as const, refExterne: ref('mtn'), operationId: operation.id, statut: 'SUCCES' as const, montant: 10_000, signatureValide: true, payload: {} };
    assert.equal(await traiterConfirmation(pool, confirmation), 'CREDITE');
    assert.equal(await traiterConfirmation(pool, confirmation), 'DEJA_TRAITE');
    assert.equal(await solde(client.id), 10_000);
  });

  test('dix confirmations identiques reçues EN MÊME TEMPS : un seul crédit', async () => {
    const client = await nouveauClient();
    const { operation } = await demanderDepotMobileMoney(pool, {
      reference: ref('dep'), emfId: 'emf-a', operateur: 'MTN', numero: '+242060000003', compteClientId: client.id, montant: 7_000, frais: 0, initiateur: CLIENT,
    });
    const refExterne = ref('mtn');
    const resultats = await Promise.all(
      Array.from({ length: 10 }, () =>
        traiterConfirmation(pool, { operateur: 'MTN', refExterne, operationId: operation.id, statut: 'SUCCES', montant: 7_000, signatureValide: true, payload: {} }),
      ),
    );
    assert.equal(resultats.filter((r) => r === 'CREDITE').length, 1);
    assert.equal(await solde(client.id), 7_000);
  });

  test('signature invalide : aucun effet, et elle ne bloque pas la vraie confirmation', async () => {
    const client = await nouveauClient();
    const { operation } = await demanderDepotMobileMoney(pool, {
      reference: ref('dep'), emfId: 'emf-a', operateur: 'MTN', numero: '+242060000004', compteClientId: client.id, montant: 5_000, frais: 0, initiateur: CLIENT,
    });
    const refExterne = ref('mtn');
    assert.equal(
      await traiterConfirmation(pool, { operateur: 'MTN', refExterne, operationId: operation.id, statut: 'SUCCES', montant: 5_000, signatureValide: false, payload: { pirate: true } }),
      'SIGNATURE_INVALIDE',
    );
    assert.equal(await solde(client.id), 0);
    assert.equal(
      await traiterConfirmation(pool, { operateur: 'MTN', refExterne, operationId: operation.id, statut: 'SUCCES', montant: 5_000, signatureValide: true, payload: {} }),
      'CREDITE',
    );
    assert.equal(await solde(client.id), 5_000);
  });

  test('montant ou opérateur incohérent, opération inconnue : aucun crédit', async () => {
    const client = await nouveauClient();
    const { operation } = await demanderDepotMobileMoney(pool, {
      reference: ref('dep'), emfId: 'emf-a', operateur: 'MTN', numero: '+242060000005', compteClientId: client.id, montant: 5_000, frais: 0, initiateur: CLIENT,
    });
    const base = { refExterne: ref('x'), operationId: operation.id, statut: 'SUCCES' as const, signatureValide: true, payload: {} };
    assert.equal(await traiterConfirmation(pool, { ...base, operateur: 'MTN', montant: 50_000 }), 'MONTANT_DIFFERENT');
    assert.equal(await traiterConfirmation(pool, { ...base, refExterne: ref('y'), operateur: 'AIRTEL', montant: 5_000 }), 'OPERATEUR_INCOHERENT');
    assert.equal(await traiterConfirmation(pool, { ...base, refExterne: ref('z'), operateur: 'MTN', montant: 5_000, operationId: randomUUID() }), 'OPERATION_INCONNUE');
    assert.equal(await solde(client.id), 0);
  });

  test('idempotence : rejouer la même demande ne crée rien ; la même référence pour autre chose est refusée', async () => {
    const client = await nouveauClient();
    const demande = {
      reference: ref('dep'), emfId: 'emf-a', operateur: 'MTN' as const, numero: '+242060000006', compteClientId: client.id, montant: 3_000, frais: 0, initiateur: CLIENT,
    };
    const a = await demanderDepotMobileMoney(pool, demande);
    const b = await demanderDepotMobileMoney(pool, demande);
    assert.equal(b.deja, true);
    assert.equal(a.operation.id, b.operation.id);
    await assert.rejects(demanderDepotMobileMoney(pool, { ...demande, montant: 9_000 }), (e: ErreurRegistre) => e.code === 'CONFLIT_IDEMPOTENCE');
  });
});

describe('Retrait mobile money', () => {
  test('l’argent est réservé dès la demande, puis payé à la confirmation', async () => {
    const client = await nouveauClient();
    await crediter(client, 100_000);
    const marchandAvant = await solde((await technique('emf-a', 'MARCHAND_MTN')).id);
    const { operation } = await demanderRetraitMobileMoney(pool, {
      reference: ref('ret'), emfId: 'emf-a', operateur: 'MTN', numero: '+242060000010', compteClientId: client.id, montant: 40_000, frais: 400, initiateur: CLIENT,
    });
    assert.equal(operation.statut, 'EN_ATTENTE_OPERATEUR');
    assert.equal(await solde(client.id), 59_600, 'montant + frais réservés immédiatement');

    assert.equal(
      await traiterConfirmation(pool, { operateur: 'MTN', refExterne: ref('mtn'), operationId: operation.id, statut: 'SUCCES', montant: 40_000, signatureValide: true, payload: {} }),
      'PAYE',
    );
    assert.equal(await solde(client.id), 59_600);
    assert.equal(await solde((await technique('emf-a', 'MARCHAND_MTN')).id), marchandAvant - 40_000);
  });

  test('retrait refusé par l’opérateur : l’argent revient au client', async () => {
    const client = await nouveauClient();
    await crediter(client, 20_000);
    const { operation } = await demanderRetraitMobileMoney(pool, {
      reference: ref('ret'), emfId: 'emf-a', operateur: 'MTN', numero: '+242060000011', compteClientId: client.id, montant: 15_000, frais: 150, initiateur: CLIENT,
    });
    assert.equal(await solde(client.id), 4_850);
    assert.equal(
      await traiterConfirmation(pool, { operateur: 'MTN', refExterne: ref('mtn'), operationId: operation.id, statut: 'ECHEC', montant: 15_000, signatureValide: true, payload: {}, motif: 'Numéro inactif' }),
      'ECHEC_ENREGISTRE',
    );
    assert.equal(await solde(client.id), 20_000);
  });

  test('solde insuffisant : refus immédiat, rien n’est écrit', async () => {
    const client = await nouveauClient();
    await crediter(client, 1_000);
    await assert.rejects(
      demanderRetraitMobileMoney(pool, {
        reference: ref('ret'), emfId: 'emf-a', operateur: 'MTN', numero: '+242060000012', compteClientId: client.id, montant: 1_000, frais: 10, initiateur: CLIENT,
      }),
      (e: ErreurRegistre) => e.code === 'SOLDE_INSUFFISANT',
    );
    assert.equal(await solde(client.id), 1_000);
  });

  test('cinq retraits simultanés de 30 000 sur un solde de 100 000 : trois passent, jamais de découvert', async () => {
    const client = await nouveauClient();
    await crediter(client, 100_000);
    const resultats = await Promise.allSettled(
      Array.from({ length: 5 }, (_, i) =>
        demanderRetraitMobileMoney(pool, {
          reference: ref(`ret${i}`), emfId: 'emf-a', operateur: 'MTN', numero: '+242060000013', compteClientId: client.id, montant: 30_000, frais: 0, initiateur: CLIENT,
        }),
      ),
    );
    const acceptes = resultats.filter((r) => r.status === 'fulfilled').length;
    assert.equal(acceptes, 3);
    assert.ok(resultats.filter((r) => r.status === 'rejected').every((r) => (r.reason as ErreurRegistre).code === 'SOLDE_INSUFFISANT'));
    assert.equal(await solde(client.id), 10_000);
  });
});

describe('Demandes du client depuis l’application (plafonds et historique)', () => {
  const PLAFONDS = { niveau: 2, solde_max: 1_000_000, depot_max_operation: 200_000, retrait_max_operation: 50_000, cumul_max_jour: 300_000, cumul_max_mois: 2_000_000, nb_operations_max_jour: 4 };

  test('plafonds contrôlés : retrait par opération, nombre d’opérations du jour ; un rejeu passe sans nouveau contrôle', async () => {
    const client = await nouveauClient();
    const depot = { reference: ref('app-dep'), emfId: 'emf-a', operateur: 'MTN' as const, numero: '+242060000020', compteClientId: client.id, montant: 100_000, frais: 0, initiateur: CLIENT, plafonds: PLAFONDS };
    const d = await demanderDepotMobileMoney(pool, depot);
    await traiterConfirmation(pool, { operateur: 'MTN', refExterne: ref('mtn'), operationId: d.operation.id, statut: 'SUCCES', montant: 100_000, signatureValide: true, payload: {} });
    await assert.rejects(
      demanderDepotMobileMoney(pool, { ...depot, reference: ref('app-dep'), montant: 250_000 }),
      (e: ErreurRegistre) => e.code === 'PLAFOND_DEPASSE' && /maximum par opération/.test(e.message),
    );
    const retrait = { reference: ref('app-ret'), emfId: 'emf-a', operateur: 'MTN' as const, numero: '+242060000020', compteClientId: client.id, montant: 60_000, frais: 600, initiateur: CLIENT, plafonds: PLAFONDS };
    await assert.rejects(demanderRetraitMobileMoney(pool, retrait), (e: ErreurRegistre) => e.code === 'PLAFOND_DEPASSE' && /retrait dépasse/.test(e.message));
    const r1 = await demanderRetraitMobileMoney(pool, { ...retrait, montant: 10_000, frais: 100 });
    // Rejeu de la même demande : même opération, aucun contrôle ni débit supplémentaire.
    const r1bis = await demanderRetraitMobileMoney(pool, { ...retrait, reference: retrait.reference, montant: 10_000, frais: 100 });
    assert.equal(r1bis.operation.id, r1.operation.id);
    assert.equal(r1bis.deja, true);
    await demanderRetraitMobileMoney(pool, { ...retrait, reference: ref('app-ret'), montant: 5_000, frais: 100 });
    // 1 dépôt + 2 retraits (leurs réservations comptent comme les retraits) : la 4e opération passe, pas la 5e.
    await demanderDepotMobileMoney(pool, { ...depot, reference: ref('app-dep'), montant: 1_000 });
    await assert.rejects(
      demanderDepotMobileMoney(pool, { ...depot, reference: ref('app-dep'), montant: 1_000 }),
      (e: ErreurRegistre) => e.code === 'PLAFOND_DEPASSE' && /opérations par jour/.test(e.message),
    );
    assert.equal(await solde(client.id), 100_000 - 10_100 - 5_100);
  });

  test('historique : un retrait n’apparaît qu’une fois, avec son statut ; un retrait refusé reste visible', async () => {
    const client = await nouveauClient();
    await crediter(client, 50_000);
    const ok = await demanderRetraitMobileMoney(pool, { reference: ref('ret'), emfId: 'emf-a', operateur: 'MTN', numero: '+242060000030', compteClientId: client.id, montant: 10_000, frais: 100, initiateur: CLIENT });
    await traiterConfirmation(pool, { operateur: 'MTN', refExterne: ref('mtn'), operationId: ok.operation.id, statut: 'SUCCES', montant: 10_000, signatureValide: true, payload: {} });
    const ko = await demanderRetraitMobileMoney(pool, { reference: ref('ret'), emfId: 'emf-a', operateur: 'MTN', numero: '+242060000030', compteClientId: client.id, montant: 5_000, frais: 100, initiateur: CLIENT });
    await traiterConfirmation(pool, { operateur: 'MTN', refExterne: ref('mtn'), operationId: ko.operation.id, statut: 'ECHEC', montant: 5_000, signatureValide: true, payload: {}, motif: 'Numéro inactif' });
    const enAttente = await demanderDepotMobileMoney(pool, { reference: ref('dep'), emfId: 'emf-a', operateur: 'MTN', numero: '+242060000030', compteClientId: client.id, montant: 2_000, frais: 0, initiateur: CLIENT });

    const h = await historiqueClient(pool, client.id);
    assert.deepEqual(
      h.map((l) => [l.type, l.statut, l.montant, l.effet]),
      [
        ['DEPOT_MM', 'EN_ATTENTE_OPERATEUR', 2_000, 2_000],
        ['RETRAIT_MM', 'ECHOUEE', 5_000, -5_100],
        ['RETRAIT_MM', 'REUSSIE', 10_000, -10_100],
        ['DEPOT_MM', 'REUSSIE', 50_000, 50_000],
      ],
    );
    assert.equal(h[0].id, enAttente.operation.id);
    assert.equal(h[1].motif_echec, 'Numéro inactif');
    assert.equal(await solde(client.id), 50_000 - 10_100, 'le retrait refusé a été restitué');
  });
});

describe('Coffres', () => {
  test('alimentation d’un coffre et refus au-delà du solde disponible', async () => {
    const client = await nouveauClient();
    await crediter(client, 50_000);
    const coffre = await enTransaction(pool, (c) =>
      ouvrirCompte(c, { emfId: 'emf-a', type: 'COFFRE', titulaireType: 'UTILISATEUR', titulaireId: client.titulaire_id, compteParentId: client.id }),
    );
    await alimenterCoffre(pool, { reference: ref('cof'), emfId: 'emf-a', compteClientId: client.id, coffreId: coffre.id, montant: 30_000, initiateur: CLIENT });
    assert.equal(await solde(client.id), 20_000);
    assert.equal(await solde(coffre.id), 30_000);
    await assert.rejects(
      alimenterCoffre(pool, { reference: ref('cof'), emfId: 'emf-a', compteClientId: client.id, coffreId: coffre.id, montant: 20_001, initiateur: CLIENT }),
      (e: ErreurRegistre) => e.code === 'SOLDE_INSUFFISANT',
    );
  });

  test('un coffre ne peut pas dépendre du compte d’un autre EMF', async () => {
    const client = await nouveauClient('emf-a');
    await assert.rejects(
      enTransaction(pool, (c) => ouvrirCompte(c, { emfId: 'emf-b', type: 'COFFRE', titulaireType: 'UTILISATEUR', titulaireId: 'x', compteParentId: client.id })),
      (e: ErreurRegistre) => e.code === 'REGLE_REGISTRE',
    );
  });
});

describe('La base refuse les manipulations directes en SQL', () => {
  /** Exécute du SQL brut dans une transaction, comme le ferait quelqu'un qui contourne le code. */
  const sql = (texte: string, params: unknown[] = []) => enTransaction(pool, (c) => c.query(texte, params));

  test('écritures déséquilibrées : refusées à la validation de la transaction', async () => {
    const a = await nouveauClient();
    const b = await nouveauClient();
    await crediter(a, 10_000);
    await assert.rejects(
      enTransaction(pool, async (c) => {
        const { operation } = await creerOperation(
          c,
          { reference: ref('tr'), emfId: 'emf-a', type: 'TRANSFERT_INTERNE', montant: 1_000, canal: 'SYSTEME', initiateur: CLIENT },
          [
            { compteId: a.id, sens: 'DEBIT', montant: 1_000 },
            { compteId: b.id, sens: 'CREDIT', montant: 1_000 },
          ],
        );
        await comptabiliser(c, operation.id);
        // Tentative d'ajouter un crédit « gratuit » de 5 000 dans la même transaction.
        await c.query(`UPDATE operations SET statut = 'REUSSIE' WHERE id = $1`, [operation.id]);
        await c.query(`INSERT INTO ecritures (operation_id, compte_id, sens, montant, solde_apres) VALUES ($1, $2, 'CREDIT', 5000, 0)`, [operation.id, b.id]);
      }),
      /REGISTRE/,
    );
    assert.equal(await solde(b.id), 0);
  });

  test('écriture sur une opération non confirmée : refusée (aucun crédit sans confirmation)', async () => {
    const a = await nouveauClient();
    const marchand = await technique('emf-a', 'MARCHAND_MTN');
    await assert.rejects(
      enTransaction(pool, async (c) => {
        const op = await c.query(
          `INSERT INTO operations (reference_unique, emf_id, type, montant, canal, initiateur_type, initiateur_id, operateur)
           VALUES ($1, 'emf-a', 'DEPOT_MM', 1000, 'APP', 'UTILISATEUR', 'x', 'MTN') RETURNING id`,
          [ref('pirate')],
        );
        await c.query(`INSERT INTO ecritures (operation_id, compte_id, sens, montant, solde_apres) VALUES ($1, $2, 'DEBIT', 1000, 0)`, [op.rows[0].id, marchand.id]);
        await c.query(`INSERT INTO ecritures (operation_id, compte_id, sens, montant, solde_apres) VALUES ($1, $2, 'CREDIT', 1000, 0)`, [op.rows[0].id, a.id]);
      }),
      /aucun crédit sans confirmation/,
    );
    assert.equal(await solde(a.id), 0);
  });

  test('dépôt mobile money marqué réussi sans référence de l’opérateur : refusé', async () => {
    const a = await nouveauClient();
    const { operation } = await demanderDepotMobileMoney(pool, {
      reference: ref('dep'), emfId: 'emf-a', operateur: 'MTN', numero: '+242060000020', compteClientId: a.id, montant: 2_000, frais: 0, initiateur: CLIENT,
    });
    await assert.rejects(enTransaction(pool, (c) => comptabiliser(c, operation.id)), /confirmation de l'opérateur obligatoire/);
    assert.equal(await solde(a.id), 0);
  });

  test('modifier ou supprimer une écriture, changer un solde à la main, vider une table : refusé', async () => {
    const a = await nouveauClient();
    await crediter(a, 8_000);
    await assert.rejects(sql(`UPDATE ecritures SET montant = 999999 WHERE compte_id = $1`, [a.id]), /ne se modifie ni ne se supprime/);
    await assert.rejects(sql(`DELETE FROM ecritures WHERE compte_id = $1`, [a.id]), /ne se modifie ni ne se supprime/);
    await assert.rejects(sql(`UPDATE comptes SET solde = 1000000 WHERE id = $1`, [a.id]), /que par des écritures/);
    await assert.rejects(sql(`DELETE FROM comptes WHERE id = $1`, [a.id]), /ne se supprime pas/);
    await assert.rejects(sql(`TRUNCATE ecritures`), /ajout seul/);
    assert.equal(await solde(a.id), 8_000);
  });

  test('une opération terminée est figée : pas de retour en arrière ni de changement de montant', async () => {
    const a = await nouveauClient();
    await crediter(a, 1_000);
    const op = (await pool.query(`SELECT o.id FROM operations o JOIN ecritures e ON e.operation_id = o.id WHERE e.compte_id = $1`, [a.id])).rows[0];
    await assert.rejects(sql(`UPDATE operations SET statut = 'ECHOUEE', motif_echec = 'x' WHERE id = $1`, [op.id]), /transition interdite/);
    await assert.rejects(sql(`UPDATE operations SET montant = 1000000 WHERE id = $1`, [op.id]), /ne se modifient pas/);
  });

  test('mouvement vers le compte d’un autre EMF : refusé', async () => {
    const a = await nouveauClient('emf-a');
    const b = await nouveauClient('emf-b');
    await assert.rejects(
      enTransaction(pool, (c) =>
        creerOperation(
          c,
          { reference: ref('tr'), emfId: 'emf-a', type: 'TRANSFERT_INTERNE', montant: 100, canal: 'SYSTEME', initiateur: CLIENT },
          [
            { compteId: a.id, sens: 'DEBIT', montant: 100 },
            { compteId: b.id, sens: 'CREDIT', montant: 100 },
          ],
        ),
      ),
      (e: ErreurRegistre) => e.code === 'REGLE_REGISTRE' && /autre EMF/.test(e.message),
    );
  });

  test('un client n’a qu’un compte d’épargne par EMF', async () => {
    const a = await nouveauClient();
    await assert.rejects(
      enTransaction(pool, (c) => ouvrirCompte(c, { emfId: 'emf-a', type: 'EPARGNE_CLIENT', titulaireType: 'UTILISATEUR', titulaireId: a.titulaire_id })),
      /duplicate key|unique/i,
    );
  });
});

test('intégrité globale : chaque solde est égal à la somme de ses écritures', async () => {
  assert.deepEqual(await controlerIntegrite(pool), []);
});
