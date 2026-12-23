import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  aDebloquer,
  cleCorrecte,
  empreintePin,
  etatBlocages,
  lirePinSaisi,
  memePiece,
  messageEchec,
  nouvelleCleBiometrie,
  pieceMasquee,
  pinCorrect,
  validerAppareilId,
  validerDeblocage,
  validerPin,
} from '../src/securiteClient.ts';
import { AccesRefuse, emfDuPersonnelClients } from '../src/acces.ts';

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

test('déblocage à l’agence : état des blocages', () => {
  const maintenant = 1_800_000_000_000;
  assert.deepEqual(etatBlocages(undefined, maintenant), {
    echecs_identite: 0, identite_bloquee: false, pin_bloque: false, mot_de_passe_suspendu_jusqu: null, maximum: 5,
  });
  const bloque = etatBlocages({ echecs_identite: 5, bloque_le: { seconds: 1 }, mdp_bloque_jusqu: maintenant + 60_000 }, maintenant);
  assert.equal(bloque.identite_bloquee, true);
  assert.equal(bloque.pin_bloque, true);
  assert.equal(bloque.mot_de_passe_suspendu_jusqu, maintenant + 60_000);
  assert.equal(aDebloquer(bloque), true);
  // Suspension terminée : plus rien à débloquer pour le mot de passe.
  const fini = etatBlocages({ echecs_identite: 0, mdp_bloque_jusqu: maintenant - 1 }, maintenant);
  assert.equal(fini.mot_de_passe_suspendu_jusqu, null);
  assert.equal(aDebloquer(fini), false);
  // 2 erreurs : pas encore bloqué, mais l'agence peut remettre le compteur à zéro.
  assert.equal(aDebloquer(etatBlocages({ echecs_identite: 2 }, maintenant)), true);
  assert.equal(etatBlocages({ echecs_identite: 2 }, maintenant).identite_bloquee, false);
  // Le code PIN bloqué seul ne passe pas par l'agence : le client le réinitialise lui-même.
  assert.equal(aDebloquer(etatBlocages({ bloque_le: { seconds: 1 } }, maintenant)), false);
});

test('déblocage à l’agence : saisie de la pièce présentée', () => {
  assert.deepEqual(validerDeblocage({ numero_piece: ' AB 123-456 ', date_naissance: '1990-06-15', note: '  ' }), {
    numero_piece: 'AB 123-456', date_naissance: '1990-06-15', note: null,
  });
  assert.equal(validerDeblocage({ numero_piece: 'AB123456', date_naissance: '1990-06-15', note: 'Passeport vu' }).note, 'Passeport vu');
  assert.throws(() => validerDeblocage({ numero_piece: '12', date_naissance: '1990-06-15' }), /numéro de la pièce/);
  assert.throws(() => validerDeblocage({ date_naissance: '1990-06-15' }), /numéro de la pièce/);
  assert.throws(() => validerDeblocage({ numero_piece: 'AB123456', date_naissance: '15/06/1990' }), /date de naissance/);
  assert.throws(() => validerDeblocage(undefined), /numéro de la pièce/);
  assert.equal(pieceMasquee('ab 123-456'), '…456');
});

test('déblocage à l’agence : gestionnaire ou conformité de l’EMF seulement', () => {
  assert.equal(emfDuPersonnelClients({ uid: 'g', roles: ['GESTIONNAIRE_EMF'], emf_id: 'emf-demo' }), 'emf-demo');
  assert.equal(emfDuPersonnelClients({ uid: 'c', roles: ['CONFORMITE_EMF'], emf_id: 'emf-demo' }), 'emf-demo');
  for (const j of [
    { uid: 'v', roles: ['VALIDEUR_EMF'], emf_id: 'emf-demo' },
    { uid: 'a', roles: ['SUPER_ADMIN'], emf_id: null },
    { uid: 's', roles: ['SUPPORT_NTEMO'], emf_id: null },
    { uid: 'g', roles: ['GESTIONNAIRE_EMF'], emf_id: null },
  ]) {
    assert.throws(() => emfDuPersonnelClients(j), AccesRefuse, j.roles.join());
  }
});
