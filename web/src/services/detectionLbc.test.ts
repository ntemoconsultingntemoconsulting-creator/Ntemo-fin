import { test } from 'node:test';
import assert from 'node:assert/strict';
import { detecter, PARAMETRES_LBC_PAR_DEFAUT as P, type OperationSurveillee } from './detectionLbc.ts';

const maintenant = new Date('2026-11-29T12:00:00Z');
let n = 0;
const op = (date: string, type: OperationSurveillee['type'], montant: number, extra: Partial<OperationSurveillee> = {}): OperationSurveillee => ({
  id: `op${++n}`,
  client_uid: 'c1',
  date,
  type,
  montant,
  contrepartie: null,
  ...extra,
});
const regles = (ops: OperationSurveillee[]) => detecter(ops, P, maintenant).map((a) => a.regle);

test('opérations ordinaires : aucune alerte', () => {
  const ops = [op('2026-11-20T09:00:00Z', 'DEPOT', 50_000), op('2026-11-25T09:00:00Z', 'RETRAIT', 20_000), op('2026-11-28T09:00:00Z', 'DEPOT', 30_000)];
  assert.deepEqual(regles(ops), []);
});

test('montant élevé : au-delà du seuil, gravité élevée au double du seuil', () => {
  const a = detecter([op('2026-11-28T09:00:00Z', 'DEPOT', 2_500_000), op('2026-11-28T10:00:00Z', 'DEPOT', 4_000_000)], P, maintenant).filter((x) => x.regle === 'MONTANT_ELEVE');
  assert.equal(a.length, 2);
  assert.deepEqual(a.map((x) => x.gravite), ['MOYENNE', 'ELEVEE']);
});

test('fractionnement : 3 dépôts de 900 000 en 30 h ; pas si espacés ou trop petits', () => {
  const frac = [op('2026-11-27T08:00:00Z', 'DEPOT', 900_000), op('2026-11-27T20:00:00Z', 'DEPOT', 950_000), op('2026-11-28T14:00:00Z', 'DEPOT', 900_000)];
  const a = detecter(frac, P, maintenant).find((x) => x.regle === 'FRACTIONNEMENT');
  assert.ok(a);
  assert.equal(a.operation_ids.length, 3);
  assert.equal(a.montant_total, 2_750_000);
  assert.ok(!regles([op('2026-11-01T08:00:00Z', 'DEPOT', 900_000), op('2026-11-20T08:00:00Z', 'DEPOT', 900_000)]).includes('FRACTIONNEMENT'));
  assert.ok(!regles([op('2026-11-28T08:00:00Z', 'DEPOT', 100_000), op('2026-11-28T09:00:00Z', 'DEPOT', 100_000)]).includes('FRACTIONNEMENT'));
});

test('fréquence anormale : 11 opérations en 24 h', () => {
  const ops = Array.from({ length: 11 }, (_, i) => op(`2026-11-28T${String(8 + i).padStart(2, '0')}:00:00Z`, 'DEPOT', 5_000));
  assert.ok(regles(ops).includes('FREQUENCE_ANORMALE'));
  assert.ok(!regles(ops.slice(0, 10)).includes('FREQUENCE_ANORMALE'));
});

test('aller-retour : dépôt de 800 000 retiré à 95 % en 20 h ; pas au-delà de 48 h', () => {
  const ops = [op('2026-11-27T08:00:00Z', 'DEPOT', 800_000), op('2026-11-27T18:00:00Z', 'RETRAIT', 400_000), op('2026-11-28T04:00:00Z', 'RETRAIT', 360_000)];
  const a = detecter(ops, P, maintenant).find((x) => x.regle === 'ALLER_RETOUR');
  assert.ok(a);
  assert.equal(a.operation_ids.length, 3);
  assert.ok(!regles([op('2026-11-20T08:00:00Z', 'DEPOT', 800_000), op('2026-11-25T08:00:00Z', 'RETRAIT', 790_000)]).includes('ALLER_RETOUR'));
});

test('tiers multiples : 5 numéros différents en une semaine', () => {
  const ops = ['01', '02', '03', '04', '05'].map((x, i) => op(`2026-11-2${3 + i}T09:00:00Z`, 'DEPOT', 40_000, { contrepartie: `+24206000${x}` }));
  assert.ok(regles(ops).includes('TIERS_MULTIPLES'));
  assert.ok(!regles(ops.map((o) => ({ ...o, contrepartie: '+24206000001' }))).includes('TIERS_MULTIPLES'));
});

test('volume inhabituel : semaine à 1,2 M contre ~50 000 / semaine ; pas sans historique suffisant', () => {
  const historique = Array.from({ length: 10 }, (_, i) => op(new Date(Date.UTC(2026, 8, 1 + i * 7, 9)).toISOString(), 'DEPOT', 50_000));
  const semaine = [op('2026-11-25T09:00:00Z', 'DEPOT', 600_000), op('2026-11-27T09:00:00Z', 'DEPOT', 600_000)];
  assert.ok(regles([...historique, ...semaine]).includes('VOLUME_INHABITUEL'));
  assert.ok(!regles(semaine).includes('VOLUME_INHABITUEL'));
});

test('chaque client est analysé séparément ; une même situation garde la même clé', () => {
  const ops = [op('2026-11-28T09:00:00Z', 'DEPOT', 2_500_000, { client_uid: 'a' }), op('2026-11-28T09:00:00Z', 'DEPOT', 900_000, { client_uid: 'b' })];
  const a = detecter(ops, P, maintenant);
  assert.deepEqual(a.map((x) => x.client_uid), ['a']);
  assert.equal(detecter(ops, P, maintenant)[0].cle, a[0].cle);
});

test('une règle désactivée ne lève rien', () => {
  const params = { ...P, MONTANT_ELEVE: { ...P.MONTANT_ELEVE, actif: false } };
  assert.deepEqual(detecter([op('2026-11-28T09:00:00Z', 'DEPOT', 5_000_000)], params, maintenant).map((a) => a.regle), []);
});
