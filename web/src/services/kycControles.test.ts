import { test } from 'node:test';
import assert from 'node:assert/strict';
import { age, blocagesValidation, dureeAttente, etatPiece, memeNom } from './kycControles.ts';

test('âge en années révolues, anniversaire compris', () => {
  assert.equal(age('2008-11-25', '2026-11-24'), 17);
  assert.equal(age('2008-11-24', '2026-11-24'), 18);
  assert.equal(age('1990-02-28', '2026-11-24'), 36);
  assert.equal(age('n/a', '2026-11-24'), null);
});

test('état de la pièce : expirée, bientôt expirée (< 30 j), valide, inconnue', () => {
  assert.equal(etatPiece('2026-11-23', '2026-11-24'), 'EXPIREE');
  assert.equal(etatPiece('2026-11-24', '2026-11-24'), 'EXPIRE_BIENTOT');
  assert.equal(etatPiece('2026-12-24', '2026-11-24'), 'EXPIRE_BIENTOT');
  assert.equal(etatPiece('2026-12-25', '2026-11-24'), 'VALIDE');
  assert.equal(etatPiece(null, '2026-11-24'), 'INCONNUE');
});

test('durée d’attente lisible', () => {
  const t0 = new Date('2026-11-24T08:00:00Z');
  assert.equal(dureeAttente(t0, new Date('2026-11-24T08:45:00Z')), '45 min');
  assert.equal(dureeAttente(t0, new Date('2026-11-24T11:00:00Z')), '3 h');
  assert.equal(dureeAttente(t0, new Date('2026-11-26T12:00:00Z')), '2 j 4 h');
  assert.equal(dureeAttente(t0, new Date('2026-11-25T08:00:00Z')), '1 j');
});

test('comparaison de noms sans accents ni casse', () => {
  assert.ok(memeNom('Grâce  NKOUKA', 'GRACE nkouka'));
  assert.ok(!memeNom('Jean', 'Jeanne'));
  assert.ok(!memeNom(null, 'Jean'));
});

test('blocages de validation : mineur, pièce expirée, documents manquants', () => {
  const ok = blocagesValidation({ dateNaissance: '1990-01-01', dateExpiration: '2030-01-01', typesDocuments: ['PIECE_RECTO', 'PIECE_VERSO', 'SELFIE'], jour: '2026-11-24' });
  assert.equal(ok.length, 0);
  const ko = blocagesValidation({ dateNaissance: '2010-01-01', dateExpiration: '2020-01-01', typesDocuments: ['PIECE_RECTO'], jour: '2026-11-24' });
  assert.deepEqual(ko.map((b) => b.code).sort(), ['DOCUMENTS_MANQUANTS', 'MINEUR', 'PIECE_EXPIREE']);
});
