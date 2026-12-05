import { test } from 'node:test';
import assert from 'node:assert/strict';
import { exigeDoubleValidation, libelleOperation, modeMobileMoney, operateurDuNumero, statutClient, validerDemandeArgent } from '../src/argentClient.ts';

test('opérateur déduit du numéro vérifié', () => {
  assert.equal(operateurDuNumero('+242061234567'), 'MTN');
  assert.equal(operateurDuNumero('+242051234567'), 'AIRTEL');
  assert.equal(operateurDuNumero('+242041234567'), 'AIRTEL');
  assert.equal(operateurDuNumero('+242222812345'), null, 'fixe');
  assert.equal(operateurDuNumero('+33612345678'), null, 'étranger');
  assert.equal(operateurDuNumero('+24206123456'), null, 'trop court');
});

test('demande d’argent : référence et montant contrôlés', () => {
  assert.deepEqual(validerDemandeArgent({ reference: 'abc12345', montant: 5000 }), { reference: 'abc12345', montant: 5000 });
  assert.throws(() => validerDemandeArgent({ reference: 'court', montant: 5000 }), /référence/);
  assert.throws(() => validerDemandeArgent({ reference: 'abc12345', montant: 50 }), /minimum/);
  assert.throws(() => validerDemandeArgent({ reference: 'abc12345', montant: 1500.5 }), /entier/);
  assert.throws(() => validerDemandeArgent({ reference: 'abc12345', montant: '5000' }), /entier/);
  assert.throws(() => validerDemandeArgent({ reference: 'abc 12345', montant: 5000 }), /référence/);
});

test('double validation au-delà du seuil seulement', () => {
  assert.equal(exigeDoubleValidation(100_000, 100_000), false);
  assert.equal(exigeDoubleValidation(100_001, 100_000), true);
  assert.equal(exigeDoubleValidation(500_000, undefined), false);
  assert.equal(exigeDoubleValidation(500_000, 0), false);
});

test('mobile money : simulateur dans l’émulateur, fermé en ligne', () => {
  assert.equal(modeMobileMoney({ FUNCTIONS_EMULATOR: 'true' }), 'SIMULATEUR');
  assert.equal(modeMobileMoney({}), 'FERME');
});

test('libellés et statuts vus par le client', () => {
  assert.equal(libelleOperation('RESERVATION_RETRAIT', -5000), 'Retrait mobile money');
  assert.equal(libelleOperation('ALIMENTATION_COFFRE', -5000), 'Vers un coffre');
  assert.equal(libelleOperation('INCONNU', 10), 'Crédit');
  assert.equal(statutClient('EN_ATTENTE_OPERATEUR'), 'EN_COURS');
  assert.equal(statutClient('INITIEE'), 'EN_COURS');
  assert.equal(statutClient('ANNULEE'), 'ECHOUEE');
});
