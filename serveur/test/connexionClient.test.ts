import assert from 'node:assert/strict';
import { test } from 'node:test';
import { telephoneE164, telephoneLisible, validerMotDePasse, validerTelephone } from '../src/clients.ts';
import { apresEchec, JETON_ROBOT_EMULATEUR, MDP_BLOCAGE_MS, MDP_ECHECS_MAX, minutesDeBlocage, verifierTurnstile } from '../src/connexionClient.ts';

test('numéro : mobiles congolais seulement, ramenés au format E.164', () => {
  for (const saisi of ['06 123 45 67', '061234567', '+242 06 123 45 67', '00242061234567', '242061234567', '06.123.45.67']) {
    assert.equal(validerTelephone(saisi), '+242061234567', saisi);
  }
  assert.equal(validerTelephone('05 555 12 34'), '+242055551234');
  assert.equal(validerTelephone('04 444 12 34'), '+242044441234');
  for (const mauvais of ['', '07 123 45 67', '6123456', '+33612345678', '06 123 45 6', 12345, null]) {
    assert.throws(() => validerTelephone(mauvais), /Numéro/, String(mauvais));
  }
  // La fiche garde la forme lisible ; le serveur en retrouve le format E.164.
  assert.equal(telephoneE164(telephoneLisible('+242061234567')), '+242061234567');
});

test('mot de passe : 8 caractères, une lettre et un chiffre, pas trop facile', () => {
  assert.equal(validerMotDePasse('Mangue2026'), 'Mangue2026');
  assert.equal(validerMotDePasse('ma tante 7'), 'ma tante 7');
  for (const [mauvais, attendu] of [
    ['court1', /8 caractères/],
    ['sanschiffre', /lettre et un chiffre/],
    ['12345678', /lettre et un chiffre/],
    ['aaaa1111', /facile/],
    ['Azerty123', /facile/],
    ['MotDePasse1', /facile/],
    ['x1'.repeat(40), /trop long/],
  ] as const) {
    assert.throws(() => validerMotDePasse(mauvais), attendu, mauvais);
  }
});

test('Turnstile : jeton exigé, vérifié auprès de Cloudflare', async () => {
  const envoye: URLSearchParams[] = [];
  const cloudflare = (reponse: object) =>
    (async (_url: unknown, init?: { body?: unknown }) => {
      envoye.push(init?.body as URLSearchParams);
      return { json: async () => reponse };
    }) as unknown as typeof fetch;
  const o = { secret: 'secret-test', emulateur: false, action: 'connexion', ip: '41.0.0.1' };

  await assert.rejects(verifierTurnstile('', { ...o, fetch: cloudflare({ success: true }) }), /pas un robot/);
  await verifierTurnstile('jeton', { ...o, fetch: cloudflare({ success: true, action: 'connexion' }) });
  assert.equal(envoye.at(-1)!.get('secret'), 'secret-test');
  assert.equal(envoye.at(-1)!.get('response'), 'jeton');
  assert.equal(envoye.at(-1)!.get('remoteip'), '41.0.0.1');
  await assert.rejects(verifierTurnstile('jeton', { ...o, fetch: cloudflare({ success: false, 'error-codes': ['invalid-input-response'] }) }), /échouée/);
  await assert.rejects(verifierTurnstile('jeton', { ...o, fetch: cloudflare({ success: false, 'error-codes': ['timeout-or-duplicate'] }) }), /expiré/);
  // Jeton obtenu pour une autre action (ex. inscription) : refusé.
  await assert.rejects(verifierTurnstile('jeton', { ...o, fetch: cloudflare({ success: true, action: 'inscription' }) }), /échouée/);
  // Cloudflare injoignable : refus clair, pas d'accès accordé.
  const panne = (async () => {
    throw new Error('réseau');
  }) as unknown as typeof fetch;
  await assert.rejects(verifierTurnstile('jeton', { ...o, fetch: panne }), /impossible/);
  // Sans secret en ligne : erreur de configuration, jamais d'acceptation silencieuse.
  await assert.rejects(verifierTurnstile('jeton', { ...o, secret: null, fetch: cloudflare({ success: true }) }), /TURNSTILE_SECRET/);
});

test('Turnstile dans les émulateurs : pas d’appel à Cloudflare, « robot » refusé', async () => {
  const interdit = (async () => assert.fail('aucun appel attendu')) as unknown as typeof fetch;
  await verifierTurnstile('XXXX.DUMMY.TOKEN.XXXX', { secret: null, emulateur: true, fetch: interdit });
  await assert.rejects(verifierTurnstile(JETON_ROBOT_EMULATEUR, { secret: null, emulateur: true, fetch: interdit }), /échouée/);
  await assert.rejects(verifierTurnstile(undefined, { secret: null, emulateur: true, fetch: interdit }), /pas un robot/);
});

test('mots de passe erronés : pause de 15 minutes au 5e, puis de nouveau 5 essais', () => {
  const t0 = Date.UTC(2026, 11, 9, 10);
  let e = {};
  for (let i = 1; i < MDP_ECHECS_MAX; i++) {
    const r = apresEchec(e, t0);
    assert.equal(r.etat.mdp_echecs, i);
    assert.match(r.message, new RegExp(`Encore ${MDP_ECHECS_MAX - i} essai`));
    e = r.etat;
  }
  const bloque = apresEchec(e, t0);
  assert.equal(bloque.etat.mdp_bloque_jusqu, t0 + MDP_BLOCAGE_MS);
  assert.match(bloque.message, /15 minutes/);
  assert.equal(minutesDeBlocage(bloque.etat, t0 + 60_000), 14);
  assert.equal(minutesDeBlocage(bloque.etat, t0 + MDP_BLOCAGE_MS), 0);
  assert.equal(apresEchec(bloque.etat, t0 + MDP_BLOCAGE_MS + 1).etat.mdp_echecs, 1);
});
