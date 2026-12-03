import { test } from 'node:test';
import assert from 'node:assert/strict';
import { etatTache } from './tachesRegles.ts';

const maintenant = new Date('2026-12-03T08:00:00Z');
const ilYA = (heures: number) => new Date(maintenant.getTime() - heures * 3_600_000);

test('état d’un traitement planifié : jamais exécuté, en retard, interrompu, sinon son statut', () => {
  assert.equal(etatTache(null, 26, maintenant), 'JAMAIS');
  assert.equal(etatTache({ debut: ilYA(27), statut: 'REUSSIE' }, 26, maintenant), 'EN_RETARD');
  assert.equal(etatTache({ debut: ilYA(2), statut: 'EN_COURS' }, 26, maintenant), 'INTERROMPUE');
  assert.equal(etatTache({ debut: ilYA(0.1), statut: 'EN_COURS' }, 26, maintenant), 'EN_COURS');
  assert.equal(etatTache({ debut: ilYA(7), statut: 'PARTIELLE' }, 26, maintenant), 'PARTIELLE');
});
