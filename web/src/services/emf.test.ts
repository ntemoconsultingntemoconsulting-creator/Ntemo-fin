import { test } from 'node:test';
import assert from 'node:assert/strict';
import { LONGUEURS_MAX_FICHE, validerFiche } from './emfFiche.ts';
import type { FicheEmf } from './emf.ts';

const fiche: FicheEmf = {
  code: 'mucodec',
  raison_sociale: 'Mutuelle Congolaise d’Épargne et de Crédit',
  sigle: 'MUCODEC',
  numero_agrement_cobac: 'EMF-2001-01',
  ville: 'Brazzaville',
  adresse: null,
  telephone: '+242 06 123 45 67',
  email: null,
  statut: 'EN_ONBOARDING',
};

test('accepte une fiche complète', () => {
  assert.deepEqual(validerFiche(fiche), {});
});

test('signale un texte trop long au lieu de laisser les règles le refuser sans explication', () => {
  const long = 'Le numéro d’agrément de l’établissement. Sans agrément, pas de partenariat.';
  const e = validerFiche({ ...fiche, numero_agrement_cobac: long });
  assert.equal(e.numero_agrement_cobac, `60 caractères au maximum (actuellement ${long.length}).`);
});

test('applique les mêmes limites que firestore.rules', () => {
  assert.deepEqual(LONGUEURS_MAX_FICHE, { raison_sociale: 200, sigle: 30, numero_agrement_cobac: 60, ville: 80, adresse: 300, telephone: 30, email: 120 });
  assert.match(validerFiche({ ...fiche, sigle: 'X'.repeat(31) }).sigle ?? '', /^30 caractères/);
  assert.equal(validerFiche({ ...fiche, sigle: 'X'.repeat(30) }).sigle, undefined);
});
