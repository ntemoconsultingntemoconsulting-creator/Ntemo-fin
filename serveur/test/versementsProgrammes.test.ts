import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  apresTentative, estDu, jourSemaine, prochaineDate, ProgrammationInvalide, referenceVersement, validerProgrammation, vueVersement,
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
