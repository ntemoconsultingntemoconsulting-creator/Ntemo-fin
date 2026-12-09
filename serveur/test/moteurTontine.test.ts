import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

test('le moteur des tontines du serveur est identique à celui du portail', async () => {
  const serveur = await readFile(new URL('../src/moteurTontine.ts', import.meta.url), 'utf8');
  const web = await readFile(new URL('../../web/src/services/moteurTontine.ts', import.meta.url), 'utf8');
  assert.equal(serveur, web, 'Modifier les deux copies ensemble (web/src/services/moteurTontine.ts).');
});
