import assert from 'node:assert/strict';
import { test } from 'node:test';
import { cellule, versCsv } from './csv.ts';

test('valeurs simples et vides', () => {
  assert.equal(cellule('Brazzaville'), 'Brazzaville');
  assert.equal(cellule(1500), '1500');
  assert.equal(cellule(null), '');
  assert.equal(cellule(undefined), '');
});

test('guillemets, séparateurs et retours à la ligne', () => {
  assert.equal(cellule('a;b'), '"a;b"');
  assert.equal(cellule('dit "non"'), '"dit ""non"""');
  assert.equal(cellule('ligne 1\nligne 2'), '"ligne 1\nligne 2"');
});

test('les formules sont neutralisées, pas les nombres négatifs', () => {
  assert.equal(cellule('=HYPERLINK("http://x")'), `"'=HYPERLINK(""http://x"")"`);
  assert.equal(cellule('+242 06 111'), "'+242 06 111");
  assert.equal(cellule('@SUM(A1)'), "'@SUM(A1)");
  assert.equal(cellule('-1+1'), "'-1+1");
  assert.equal(cellule(-1500), '-1500');
});

test('fichier complet : BOM, séparateur « ; », fins de ligne CRLF', () => {
  const csv = versCsv(['Date', 'Montant'], [['29/11/2026', 900000], ['30/11/2026', null]]);
  assert.equal(csv, '﻿Date;Montant\r\n29/11/2026;900000\r\n30/11/2026;\r\n');
});
