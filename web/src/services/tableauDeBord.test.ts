import { test } from 'node:test';
import assert from 'node:assert/strict';
import { lundi, parNiveau, parSemaine, part } from './tableauDeBord.ts';

test('lundi de la semaine', () => {
  assert.equal(lundi('2026-11-29'), '2026-11-23'); // dimanche
  assert.equal(lundi('2026-11-23'), '2026-11-23'); // lundi
  assert.equal(lundi('2026-11-24'), '2026-11-23');
});

test('inscriptions par semaine : 12 semaines, la plus ancienne d’abord, hors fenêtre ignorées', () => {
  const r = parSemaine(['2026-11-24', '2026-11-29', '2026-11-16', '2025-01-01', null], '2026-11-29');
  assert.equal(r.length, 12);
  assert.equal(r[11].semaine, '2026-11-23');
  assert.equal(r[11].nombre, 2);
  assert.equal(r[10].nombre, 1);
  assert.equal(r.reduce((s, x) => s + x.nombre, 0), 3);
});

test('répartition par niveau et parts', () => {
  assert.deepEqual(parNiveau([1, 1, 2, 3]).map((x) => x.nombre), [0, 2, 1, 1]);
  assert.equal(part(1, 3), 33);
  assert.equal(part(1, 0), null);
});
