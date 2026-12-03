import { test } from 'node:test';
import assert from 'node:assert/strict';
import { contient, cumulParSemaine, decalerJour, echelleRonde, lundi, parNiveau, parSemaine, part, resoudrePeriode, serieJournaliere } from './tableauDeBord.ts';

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

test('total cumulé par semaine : inscriptions anciennes et sans date comprises dès le départ', () => {
  const r = cumulParSemaine(['2026-11-24', '2026-11-16', '2025-01-01', null], '2026-11-29');
  assert.equal(r.length, 12);
  assert.equal(r[0].total, 2);
  assert.equal(r[10].total, 3);
  assert.equal(r[11].total, 4);
});

test('répartition par niveau et parts', () => {
  assert.deepEqual(parNiveau([1, 1, 2, 3]).map((x) => x.nombre), [0, 2, 1, 1]);
  assert.equal(part(1, 3), 33);
  assert.equal(part(1, 0), null);
});

test('série journalière : jours creux à zéro, bornes incluses, changement de mois', () => {
  assert.equal(decalerJour('2026-11-29', 3), '2026-12-02');
  const s = serieJournaliere('2026-11-29', '2026-12-02', [{ jour: '2026-11-30', volume: 5000, nombre: 2 }], { volume: 0, nombre: 0 });
  assert.deepEqual(
    s.map((x) => [x.jour, x.volume]),
    [['2026-11-29', 0], ['2026-11-30', 5000], ['2026-12-01', 0], ['2026-12-02', 0]],
  );
  assert.deepEqual(serieJournaliere('2026-11-29', '2026-11-28', [], { volume: 0 }), []);
});

test('échelle ronde de l’axe', () => {
  assert.deepEqual([0, 1, 2, 3, 7, 10].map(echelleRonde), [1, 1, 2, 4, 8, 10]);
  assert.deepEqual([11, 37, 180, 1_652_950, 2_000_000].map(echelleRonde), [20, 50, 200, 2_000_000, 2_000_000]);
});

test('recherche : sans accents ni majuscules, numéros sans espaces', () => {
  assert.ok(contient('grace', 'Grâce MBEMBA'));
  assert.ok(contient('MBÉMBA', null, 'Grâce Mbemba'));
  assert.ok(contient('064445566', '+242 06 444 55 66'));
  assert.ok(!contient('12', '+242 06 1 2'));
  assert.ok(!contient('paul', undefined, 'Grâce'));
});

test('période du tableau de bord : raccourcis, calendrier, bornes', () => {
  const j = '2026-12-03';
  assert.deepEqual(resoudrePeriode({}, j), { du: '2026-07-01', au: j, datee: false, nbMois: 6, nbSemaines: 26, raccourcie: false });
  const sept = resoudrePeriode({ raccourci: '7j' }, j);
  assert.deepEqual([sept.du, sept.au, sept.nbMois, sept.nbSemaines], ['2026-11-27', j, 2, 2]);
  const oct = resoudrePeriode({ du: '2026-10-01', au: '2026-10-31', raccourci: '12m' }, j);
  assert.deepEqual([oct.du, oct.au, oct.nbMois, oct.nbSemaines, oct.datee], ['2026-10-01', '2026-10-31', 1, 5, true]);
  // Dates inversées, future, illisible, trop ancienne.
  assert.deepEqual([resoudrePeriode({ du: '2026-11-10', au: '2026-11-01' }, j).du, resoudrePeriode({ du: '2026-11-10', au: '2026-11-01' }, j).au], ['2026-11-01', '2026-11-10']);
  assert.equal(resoudrePeriode({ du: '2026-11-01', au: '2030-01-01' }, j).au, j);
  assert.equal(resoudrePeriode({ du: '2030-01-01' }, j).au, j);
  assert.equal(resoudrePeriode({ du: 'demain' }, j).datee, false);
  const longue = resoudrePeriode({ du: '2020-01-01' }, j);
  assert.deepEqual([longue.du, longue.nbMois, longue.raccourcie], ['2026-01-01', 12, true]);
});
