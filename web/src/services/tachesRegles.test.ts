import { test } from 'node:test';
import assert from 'node:assert/strict';
import { etatTache, suiviTaches } from './tachesRegles.ts';

const maintenant = new Date('2026-12-03T08:00:00Z');
const ilYA = (heures: number) => new Date(maintenant.getTime() - heures * 3_600_000);

test('état d’un traitement planifié : jamais exécuté, en retard, interrompu, sinon son statut', () => {
  assert.equal(etatTache(null, 26, maintenant), 'JAMAIS');
  assert.equal(etatTache({ debut: ilYA(27), statut: 'REUSSIE' }, 26, maintenant), 'EN_RETARD');
  assert.equal(etatTache({ debut: ilYA(2), statut: 'EN_COURS' }, 26, maintenant), 'INTERROMPUE');
  assert.equal(etatTache({ debut: ilYA(0.1), statut: 'EN_COURS' }, 26, maintenant), 'EN_COURS');
  assert.equal(etatTache({ debut: ilYA(7), statut: 'PARTIELLE' }, 26, maintenant), 'PARTIELLE');
});

test('suivi : seule la dernière exécution compte ; réussi et en cours ne demandent rien', () => {
  const ex = (heures: number, statut: 'REUSSIE' | 'ECHEC' | 'EN_COURS') => ({ tache: 'ANALYSE_LBC_NUIT', debut: { toDate: () => ilYA(heures) }, statut });
  const etat = (l: ReturnType<typeof ex>[]) => suiviTaches(l, maintenant).map((s) => [s.etat, s.anormal])[0];
  assert.deepEqual(etat([]), ['JAMAIS', true]);
  assert.deepEqual(etat([ex(6, 'REUSSIE'), ex(30, 'ECHEC')]), ['REUSSIE', false]);
  assert.deepEqual(etat([ex(6, 'ECHEC'), ex(30, 'REUSSIE')]), ['ECHEC', true]);
  assert.deepEqual(etat([ex(0.1, 'EN_COURS')]), ['EN_COURS', false]);
});
