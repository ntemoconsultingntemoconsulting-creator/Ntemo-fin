import assert from 'node:assert/strict';
import { test } from 'node:test';
import { cleCorrecte, empreintePin, lirePinSaisi, memePiece, messageEchec, nouvelleCleBiometrie, pinCorrect, validerAppareilId, validerPin } from '../src/securiteClient.ts';

test('PIN : 4 ou 6 chiffres, ni répétitif ni suite', () => {
  assert.equal(validerPin('2580'), '2580');
  assert.equal(validerPin('190784'), '190784');
  for (const mauvais of ['123', '12345', '1234567', 'abcd', 1234, '1111', '000000', '1234', '4321', '123456', '987654']) {
    assert.throws(() => validerPin(mauvais), /4 ou 6 chiffres|facile/, String(mauvais));
  }
  // À la saisie, seul le format compte : un PIN « facile » choisi avant reste vérifiable.
  assert.equal(lirePinSaisi('1111'), '1111');
  assert.throws(() => lirePinSaisi('12a4'), /Saisissez/);
});

test('empreinte : le bon PIN passe, un autre non ; jamais deux fois la même empreinte', async () => {
  const a = await empreintePin('2580');
  const b = await empreintePin('2580');
  assert.notEqual(a.empreinte, b.empreinte, 'sel différent');
  assert.equal(await pinCorrect('2580', a.sel, a.empreinte), true);
  assert.equal(await pinCorrect('2581', a.sel, a.empreinte), false);
  assert.ok(!a.empreinte.includes('2580'));
});

test('clé biométrique : seul son hachage est gardé', () => {
  const { cle, hachage } = nouvelleCleBiometrie();
  assert.equal(cleCorrecte(cle, hachage), true);
  assert.equal(cleCorrecte(cle.replace(/.$/, (c) => (c === '0' ? '1' : '0')), hachage), false);
  assert.equal(cleCorrecte(cle, null), false);
  assert.equal(cleCorrecte('pas-une-cle', hachage), false);
});

test('messages, appareil, pièce', () => {
  assert.equal(messageEchec(1), 'Code PIN incorrect. Il vous reste 4 essais.');
  assert.equal(messageEchec(4), 'Code PIN incorrect. Il vous reste 1 essai.');
  assert.match(messageEchec(5), /bloqué/);
  assert.equal(validerAppareilId('a1B2c3D4e5F6g7H8'), 'a1B2c3D4e5F6g7H8');
  assert.throws(() => validerAppareilId('court'), /Appareil/);
  assert.equal(memePiece('cg-2033 456', 'CG2033456'), true);
  assert.equal(memePiece('CG2033457', 'CG2033456'), false);
  assert.equal(memePiece(undefined, 'CG1'), false);
});
