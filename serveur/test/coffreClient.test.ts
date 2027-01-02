import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  coffreLibre,
  dateBrazzaville,
  ErreurCoffre,
  fraisAnticipe,
  limiteCoffres,
  montantInterets,
  moisSuivant,
  parametresDeblocage,
  periodeEnCours,
  periodesTerminees,
  tauxRemuneration,
  validerNouveauCoffre,
} from '../src/coffreClient.ts';

const AUJ = '2027-01-10';
const base = { reference: 'abcdefgh1234', nom: '  Ma   maison ', categorie: 'MAISON', objectif: 500_000, date_cible: null, bloque: false };

test('date à Brazzaville : UTC+1', () => {
  assert.equal(dateBrazzaville(new Date('2027-01-10T22:59:00Z')), '2027-01-10');
  assert.equal(dateBrazzaville(new Date('2027-01-10T23:00:00Z')), '2027-01-11');
});

test('nouveau coffre : nom nettoyé, objectif facultatif, coffre bloqué avec une date future', () => {
  assert.equal(validerNouveauCoffre(base, AUJ).nom, 'Ma maison');
  assert.equal(validerNouveauCoffre({ ...base, objectif: null }, AUJ).objectif, null);
  const b = validerNouveauCoffre({ ...base, bloque: true, date_cible: '2027-06-30' }, AUJ);
  assert.equal(b.bloque, true);
  const refus = (x: Record<string, unknown>) => assert.throws(() => validerNouveauCoffre({ ...base, ...x }, AUJ), ErreurCoffre);
  refus({ reference: 'court' });
  refus({ nom: 'x' });
  refus({ nom: 'x'.repeat(41) });
  refus({ categorie: 'CASINO' });
  refus({ objectif: 999 });
  refus({ objectif: 10.5 });
  refus({ bloque: true });
  refus({ date_cible: AUJ });
  refus({ date_cible: '2027-02-30' });
  refus({ date_cible: '2037-01-11' });
});

test('coffre libre ou bloqué selon la date de déblocage', () => {
  assert.equal(coffreLibre({ est_bloque: false, date_cible: '2027-06-30' }, AUJ), true);
  assert.equal(coffreLibre({ est_bloque: true, date_cible: '2027-06-30' }, AUJ), false);
  assert.equal(coffreLibre({ est_bloque: true, date_cible: '2027-06-30' }, '2027-06-30'), true);
});

test('frais anticipés, paramètres de l’EMF et limite de l’offre', () => {
  assert.equal(fraisAnticipe(20_000, 2.5), 500);
  assert.equal(fraisAnticipe(1_001, 1.5), 15);
  assert.deepEqual(parametresDeblocage(undefined), { delai_jours: 7, frais_pct: 0 });
  assert.deepEqual(parametresDeblocage({ delai_retrait_anticipe_jours: 0, frais_retrait_anticipe_pct: 3 }), { delai_jours: 0, frais_pct: 3 });
  assert.equal(limiteCoffres({ COFFRES_MAX: 10 }), 10);
  assert.equal(limiteCoffres({ COFFRES_MAX: null }), null);
  assert.equal(limiteCoffres(undefined), 3);
});

test('rémunération : taux de l’EMF, périodes coupées au mois et à la date de déblocage, arrondi au franc', () => {
  assert.equal(tauxRemuneration({ taux_remuneration_coffre_bloque: 3.5 }), 3.5);
  assert.equal(tauxRemuneration({}), 0);
  assert.equal(tauxRemuneration(undefined), 0);
  assert.equal(tauxRemuneration({ taux_remuneration_coffre_bloque: 25 }), 0, 'au-delà de 20 %, refusé');
  assert.equal(moisSuivant('2027-01-10'), '2027-02-01');
  assert.equal(moisSuivant('2027-12-31'), '2028-01-01');

  assert.deepEqual(periodesTerminees('2027-01-10', '2027-03-15', '2027-01-31'), []);
  assert.deepEqual(periodesTerminees('2027-01-10', '2027-03-15', '2027-02-01'), [{ debut: '2027-01-10', fin: '2027-02-01' }]);
  assert.deepEqual(periodesTerminees('2027-01-10', '2027-03-15', '2027-06-01'), [
    { debut: '2027-01-10', fin: '2027-02-01' },
    { debut: '2027-02-01', fin: '2027-03-01' },
    { debut: '2027-03-01', fin: '2027-03-15' },
  ]);
  assert.deepEqual(periodeEnCours('2027-02-01', '2027-03-15', '2027-02-20'), { debut: '2027-02-01', fin: '2027-03-01' });
  assert.equal(periodeEnCours('2027-03-15', '2027-03-15', '2027-04-01'), null);

  // 100 000 FCFA pendant 30 jours à 3 % : 246,57… → 246 FCFA.
  assert.equal(montantInterets(3_000_000, 3), 246);
  assert.equal(montantInterets(0, 3), 0);
  assert.equal(montantInterets(3_000_000, 0), 0);
  // Taux à deux décimales calculé sans erreur d'arrondi : 365 000 × 1 jour × 3,35 % / 365 = 33,5 → 33.
  assert.equal(montantInterets(365_000, 3.35), 33);
});
