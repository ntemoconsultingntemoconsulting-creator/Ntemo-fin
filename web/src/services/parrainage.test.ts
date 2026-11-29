import { test } from 'node:test';
import assert from 'node:assert/strict';
import { inscritsSansParrain, proposerCode, statistiques, type ClientParraine } from './parrainage.ts';

const c = (code: string | null, niveau: number, statut = 'ACTIF', inscrit_le = '2026-11-20'): ClientParraine => ({ code_parrainage: code, niveau_kyc: niveau, statut, inscrit_le });

test('statistiques : inscrits, vérifiés, actifs, taux, prime due sur les seuls vérifiés', () => {
  const clients = [c('GRAC10', 2), c('GRAC10', 1, 'EN_INSCRIPTION'), c('GRAC10', 3), c('PAUL10', 2), c(null, 2)];
  const s = statistiques('GRAC10', 500, clients, '2026-11-29');
  assert.deepEqual(
    { inscrits: s.inscrits, verifies: s.verifies, actifs: s.actifs, taux: s.taux_verification, prime: s.prime_due },
    { inscrits: 3, verifies: 2, actifs: 2, taux: 67, prime: 1000 },
  );
  assert.equal(statistiques('INCONNU', 500, clients, '2026-11-29').taux_verification, null);
  assert.equal(inscritsSansParrain(clients), 1);
});

test('inscrits des 30 derniers jours', () => {
  const s = statistiques('X', 0, [c('X', 1, 'ACTIF', '2026-10-01'), c('X', 1, 'ACTIF', '2026-11-15')], '2026-11-29');
  assert.equal(s.inscrits_30_jours, 1);
});

test('code proposé : sans accent, unique', () => {
  assert.equal(proposerCode('Grâce', []), 'GRAC10');
  assert.equal(proposerCode('Grâce', ['GRAC10', 'GRAC11']), 'GRAC12');
  assert.equal(proposerCode('Al', []), 'ALAM10');
});
