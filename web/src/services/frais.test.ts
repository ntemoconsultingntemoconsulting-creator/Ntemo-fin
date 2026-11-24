import { test } from 'node:test';
import assert from 'node:assert/strict';
import { calculerFrais, controlerGrille, type LigneFrais } from './frais.ts';

const ligne = (extra: Partial<LigneFrais>): LigneFrais => ({
  type_operation: 'RETRAIT_MM',
  operateur: 'TOUS',
  mode: 'FIXE',
  valeur: 100,
  minimum: null,
  maximum: null,
  tranche_min: 0,
  tranche_max: null,
  payeur: 'CLIENT',
  actif: true,
  ...extra,
});

const grille: LigneFrais[] = [
  ligne({ tranche_min: 1, tranche_max: 10_000, valeur: 100 }),
  ligne({ tranche_min: 10_001, tranche_max: null, mode: 'POURCENTAGE', valeur: 1.5, minimum: 200, maximum: 5_000 }),
  ligne({ operateur: 'AIRTEL', tranche_min: 1, tranche_max: null, valeur: 250 }),
  ligne({ type_operation: 'DEPOT_MM', tranche_min: 1, valeur: 0, payeur: 'NTEMO' }),
];

test('frais fixes dans la première tranche', () => {
  assert.equal(calculerFrais(grille, 'RETRAIT_MM', 'MTN', 5_000)?.frais, 100);
});

test('bornes de tranche incluses', () => {
  assert.equal(calculerFrais(grille, 'RETRAIT_MM', 'MTN', 10_000)?.frais, 100);
  assert.equal(calculerFrais(grille, 'RETRAIT_MM', 'MTN', 10_001)?.frais, 200); // 150 relevé au minimum de 200
});

test('pourcentage arrondi au franc', () => {
  assert.equal(calculerFrais(grille, 'RETRAIT_MM', 'MTN', 33_333)?.frais, 500); // 499,995 → 500
});

test('pourcentage plafonné au maximum', () => {
  assert.equal(calculerFrais(grille, 'RETRAIT_MM', 'MTN', 1_000_000)?.frais, 5_000);
});

test('une ligne propre à l’opérateur l’emporte sur « TOUS »', () => {
  assert.equal(calculerFrais(grille, 'RETRAIT_MM', 'AIRTEL', 5_000)?.frais, 250);
});

test('le payeur est renvoyé', () => {
  assert.equal(calculerFrais(grille, 'DEPOT_MM', 'MTN', 5_000)?.payeur, 'NTEMO');
});

test('aucune ligne ou montant invalide : null (opération à refuser)', () => {
  assert.equal(calculerFrais(grille, 'TRANSFERT_INTERNE', 'MTN', 5_000), null);
  assert.equal(calculerFrais(grille, 'RETRAIT_MM', 'MTN', 0), null);
  assert.equal(calculerFrais(grille, 'RETRAIT_MM', 'MTN', 10.5), null);
});

test('une ligne inactive est ignorée', () => {
  assert.equal(calculerFrais([ligne({ actif: false })], 'RETRAIT_MM', 'MTN', 5_000), null);
});

test('contrôle de la grille : chevauchement et opérations non couvertes', () => {
  const problemes = controlerGrille([ligne({ tranche_max: 10_000 }), ligne({ tranche_min: 5_000 })]);
  assert.ok(problemes.some((p) => p.includes('se chevauchent')));
  assert.ok(problemes.some((p) => p.includes('Dépôt mobile money MTN')));
});
