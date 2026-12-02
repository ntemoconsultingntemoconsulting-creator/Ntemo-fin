import { test } from 'node:test';
import assert from 'node:assert/strict';
import { libelleMois, synthetiser, type LigneMoisEmf } from './indicateursFinanciers.ts';

const l = (mois: string, emf_id: string, x: Partial<LigneMoisEmf>): LigneMoisEmf => ({
  mois, emf_id, operations: 0, entrees: 0, sorties: 0, cotisations: 0, frais: 0, clients_actifs: 0, revenus_ht: 0, ...x,
});

test('totaux par mois, variation des actifs, encours et lignes par EMF', () => {
  const s = synthetiser({
    mois: ['2026-10', '2026-11'],
    parMoisEmf: [
      l('2026-10', 'a', { entrees: 100, clients_actifs: 4, revenus_ht: 30 }),
      l('2026-11', 'a', { entrees: 50, clients_actifs: 3, frais: 2 }),
      l('2026-11', 'b', { entrees: 20, clients_actifs: 2, revenus_ht: 5 }),
    ],
    actifsParMois: [
      { mois: '2026-10', clients_actifs: 4 },
      { mois: '2026-11', clients_actifs: 5 },
    ],
    encours: [
      { emf_id: 'b', encours: 900, comptes_epargne: 6 },
      { emf_id: 'a', encours: 1000, comptes_epargne: 4 },
    ],
  });
  assert.equal(s.courant.mois, '2026-11');
  assert.equal(s.courant.entrees, 70);
  assert.equal(s.courant.clients_actifs, 5);
  assert.equal(s.variationActifs, 25);
  assert.equal(s.encoursTotal, 1900);
  assert.equal(s.revenusPeriode, 35);
  assert.equal(s.tauxActivite, 50);
  assert.deepEqual(s.parEmf.map((e) => [e.emf_id, e.actifs_mois, e.entrees_mois, e.revenus_periode]), [
    ['a', 3, 50, 30],
    ['b', 2, 20, 5],
  ]);
});

test('sans activité ni mois précédent : pas de variation ni de taux', () => {
  const s = synthetiser({ mois: ['2026-11'], parMoisEmf: [], actifsParMois: [{ mois: '2026-11', clients_actifs: 0 }], encours: [] });
  assert.equal(s.variationActifs, null);
  assert.equal(s.tauxActivite, null);
  assert.equal(s.precedent, null);
  assert.deepEqual(s.parEmf, []);
});

test('libellés des mois', () => {
  assert.equal(libelleMois('2026-02'), 'févr. 2026');
  assert.equal(libelleMois('2026-12', true), 'déc.');
});
