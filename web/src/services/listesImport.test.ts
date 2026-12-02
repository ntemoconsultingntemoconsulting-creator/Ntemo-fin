import { test } from 'node:test';
import assert from 'node:assert/strict';
import { decouperLigne, identifiantEntree, lireCsvListes } from './listesImport.ts';

test('découpage CSV avec guillemets', () => {
  assert.deepEqual(decouperLigne('a;"b; c";"d ""e"""', ';'), ['a', 'b; c', 'd "e"']);
});

test('import : séparateur détecté, dates françaises, alias, doublons fusionnés, erreurs par ligne', () => {
  const csv = [
    'liste;nom_complet;alias;date_naissance;nationalite;fonction;source;reference',
    'SANCTIONS;Jean MOUKALA;Abou Moukala|J. Moukala;12/04/1970;Congolaise;;ONU;QDi.001',
    'ppe;Grâce Nkouka;;;;Députée;PPE nationale;',
    'PPE;Grâce Nkouka;;;;Députée (mise à jour);PPE nationale;',
    'AUTRE;X Y;;;;;ONU;',
    'SANCTIONS;Paul Makaya;;31-12-1979;;;UE;',
    'SANCTIONS;Sarah Loemba;;;;;;',
    '',
  ].join('\n');
  const r = lireCsvListes(csv);
  assert.equal(r.entrees.length, 2);
  const jean = r.entrees.find((e) => e.liste === 'SANCTIONS')!;
  assert.equal(jean.date_naissance, '1970-04-12');
  assert.deepEqual(jean.alias, ['Abou Moukala', 'J. Moukala']);
  assert.equal(jean.reference, 'QDi.001');
  assert.equal(r.entrees.find((e) => e.liste === 'PPE')!.fonction, 'Députée (mise à jour)');
  assert.deepEqual(r.erreurs.map((e) => e.ligne), [5, 6, 7]);
});

test('import : colonnes obligatoires et virgule comme séparateur', () => {
  assert.match(lireCsvListes('nom;source\nX;Y').erreurs[0].message, /liste, nom_complet/);
  assert.equal(lireCsvListes('liste,nom_complet,source\nPPE,Jean Moukala,ANIF').entrees.length, 1);
});

test('identifiant stable, insensible aux accents et à l’ordre de saisie des espaces', () => {
  assert.equal(identifiantEntree('PPE', 'Grâce  NKOUKA', null), 'ppe-grace-nkouka');
  assert.equal(identifiantEntree('SANCTIONS', 'Jean Moukala', '1970-04-12'), 'sanctions-jean-moukala-1970-04-12');
});
