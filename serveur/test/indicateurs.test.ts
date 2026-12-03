import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { creerPool, enTransaction, migrer, type Pool } from '../src/base.ts';
import { indicateursFinanciers } from '../src/lectures.ts';
import {
  alimenterCoffre,
  deposerEspecesGuichet,
  demanderDepotMobileMoney,
  ouvrirCompte,
  traiterConfirmation,
  type Compte,
  type PlafondsDepot,
} from '../src/registre.ts';
import { demarrerPostgres, type PgTemporaire } from './pgTemporaire.ts';

let pg: PgTemporaire;
let pool: Pool;
const ref = (p: string) => `${p}-${randomUUID()}`;
const AGENT = { type: 'PERSONNEL', id: 'g' } as const;
const LARGES: PlafondsDepot = { niveau: 3, solde_max: 1e9, depot_max_operation: 1e8, cumul_max_jour: 1e9, cumul_max_mois: 1e9, nb_operations_max_jour: 100 };

before(async () => {
  pg = await demarrerPostgres();
  pool = creerPool(pg.url);
  await migrer(pool);
});
after(async () => {
  await pool?.end();
  await pg?.arreter();
});

const client = (emfId: string, uid = randomUUID()): Promise<Compte> =>
  enTransaction(pool, (c) => ouvrirCompte(c, { emfId, type: 'EPARGNE_CLIENT', titulaireType: 'UTILISATEUR', titulaireId: uid }));

/** Déplace une opération (et ses écritures) à une date donnée, protections suspendues comme dans seed-registre. */
async function dater(operationId: string, quand: string) {
  await enTransaction(pool, async (c) => {
    await c.query('SET LOCAL session_replication_role = replica');
    await c.query('UPDATE operations SET initiee_le = $2, terminee_le = $2 WHERE id = $1', [operationId, quand]);
  });
}

async function facture(emfId: string, periode: string, ht: number, statut = 'EMISE') {
  await enTransaction(pool, async (c) => {
    await c.query('SET LOCAL session_replication_role = replica');
    const r = await c.query<{ id: string }>(
      `INSERT INTO releves_commissions (emf_id, periode, statut, convention_reference, part_ntemo_pct, total_commissions, part_ntemo, montant_ht, etabli_par, etabli_par_nom)
       VALUES ($1, $2, 'VALIDE', 'CONV', 50, $3, $3, $3, 'u', 'U') RETURNING id`,
      [emfId, periode, ht],
    );
    const rang = Math.floor(Math.random() * 1e6) + 1;
    await c.query(
      `INSERT INTO factures (numero, annee, rang, emf_id, releve_id, periode, date_emission, date_echeance, montant_ht, taux_tva, montant_tva, montant_ttc, emetteur, destinataire, statut, motif_annulation)
       VALUES ($1, 2026, $2, $3, $4, $5, '2026-11-05', '2026-12-05', $6, 0.189, 0, $6, '{}', '{}', $7, $8)`,
      [`T-${rang}`, rang, emfId, r.rows[0].id, periode, ht, statut, statut === 'ANNULEE' ? 'test' : null],
    );
  });
}

