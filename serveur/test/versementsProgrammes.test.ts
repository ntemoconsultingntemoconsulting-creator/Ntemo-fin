import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  aPrevenirLaVeille, apresTentative, estDu, idVersement, jourSemaine, lendemain, prochaineDate, ProgrammationInvalide, referenceVersement,
  referenceVersementDe, validerProgrammation, vueVersement,
  type VersementProgramme,
} from '../src/versementsProgrammes.ts';

test('versement programmé : validation de ce que le client envoie', () => {
  assert.deepEqual(validerProgrammation({ montant: 5000, frequence: 'MENSUEL', jour: 28 }), { montant: 5000, frequence: 'MENSUEL', jour: 28 });
  assert.deepEqual(validerProgrammation({ montant: 100, frequence: 'HEBDOMADAIRE', jour: 7 }), { montant: 100, frequence: 'HEBDOMADAIRE', jour: 7 });
  for (const d of [
    { montant: 99, frequence: 'MENSUEL', jour: 1 },
    { montant: 1000.5, frequence: 'MENSUEL', jour: 1 },
    { montant: '1000', frequence: 'MENSUEL', jour: 1 },
    { montant: 1000, frequence: 'QUOTIDIEN', jour: 1 },
    { montant: 1000, frequence: 'MENSUEL', jour: 29 },
    { montant: 1000, frequence: 'MENSUEL', jour: 0 },
    { montant: 1000, frequence: 'HEBDOMADAIRE', jour: 8 },
  ]) {
    assert.throws(() => validerProgrammation(d), ProgrammationInvalide);
  }
});

test('versement programmé : calendrier hebdomadaire et mensuel', () => {
  // 2027-01-04 est un lundi.
  assert.equal(jourSemaine('2027-01-04'), 1);
  assert.equal(jourSemaine('2027-01-10'), 7);
  // Strictement après : le lundi suivant si on est lundi.
  assert.equal(prochaineDate({ frequence: 'HEBDOMADAIRE', jour: 1 }, '2027-01-04'), '2027-01-11');
  assert.equal(prochaineDate({ frequence: 'HEBDOMADAIRE', jour: 5 }, '2027-01-04'), '2027-01-08');
  assert.equal(prochaineDate({ frequence: 'HEBDOMADAIRE', jour: 1 }, '2026-12-30'), '2027-01-04');
  assert.equal(prochaineDate({ frequence: 'MENSUEL', jour: 15 }, '2027-01-02'), '2027-01-15');
  assert.equal(prochaineDate({ frequence: 'MENSUEL', jour: 15 }, '2027-01-15'), '2027-02-15');
  assert.equal(prochaineDate({ frequence: 'MENSUEL', jour: 28 }, '2027-02-28'), '2027-03-28');
  assert.equal(prochaineDate({ frequence: 'MENSUEL', jour: 5 }, '2026-12-20'), '2027-01-05');
  assert.equal(referenceVersement('c1', '2027-01-15'), 'vprog-c1-2027-01-15');
});

const base: VersementProgramme = {
  emf_id: 'e', uid: 'u', coffre_id: 'c', montant: 1000, frequence: 'MENSUEL', jour: 10, actif: true,
  prochaine_date: '2027-01-10', derniere_date: null, dernier_resultat: null, echecs_consecutifs: 0,
};

test('versement programmé : un retard ne fait qu’un versement, suspension après 3 échecs', () => {
  assert.equal(estDu(base, '2027-01-09'), false);
  assert.equal(estDu(base, '2027-01-10'), true);
  assert.equal(estDu({ ...base, actif: false }, '2027-01-10'), false);
  // Trois mois de retard : un seul versement, puis l'échéance suivante après aujourd'hui.
  const ok = apresTentative(base, 'EFFECTUE', '2027-04-02');
  assert.equal(ok.prochaine_date, '2027-04-10');
  assert.equal(ok.echecs_consecutifs, 0);
  assert.equal(ok.actif, true);

  let v = { ...base };
  for (const attendu of [1, 2]) {
    v = { ...v, ...apresTentative(v, 'SOLDE_INSUFFISANT', v.prochaine_date) };
    assert.equal(v.echecs_consecutifs, attendu);
    assert.equal(v.actif, true);
  }
  v = { ...v, ...apresTentative(v, 'SOLDE_INSUFFISANT', v.prochaine_date) };
  assert.equal(v.actif, false);
  assert.equal(v.suspendu_motif, 'SOLDE_INSUFFISANT');
  assert.equal(vueVersement(v)?.suspendu, true);
  assert.equal(vueVersement(v)?.prochaine_date, null);
  // Un succès remet le compteur à zéro.
  assert.equal(apresTentative({ ...base, echecs_consecutifs: 2 }, 'EFFECTUE', '2027-01-10').echecs_consecutifs, 0);
  assert.equal(vueVersement(null), null);
});

test('versement programmé d’un participant : sa propre programmation et ses propres références', () => {
  assert.equal(idVersement('k1', 'u1', false), 'k1', 'le propriétaire garde l’identifiant d’origine');
  assert.equal(idVersement('k1', 'u2', true), 'k1_u2');
  assert.equal(referenceVersementDe({ coffre_id: 'k1', uid: 'u1' }, '2027-02-01'), referenceVersement('k1', '2027-02-01'));
  const p = referenceVersementDe({ coffre_id: 'k1', uid: 'u2', participant: true }, '2027-02-01');
  assert.notEqual(p, referenceVersement('k1', '2027-02-01'), 'jamais confondu avec le versement du propriétaire le même jour');
  assert.notEqual(p, referenceVersementDe({ coffre_id: 'k1', uid: 'u3', participant: true }, '2027-02-01'));
  // Identifiants réels : un coffre (uuid) et un uid Firebase tiennent dans la limite de 120 caractères.
  assert.ok(referenceVersementDe({ coffre_id: '3f2b8c1e-5d7a-4e21-9b3c-8a1f0d2e4c6b', uid: 'a'.repeat(28), participant: true }, '2027-02-01').length <= 120);
});

test('versement programmé : rappel la veille seulement si l’épargne ne suffit pas', () => {
  const v = { actif: true, prochaine_date: '2027-03-01', montant: 5000 };
  assert.equal(lendemain('2027-02-28'), '2027-03-01');
  assert.equal(aPrevenirLaVeille(v, '2027-02-28', 4999), true);
  assert.equal(aPrevenirLaVeille(v, '2027-02-28', 5000), false);
  assert.equal(aPrevenirLaVeille(v, '2027-02-27', 0), false, 'pas l’avant-veille');
  assert.equal(aPrevenirLaVeille({ ...v, actif: false }, '2027-02-28', 0), false, 'suspendu : pas de rappel');
});
