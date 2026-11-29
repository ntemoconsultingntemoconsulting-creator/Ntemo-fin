import { test } from 'node:test';
import assert from 'node:assert/strict';
import { minutesRestantes, peutRefuser, raisonDeNePasSigner, signaturesRestantes, statutAffiche, statutApresSignature, type DemandeValidation } from './validationsRegles.ts';

const maintenant = new Date('2026-11-29T12:00:00Z');
const d = (extra: Partial<DemandeValidation> = {}): DemandeValidation => ({
  type: 'RETRAIT_SEUIL',
  statut: 'EN_ATTENTE',
  demandeur: { type: 'CLIENT', uid: 'client', nom: 'Client' },
  signatures_requises: 2,
  approbateurs: [],
  expire_le: new Date('2026-11-30T12:00:00Z'),
  ...extra,
});

test('deux signatures : la première laisse en attente, la seconde approuve', () => {
  assert.equal(statutApresSignature(d()), 'EN_ATTENTE');
  assert.equal(statutApresSignature(d({ approbateurs: ['a'] })), 'APPROUVEE');
  assert.equal(signaturesRestantes(d({ approbateurs: ['a'] })), 1);
});

test('raisons de ne pas signer : propre demande, déjà signé, rôle, expirée, déjà traitée', () => {
  assert.equal(raisonDeNePasSigner(d(), 'a', true, maintenant), null);
  assert.equal(raisonDeNePasSigner(d({ demandeur: { type: 'PERSONNEL', uid: 'a', nom: 'A' } }), 'a', true, maintenant), 'PROPRE_DEMANDE');
  assert.equal(raisonDeNePasSigner(d({ approbateurs: ['a'] }), 'a', true, maintenant), 'DEJA_SIGNE');
  assert.equal(raisonDeNePasSigner(d(), 'a', false, maintenant), 'ROLE');
  assert.equal(raisonDeNePasSigner(d({ expire_le: new Date('2026-11-29T11:59:00Z') }), 'a', true, maintenant), 'EXPIREE');
  assert.equal(raisonDeNePasSigner(d({ statut: 'REJETEE' }), 'a', true, maintenant), 'DEJA_TRAITEE');
});

test('expiration : statut affiché et temps restant', () => {
  const expiree = d({ expire_le: new Date('2026-11-29T11:00:00Z') });
  assert.equal(statutAffiche(expiree, maintenant), 'EXPIREE');
  assert.equal(statutAffiche(d(), maintenant), 'EN_ATTENTE');
  assert.equal(minutesRestantes(d(), maintenant), 24 * 60);
  assert.equal(peutRefuser(expiree, true, maintenant), false);
  assert.equal(peutRefuser(d(), true, maintenant), true);
});
