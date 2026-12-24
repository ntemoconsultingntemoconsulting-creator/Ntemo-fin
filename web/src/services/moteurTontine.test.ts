import { test } from 'node:test';
import assert from 'node:assert/strict';
import { calendrier, commissionTour, etatCollecte, etatCycle, garantiesARestituer, tirageAuSort, type Paiement, type ParametresTontine } from './moteurTontine.ts';

test('calendrier : hebdomadaire, quinzaine, mensuel (fin de mois ramenée au dernier jour)', () => {
  assert.deepEqual(calendrier('2026-11-02', 'HEBDOMADAIRE', 3), ['2026-11-02', '2026-11-09', '2026-11-16']);
  assert.deepEqual(calendrier('2026-11-02', 'QUINZAINE', 2), ['2026-11-02', '2026-11-16']);
  assert.deepEqual(calendrier('2027-01-31', 'MENSUELLE', 4), ['2027-01-31', '2027-02-28', '2027-03-31', '2027-04-30']);
  assert.deepEqual(calendrier('2028-01-31', 'MENSUELLE', 2), ['2028-01-31', '2028-02-29']);
});

test('tirage au sort : vérifiable (même graine = même ordre), indépendant de l’ordre d’inscription, permutation complète', () => {
  const membres = ['u3', 'u1', 'u5', 'u2', 'u4'];
  const a = tirageAuSort(membres, 'tontine-famille-2026');
  assert.deepEqual(tirageAuSort([...membres].reverse(), 'tontine-famille-2026'), a);
  assert.deepEqual([...a].sort(), ['u1', 'u2', 'u3', 'u4', 'u5']);
  assert.notDeepEqual(tirageAuSort(membres, 'autre-graine'), a);
});

const M = (uid: string, rang: number) => ({ uid, nom: uid.toUpperCase(), rang, statut: 'ACTIF' as const });
const base: ParametresTontine = {
  montant_cotisation: 10_000,
  frequence: 'HEBDOMADAIRE',
  date_debut: '2026-11-02',
  montant_garantie: 10_000,
  taux_commission: 1,
  penalite_retard: 500,
  delai_grace_jours: 2,
  membres: [M('a', 1), M('b', 2), M('c', 3)],
};
const cot = (tour: number, membre: string, date: string): Paiement => ({ type: 'COTISATION', tour, membre_uid: membre, montant: 10_000, date });

test('statuts des cotisations : à temps, en retard après le délai de grâce, couverte par la garantie, à venir', () => {
  const paiements: Paiement[] = [
    cot(1, 'a', '2026-11-02'),
    cot(1, 'b', '2026-11-05'), // limite = 02/11 + 2 j = 04/11 → payée en retard
    { type: 'GARANTIE_MOBILISEE', tour: 1, membre_uid: 'c', montant: 10_000, date: '2026-11-06' },
    cot(2, 'a', '2026-11-09'),
  ];
  const e = etatCycle(base, paiements, '2026-11-12');
  const st = (tour: number, m: string) => e.cotisations.find((c) => c.tour === tour && c.membre_uid === m)?.statut;
  assert.equal(st(1, 'a'), 'PAYEE');
  assert.equal(st(1, 'b'), 'PAYEE_EN_RETARD');
  assert.equal(st(1, 'c'), 'COUVERTE_GARANTIE');
  assert.equal(st(2, 'a'), 'PAYEE');
  assert.equal(st(2, 'b'), 'EN_RETARD'); // 09/11 + 2 j = 11/11 < 12/11
  assert.equal(st(3, 'a'), 'A_VENIR');
});

test('tours : cagnotte, commission de 1 %, net versé, statuts', () => {
  const paiements: Paiement[] = [
    cot(1, 'a', '2026-11-02'), cot(1, 'b', '2026-11-02'), cot(1, 'c', '2026-11-02'),
    { type: 'VERSEMENT_TOUR', tour: 1, membre_uid: 'a', montant: 29_700, date: '2026-11-03' },
    cot(2, 'a', '2026-11-09'),
  ];
  const e = etatCycle(base, paiements, '2026-11-15');
  assert.equal(e.tours[0].cagnotte, 30_000);
  assert.equal(e.tours[0].commission, 300);
  assert.equal(e.tours[0].net, 29_700);
  assert.equal(e.tours[0].statut, 'VERSE');
  assert.equal(e.tours[1].statut, 'EN_DEFAUT');
  assert.equal(e.tours[2].statut, 'A_VENIR');
  assert.equal(e.tour_courant, 2);
  assert.equal(commissionTour(33_333, 1), 333);
});

test('risque : un membre déjà servi qui ne paie plus est signalé ; fiabilité et pénalités', () => {
  const paiements: Paiement[] = [
    cot(1, 'a', '2026-11-02'), cot(1, 'b', '2026-11-02'), cot(1, 'c', '2026-11-02'),
    { type: 'VERSEMENT_TOUR', tour: 1, membre_uid: 'a', montant: 29_700, date: '2026-11-03' },
    cot(2, 'b', '2026-11-09'), cot(2, 'c', '2026-11-09'),
  ];
  const e = etatCycle(base, paiements, '2026-11-15');
  const a = e.membres.find((m) => m.membre.uid === 'a')!;
  assert.equal(a.a_recu_son_tour, true);
  assert.equal(a.retards, 1);
  assert.equal(a.risque_eleve, true);
  assert.equal(a.fiabilite, 50);
  assert.equal(a.penalites_dues, 500);
  assert.equal(e.membres.find((m) => m.membre.uid === 'b')!.risque_eleve, false);
  assert.equal(e.taux_defaut, 17); // 1 sur 6 échues
});