describe('Indicateurs financiers du pilote', () => {
  test('volumes, clients actifs, revenus facturés et encours, mois par mois', async () => {
    const a1 = await client('emf-x');
    const a2 = await client('emf-x');
    const b1 = await client('emf-y');
    await client('emf-x'); // inscrit, jamais actif

    // Octobre : a1 dépose 100 000 en espèces (frais 1 000) ; b1 dépose 50 000 par mobile money.
    const d1 = await deposerEspecesGuichet(pool, { reference: ref('g'), emfId: 'emf-x', compteClientId: a1.id, montant: 100_000, frais: 1_000, initiateur: AGENT, plafonds: LARGES });
    await dater(d1.operation.id, '2026-10-10T10:00:00+01');
    const mm = await demanderDepotMobileMoney(pool, { reference: ref('mm'), emfId: 'emf-y', operateur: 'MTN', numero: '+242060000009', compteClientId: b1.id, montant: 50_000, frais: 0, initiateur: { type: 'UTILISATEUR', id: b1.titulaire_id } });
    await traiterConfirmation(pool, { operateur: 'MTN', refExterne: ref('F'), operationId: mm.operation.id, statut: 'SUCCES', montant: 50_000, signatureValide: true, payload: {} });
    await dater(mm.operation.id, '2026-10-20T10:00:00+01');

    // Novembre : a1 et a2 déposent ; a1 alimente un coffre (opération interne, le client reste actif une fois).
    const d2 = await deposerEspecesGuichet(pool, { reference: ref('g'), emfId: 'emf-x', compteClientId: a2.id, montant: 20_000, initiateur: AGENT, plafonds: LARGES });
    await dater(d2.operation.id, '2026-11-03T09:00:00+01');
    const d3 = await deposerEspecesGuichet(pool, { reference: ref('g'), emfId: 'emf-x', compteClientId: a1.id, montant: 5_000, initiateur: AGENT, plafonds: LARGES });
    await dater(d3.operation.id, '2026-11-04T09:00:00+01');
    const coffre = await enTransaction(pool, (c) => ouvrirCompte(c, { emfId: 'emf-x', type: 'COFFRE', titulaireType: 'UTILISATEUR', titulaireId: a1.titulaire_id, compteParentId: a1.id }));
    const al = await alimenterCoffre(pool, { reference: ref('cof'), emfId: 'emf-x', compteClientId: a1.id, coffreId: coffre.id, montant: 10_000, initiateur: AGENT });
    await dater(al.operation.id, '2026-11-04T10:00:00+01');

    // Dépôt en échec : ne compte ni en volume ni en activité.
    await demanderDepotMobileMoney(pool, { reference: ref('mm'), emfId: 'emf-x', operateur: 'MTN', numero: '+242060000010', compteClientId: a2.id, montant: 9_000, frais: 0, initiateur: AGENT });

    // Revenus : facture d'octobre pour emf-x (12 000 HT), une facture annulée ignorée.
    await facture('emf-x', '2026-10', 12_000);
    await facture('emf-y', '2026-10', 7_000, 'ANNULEE');

    const r = await indicateursFinanciers(pool, null, '2026-11', 3);
    assert.deepEqual(r.mois, ['2026-09', '2026-10', '2026-11']);
    assert.deepEqual(r.actifsParMois.map((m) => m.clients_actifs), [0, 2, 2]);

    const oct = (emf: string) => r.parMoisEmf.find((l) => l.mois === '2026-10' && l.emf_id === emf)!;
    assert.equal(oct('emf-x').entrees, 100_000);
    assert.equal(oct('emf-x').frais, 1_000);
    assert.equal(oct('emf-x').clients_actifs, 1);
    assert.equal(oct('emf-x').revenus_ht, 12_000);
    assert.equal(oct('emf-y').entrees, 50_000);
    assert.equal(oct('emf-y').revenus_ht, 0, 'facture annulée exclue');

    const nov = r.parMoisEmf.find((l) => l.mois === '2026-11' && l.emf_id === 'emf-x')!;
    assert.equal(nov.entrees, 25_000);
    assert.equal(nov.operations, 3, 'deux dépôts et une alimentation de coffre, l’échec exclu');
    assert.equal(nov.clients_actifs, 2);

    const x = r.encours.find((e) => e.emf_id === 'emf-x')!;
    assert.equal(x.encours, 99_000 + 20_000 + 5_000, 'épargne + coffre');
    assert.equal(x.comptes_epargne, 3);

    // Bornes au jour près, comprises : le dépôt du 3 novembre compte, ceux du 4 non ; octobre est exclu.
    const borne = await indicateursFinanciers(pool, null, '2026-11', 2, '2026-10-21', '2026-11-03');
    assert.deepEqual(borne.parMoisEmf.filter((l) => l.entrees > 0).map((l) => [l.mois, l.emf_id, l.entrees]), [['2026-11', 'emf-x', 20_000]]);
    assert.deepEqual(borne.actifsParMois.map((m) => m.clients_actifs), [0, 1]);

    // Périmètre d'un seul EMF.
    const seulY = await indicateursFinanciers(pool, 'emf-y', '2026-11', 3);
    assert.ok(seulY.parMoisEmf.every((l) => l.emf_id === 'emf-y'));
    assert.deepEqual(seulY.actifsParMois.map((m) => m.clients_actifs), [0, 1, 0]);
    assert.deepEqual(seulY.encours.map((e) => e.emf_id), ['emf-y']);
  });
});
