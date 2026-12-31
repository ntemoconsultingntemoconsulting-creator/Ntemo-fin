import assert from 'node:assert/strict';
import { test } from 'node:test';
import { confirmationValide, obstaclesSuppression, type EtatSuppression } from '../src/suppressionCompte.ts';

const libre: EtatSuppression = {
  statut: 'ACTIF',
  compte: { solde: 0, statut: 'OUVERT' },
  coffresActifs: 0,
  operationsEnCours: 0,
  retraitsEnValidation: 0,
  tontines: [],
  collectes: [],
};

test('compte vide et sans engagement : suppression possible', () => {
  assert.deepEqual(obstaclesSuppression(libre), []);
  assert.deepEqual(obstaclesSuppression({ ...libre, statut: 'EN_INSCRIPTION', compte: null }), []);
});

test('chaque obstacle est expliqué, avec ce qu’il faut faire', () => {
  const o = obstaclesSuppression({
    ...libre,
    compte: { solde: 2500, statut: 'OUVERT' },
    coffresActifs: 2,
    operationsEnCours: 1,
    retraitsEnValidation: 1,
    tontines: ['Famille'],
    collectes: ['Mariage de Léa'],
  });
  assert.equal(o.length, 6);
  assert.match(o[0], /retirez-le/);
  assert.match(o[1], /2 coffres ouverts : videz-les et clôturez-les/);
  assert.match(o[4], /tontine « Famille »/);
  assert.match(o[5], /collecte « Mariage de Léa »/);
  assert.match(obstaclesSuppression({ ...libre, coffresActifs: 1 })[0], /un coffre ouvert : videz-le et clôturez-le/);
});

test('un compte bloqué, suspendu ou gelé ne se supprime pas depuis l’application', () => {
  assert.match(obstaclesSuppression({ ...libre, statut: 'BLOQUE' })[0], /contactez votre établissement/);
  assert.match(obstaclesSuppression({ ...libre, statut: 'SUSPENDU' })[0], /contactez votre établissement/);
  assert.match(obstaclesSuppression({ ...libre, compte: { solde: 0, statut: 'GELE' } })[0], /gelé/);
  assert.deepEqual(obstaclesSuppression({ ...libre, statut: 'CLOTURE' }), ['Ce compte est déjà supprimé.']);
});

test('mot de confirmation : SUPPRIMER, sans tenir compte des majuscules ni des espaces', () => {
  assert.equal(confirmationValide(' supprimer '), true);
  assert.equal(confirmationValide('SUPPRIMER'), true);
  assert.equal(confirmationValide('oui'), false);
  assert.equal(confirmationValide(undefined), false);
});