test('garanties : rien avant la fin du cycle, puis restitution moins garantie utilisée et pénalités (RG-06)', () => {
  const paiements: Paiement[] = [
    ...['a', 'b', 'c'].map((m): Paiement => ({ type: 'GARANTIE_DEPOT', tour: null, membre_uid: m, montant: 10_000, date: '2026-11-01' })),
    cot(1, 'a', '2026-11-02'), cot(1, 'b', '2026-11-02'), cot(1, 'c', '2026-11-02'),
    cot(2, 'a', '2026-11-09'), cot(2, 'b', '2026-11-09'),
    { type: 'GARANTIE_MOBILISEE', tour: 2, membre_uid: 'c', montant: 10_000, date: '2026-11-12' },
    cot(3, 'a', '2026-11-16'), cot(3, 'b', '2026-11-16'), cot(3, 'c', '2026-11-16'),
    { type: 'VERSEMENT_TOUR', tour: 1, membre_uid: 'a', montant: 29_700, date: '2026-11-03' },
    { type: 'VERSEMENT_TOUR', tour: 2, membre_uid: 'b', montant: 29_700, date: '2026-11-12' },
  ];
  const enCours = etatCycle(base, paiements, '2026-11-17');
  assert.equal(enCours.termine, false);
  assert.deepEqual(garantiesARestituer(enCours), []);

  const fin = etatCycle(base, [...paiements, { type: 'VERSEMENT_TOUR', tour: 3, membre_uid: 'c', montant: 29_700, date: '2026-11-17' }], '2026-11-20');
  assert.equal(fin.termine, true);
  assert.deepEqual(garantiesARestituer(fin), [
    { membre_uid: 'a', montant: 10_000 },
    { membre_uid: 'b', montant: 10_000 },
  ]); // c : garantie entièrement utilisée, et une pénalité de 500 due
});

test('membre exclu : ses cotisations futures ne sont plus dues', () => {
  const t = { ...base, membres: [M('a', 1), { ...M('b', 2), statut: 'EXCLU' as const }, M('c', 3)] };
  const e = etatCycle(t, [], '2026-11-03');
  assert.equal(e.cotisations.find((c) => c.tour === 2 && c.membre_uid === 'b')?.statut, 'NON_DUE');
});

test('exclusion (tour retiré) : plus rien dû à partir du tour, son tour disparaît, les cagnottes suivantes rapetissent', () => {
  // 4 membres ; tours 1 et 2 payés par tous ; d (rang 4, pas encore servi) ne paie pas le tour 3.
  const quatre = { ...base, membres: [M('a', 1), M('b', 2), M('c', 3), M('d', 4)] };
  const paiements: Paiement[] = [];
  for (const [tour, jour] of [[1, '2026-11-02'], [2, '2026-11-09']] as const) {
    for (const m of ['a', 'b', 'c', 'd']) paiements.push(cot(tour, m, jour));
  }
  for (const m of ['a', 'b', 'c']) paiements.push(cot(3, m, '2026-11-16'));
  const avant = etatCycle(quatre, paiements, '2026-11-20');
  assert.equal(avant.tours.length, 4);
  assert.equal(avant.tours[2].statut, 'EN_DEFAUT', 'tour 3 bloqué par le retard de d');
  assert.equal(avant.membres.find((m) => m.membre.uid === 'd')?.incidents, 1);

  // Exclusion au tour 3 (le premier pas encore versé) : d est placé après les membres qui restent.
  const exclu = { ...quatre, membres: [M('a', 1), M('b', 2), M('c', 3), { ...M('d', 4), statut: 'EXCLU' as const, exclu_au_tour: 3 }] };
  const apres = etatCycle(exclu, paiements, '2026-11-20');
  assert.equal(apres.tours.length, 3, 'le tour de d est retiré');
  assert.deepEqual(apres.tours.map((x) => [x.beneficiaire_uid, x.cagnotte]), [['a', 40_000], ['b', 40_000], ['c', 30_000]]);
  assert.equal(apres.cotisations.find((c) => c.tour === 3 && c.membre_uid === 'd')?.statut, 'NON_DUE');
  assert.equal(apres.tours[2].statut, 'COMPLET', 'le tour 3 peut être versé à c');
  assert.equal(apres.tours[2].collecte, apres.tours[2].cagnotte, 'la cagnotte est exactement ce qui a été réuni');
  // Une cotisation déjà réglée par l'exclu pour un tour postérieur reste comptée.
  const dejaPaye = etatCycle(exclu, [...paiements, cot(3, 'd', '2026-11-21')], '2026-11-22');
  assert.equal(dejaPaye.tours[2].cagnotte, 40_000);
});

test('collecte : progression, contributeurs distincts, solde après retraits et commissions', () => {
  const e = etatCollecte(
    200_000,
    [
      { montant: 50_000, contributeur: 'x' },
      { montant: 25_000, contributeur: 'y' },
      { montant: 25_000, contributeur: 'x' },
    ],
    [{ montant: 40_000, commission: 400 }],
  );
  assert.equal(e.progression, 50);
  assert.equal(e.nb_contributeurs, 2);
  assert.equal(e.solde, 59_600);
});
