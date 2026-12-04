import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { passagesACompleter } from './documentsLegaux.ts';

const projet = (nom: string) => readFileSync(new URL(`../../../docs/juridique/${nom}.txt`, import.meta.url), 'utf8');

test('compte les passages à compléter', () => {
  assert.equal(passagesACompleter('Texte définitif.'), 0);
  assert.equal(passagesACompleter('Éditeur : [À COMPLÉTER : raison sociale], RCCM [À COMPLÉTER : numéro].'), 2);
});

test('les 4 projets de docs/juridique existent, sont assez longs et restent bloqués tant qu’ils ne sont pas complétés', () => {
  for (const nom of ['CGU', 'CONFIDENTIALITE', 'REGLEMENT_TONTINE', 'REGLEMENT_COLLECTE']) {
    const texte = projet(nom);
    assert.ok(texte.length > 2000 && texte.length < 200_000, nom);
    assert.ok(passagesACompleter(texte) > 0, `${nom} : un projet doit rester à compléter avant publication`);
  }
});
