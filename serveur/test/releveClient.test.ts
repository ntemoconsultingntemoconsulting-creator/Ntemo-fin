import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  bornesMois, construireReleve, libelleEcriture, lirePeriode, moisBrazzaville, numeroReleve, periodesDisponibles, releveInclus,
  type EcritureReleve, coffresDuReleve, idCopieReleve, moisPrecedent, moisTermine, ouvertAvantFin } from '../src/releveClient.ts';

test('relevé : droit de l’offre, période et bornes d’un mois à Brazzaville (UTC+1)', () => {
  assert.equal(releveInclus({ RELEVES_TELECHARGEABLES: true }), true);
  assert.equal(releveInclus({ RELEVES_TELECHARGEABLES: 'oui' }), false);
  assert.equal(releveInclus(undefined), false);
  assert.equal(lirePeriode('2027-01'), '2027-01');
  assert.equal(lirePeriode('2027-13'), null);
  assert.equal(lirePeriode('2027-1'), null);
  const { debut, fin } = bornesMois('2026-12');
  assert.equal(debut.toISOString(), '2026-11-30T23:00:00.000Z');
  assert.equal(fin.toISOString(), '2026-12-31T23:00:00.000Z');
  // Le 31/12 à 23 h 30 UTC, il est déjà 00 h 30 le 1er janvier à Brazzaville.
  assert.equal(moisBrazzaville(new Date('2026-12-31T23:30:00Z')), '2027-01');
});

test('relevé : mois proposés, du mois en cours au mois d’ouverture, 12 au plus', () => {
  assert.deepEqual(periodesDisponibles(new Date('2026-11-15T10:00:00Z'), new Date('2027-01-02T10:00:00Z')), ['2027-01', '2026-12', '2026-11']);
  const longs = periodesDisponibles(new Date('2024-01-01T10:00:00Z'), new Date('2027-01-02T10:00:00Z'));
  assert.equal(longs.length, 12);
  assert.equal(longs.at(-1), '2026-02');
});

test('relevé : lignes, totaux et soldes enchaînés ; un écart refuse le relevé', () => {
  const e = (type: string, sens: 'DEBIT' | 'CREDIT', montant: number, solde_apres: number, coffre: string | null = null): EcritureReleve =>
    ({ date: new Date('2026-12-05T09:00:00Z'), type, sens, montant, solde_apres, operation_id: `op-${solde_apres}`, coffre });
  const r = construireReleve(1_000, [
    e('DEPOT_MM', 'CREDIT', 12_500, 13_500),
    e('ALIMENTATION_COFFRE', 'DEBIT', 3_000, 10_500, 'Terrain'),
    e('RESERVATION_RETRAIT', 'DEBIT', 5_100, 5_400),
    e('LIBERATION_RESERVATION', 'CREDIT', 5_100, 10_500),
  ]);
  assert.equal(r.solde_ouverture, 1_000);
  assert.equal(r.solde_cloture, 10_500);
  assert.equal(r.total_credits, 17_600);
  assert.equal(r.total_debits, 8_100);
  assert.deepEqual(r.lignes.map((l) => l.libelle), [
    'Dépôt mobile money', 'Vers le coffre « Terrain »', 'Retrait mobile money', 'Retrait non abouti : montant restitué',
  ]);
  assert.equal(construireReleve(500, []).solde_cloture, 500);
  assert.throws(() => construireReleve(0, [e('DEPOT_MM', 'CREDIT', 100, 999)]), /incohérent/);
  assert.equal(libelleEcriture('TRANSFERT_INTERNE', 'CREDIT', null), 'Virement reçu');
  assert.equal(numeroReleve('EMFD-001', '2026-12'), 'RLV-EMFD-001-202612');
});

test('relevé : résumé des coffres du mois, intérêts compris, et contrôle des soldes', () => {
  const fin = new Date('2027-01-31T23:00:00Z');
  const base = { statut: 'ACTIF' as const, cree_le: new Date('2026-06-01T10:00:00Z'), solde_ouverture: 0, versements: 0, retraits: 0, interets: 0, solde_cloture: 0 };
  const coffres = coffresDuReleve(
    [
      { ...base, nom: 'Maison', solde_ouverture: 100_000, versements: 20_000, interets: 291, retraits: 5_000, solde_cloture: 115_291 },
      // Vide et clôturé : rien à montrer.
      { ...base, nom: 'Ancien', statut: 'CLOTURE' },
      // Vide mais ouvert : montré, à zéro.
      { ...base, nom: 'Rentrée' },
      // Créé après la fin du mois : pas encore là.
      { ...base, nom: 'Futur', cree_le: new Date('2027-02-03T10:00:00Z') },
    ],
    fin,
  );
  assert.deepEqual(coffres.map((k) => k.nom), ['Maison', 'Rentrée']);
  assert.equal(coffres[0].interets, 291);
  assert.throws(() => coffresDuReleve([{ ...base, nom: 'Faux', solde_ouverture: 10, solde_cloture: 20 }], fin), /incohérent/);
});

test('relevé : copie gardée une fois le mois terminé, envoi du mois précédent', () => {
  assert.equal(idCopieReleve('c1', '2027-01'), 'c1_202701');
  // Le 1er février à 00 h 30 à Brazzaville (31 janvier 23 h 30 UTC) : janvier vient de se terminer.
  assert.equal(moisPrecedent(new Date('2027-01-31T23:30:00Z')), '2027-01');
  assert.equal(moisPrecedent(new Date('2027-01-15T12:00:00Z')), '2026-12');
  assert.equal(moisTermine('2027-01', new Date('2027-01-31T22:59:00Z')), false);
  assert.equal(moisTermine('2027-01', new Date('2027-01-31T23:00:00Z')), true);
  assert.equal(ouvertAvantFin(new Date('2027-01-31T22:00:00Z'), '2027-01'), true);
  assert.equal(ouvertAvantFin(new Date('2027-02-01T08:00:00Z'), '2027-01'), false);
});
