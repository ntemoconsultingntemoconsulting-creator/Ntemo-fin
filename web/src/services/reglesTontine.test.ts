import { test } from 'node:test';
import assert from 'node:assert/strict';
import { erreursReglesTontine, penaliteRetard, REGLES_TONTINE_PAR_DEFAUT as R } from './reglesTontine.ts';

test('règles de tontine : valeurs par défaut valides, bornes, champ vide refusé', () => {
  assert.deepEqual(erreursReglesTontine(R), {});
  assert.deepEqual(erreursReglesTontine({ penalite_retard_pct: 0, delai_grace_jours: 0, nb_retards_avant_exclusion: 1 }), {});
  assert.deepEqual(Object.keys(erreursReglesTontine({ penalite_retard_pct: 21, delai_grace_jours: 7, nb_retards_avant_exclusion: 0 })).length, 3);
  assert.deepEqual(Object.keys(erreursReglesTontine({ penalite_retard_pct: NaN, delai_grace_jours: NaN, nb_retards_avant_exclusion: 1.5 })).length, 3);
});

test('pénalité : pourcentage de la cotisation, arrondi au franc', () => {
  assert.equal(penaliteRetard(R, 10_000), 500);
  assert.equal(penaliteRetard({ penalite_retard_pct: 2.5 }, 1_010), 25);
  assert.equal(penaliteRetard({ penalite_retard_pct: 0 }, 10_000), 0);
});
