import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { Timestamp } from 'firebase-admin/firestore';
import { canonique, controler, ORIGINE, sceller, type Anomalie, type Maillon, type Sceau } from '../src/journal.ts';

const entree = (n: number) => ({ horodatage: new Timestamp(1_800_000_000 + n, 123_000_000), action: `ACTION_${n}`, valeur_apres: { b: 1, a: [n, null] } });

function chaine(n: number) {
  const entrees = new Map<string, Record<string, unknown>>();
  const sceaux: Sceau[] = [];
  let p: Maillon = ORIGINE;
  for (let i = 1; i <= n; i++) {
    entrees.set(`e${i}`, entree(i));
    const s = sceller(p, `e${i}`, entree(i));
    sceaux.push(s);
    p = s;
  }
  return { entrees, sceaux };
}
function anomalies(sceaux: Sceau[], entrees: Map<string, Record<string, unknown>>): [string, Anomalie][] {
  const r: [string, Anomalie][] = [];
  let p: Maillon = ORIGINE;
  for (const s of sceaux) {
    const a = controler(p, s, entrees.get(s.entree_id));
    if (a) r.push([s.entree_id, a]);
    p = s;
  }
  return r;
}

describe('Scellement du journal d’audit', () => {
  test('écriture canonique : ordre des clés indifférent, dates à la nanoseconde', () => {
    assert.equal(canonique({ b: 1, a: { d: [1, 'x'], c: null } }), canonique({ a: { c: null, d: [1, 'x'] }, b: 1 }));
    assert.notEqual(canonique(new Timestamp(5, 1)), canonique(new Timestamp(5, 2)));
    assert.notEqual(canonique({ a: 1 }), canonique({ a: '1' }));
  });

  test('chaîne intacte : aucune anomalie', () => {
    const { entrees, sceaux } = chaine(5);
    assert.deepEqual(anomalies(sceaux, entrees), []);
  });

  test('entrée modifiée ou supprimée : signalée une seule fois, à sa place', () => {
    const { entrees, sceaux } = chaine(5);
    entrees.set('e2', { ...entree(2), action: 'AUTRE' });
    entrees.delete('e4');
    assert.deepEqual(anomalies(sceaux, entrees), [['e2', 'ENTREE_MODIFIEE'], ['e4', 'ENTREE_SUPPRIMEE']]);
  });

  test('sceau retiré, ou recalculé seul après modification de l’entrée : chaîne rompue', () => {
    const { entrees, sceaux } = chaine(5);
    assert.deepEqual(anomalies(sceaux.filter((s) => s.rang !== 3), entrees), [['e4', 'CHAINE_ROMPUE']]);
    entrees.set('e2', { ...entree(2), action: 'AUTRE' });
    const refait = sceaux.map((s) => (s.rang === 2 ? sceller(sceaux[0], 'e2', entrees.get('e2')!) : s));
    assert.deepEqual(anomalies(refait, entrees), [['e3', 'CHAINE_ROMPUE']]);
  });
});
