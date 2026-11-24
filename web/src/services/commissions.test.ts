import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chevauchements, montantCommission, partagerCommission, regleApplicable, type RegleCommission } from './commissions.ts';
import { decrireDroit, prixHtDepuisTtc, prixTtc, CATALOGUE_DROITS } from './offres.ts';

const regle = (extra: Partial<RegleCommission>): RegleCommission => ({
  emf_id: null,
  type: 'TOUR_TONTINE',
  taux: 1,
  minimum: null,
  maximum: null,
  date_effet: '2026-01-01',
  date_fin: null,
  actif: true,
  ...extra,
});

test('règle générale appliquée faute de règle propre à l’EMF', () => {
  const r = regleApplicable([regle({})], 'TOUR_TONTINE', 'emf-a', '2026-12-01');
  assert.equal(r?.taux, 1);
});

test('la règle de l’EMF l’emporte sur la règle générale', () => {
  const regles = [regle({}), regle({ emf_id: 'emf-a', taux: 0.8 })];
  assert.equal(regleApplicable(regles, 'TOUR_TONTINE', 'emf-a', '2026-12-01')?.taux, 0.8);
  assert.equal(regleApplicable(regles, 'TOUR_TONTINE', 'emf-b', '2026-12-01')?.taux, 1);
});

test('dates d’effet et de fin respectées, la plus récente l’emporte', () => {
  const regles = [regle({ date_fin: '2026-06-30' }), regle({ taux: 1.5, date_effet: '2026-07-01' })];
  assert.equal(regleApplicable(regles, 'TOUR_TONTINE', 'emf-a', '2026-06-30')?.taux, 1);
  assert.equal(regleApplicable(regles, 'TOUR_TONTINE', 'emf-a', '2026-07-01')?.taux, 1.5);
  assert.equal(regleApplicable(regles, 'TOUR_TONTINE', 'emf-a', '2025-12-31'), null);
  assert.equal(regleApplicable(regles, 'RETRAIT_COLLECTE', 'emf-a', '2026-07-01'), null);
});

test('montant : 1 % arrondi au franc, borné par minimum et maximum, jamais supérieur au montant', () => {
  assert.equal(montantCommission(regle({}), 50_000), 500);
  assert.equal(montantCommission(regle({}), 12_345), 123);
  assert.equal(montantCommission(regle({ minimum: 200 }), 5_000), 200);
  assert.equal(montantCommission(regle({ maximum: 2_000 }), 1_000_000), 2_000);
  assert.equal(montantCommission(regle({ minimum: 200 }), 100), 100);
});

test('partage NTÊMO / EMF : total conservé, le franc restant va à l’EMF', () => {
  assert.deepEqual(partagerCommission(500, 60), { ntemo: 300, emf: 200 });
  assert.deepEqual(partagerCommission(123, 60), { ntemo: 73, emf: 50 });
  const { ntemo, emf } = partagerCommission(999, 33.3);
  assert.equal(ntemo + emf, 999);
});

test('chevauchement de deux règles actives détecté', () => {
  assert.equal(chevauchements([regle({}), regle({ taux: 2, date_effet: '2026-06-01' })]).length, 1);
  assert.equal(chevauchements([regle({ date_fin: '2026-05-31' }), regle({ date_effet: '2026-06-01' })]).length, 0);
});

test('prix TTC avec TVA 18,9 % arrondi au franc', () => {
  assert.equal(prixTtc(1000, 0.189), 1189);
  assert.equal(prixTtc(2000, 0.189), 2378);
  assert.equal(prixHtDepuisTtc(1000, 0.189), 841);
});

test('description des droits', () => {
  const coffres = CATALOGUE_DROITS.find((d) => d.code === 'COFFRES_MAX')!;
  const rappels = CATALOGUE_DROITS.find((d) => d.code === 'RAPPELS_AUTO_MEMBRES')!;
  assert.equal(decrireDroit(coffres, null), 'Illimité');
  assert.equal(decrireDroit(coffres, 3), '3');
  assert.equal(decrireDroit(coffres, 0), 'Non');
  assert.equal(decrireDroit(rappels, true), 'Oui');
  assert.equal(decrireDroit(rappels, undefined), 'Non');
});
