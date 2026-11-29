import assert from 'node:assert/strict';
import { test } from 'node:test';
import { lireDate, lireMontant, lireReleve } from './releveOperateur.ts';

test('dates et montants', () => {
  assert.equal(lireDate('28/11/2026 09:15:40'), '2026-11-28T09:15:40+01:00');
  assert.equal(lireDate('28/11/2026 09:15'), '2026-11-28T09:15:00+01:00');
  assert.equal(lireDate('2026-11-28T08:15:40Z'), '2026-11-28T08:15:40Z');
  assert.equal(lireDate('2026-11-28 09:15:40'), '2026-11-28T09:15:40+01:00');
  assert.equal(lireDate('hier'), null);
  assert.equal(lireMontant('92 000'), 92000);
  assert.equal(lireMontant('92 000 XAF'), 92000);
  assert.equal(lireMontant('92000,00'), 92000);
  assert.equal(lireMontant('-5000'), null);
  assert.equal(lireMontant('12,5'), null);
});

test('relevé MTN au format du portail (séparateur « ; », BOM, encaissement et décaissement)', () => {
  const r = lireReleve('﻿Date;Référence;Type;Montant (XAF)\r\n28/11/2026 09:15:40;MP261128.0032;Encaissement;92 000\r\n28/11/2026 14:05:00;MP261128.0040;Décaissement;40 000\r\n');
  assert.deepEqual(r.erreurs, []);
  assert.deepEqual(r.lignes, [
    { ref_operateur: 'MP261128.0032', sens: 'ENTREE', montant: 92000, horodatage: '2026-11-28T09:15:40+01:00' },
    { ref_operateur: 'MP261128.0040', sens: 'SORTIE', montant: 40000, horodatage: '2026-11-28T14:05:00+01:00' },
  ]);
});

test('relevé Airtel en anglais, séparateur « , », guillemets', () => {
  const r = lireReleve('Transaction ID,Date,Operation,Amount\n"AM-1","2026-11-28 10:00:00","Cash In","1,000"\nAM-2,2026-11-28 11:00:00,Cash Out,500');
  assert.deepEqual(r.erreurs, ['Ligne 2 : montant invalide.']);
  assert.deepEqual(r.lignes.map((l) => [l.ref_operateur, l.sens, l.montant]), [['AM-2', 'SORTIE', 500]]);
});

test('erreurs explicites : colonnes manquantes, ligne illisible', () => {
  assert.match(lireReleve('Date;Montant\n28/11/2026 10:00;100').erreurs[0], /Référence, Type/);
  const r = lireReleve('Date;Référence;Type;Montant\nhier;;Remboursement;abc');
  assert.deepEqual(r.erreurs, ['Ligne 2 : date illisible, référence manquante, type « Remboursement » inconnu, montant invalide.']);
  assert.deepEqual(lireReleve('').erreurs, ['Fichier vide.']);
});
