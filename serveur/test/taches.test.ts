import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import type { Firestore } from 'firebase-admin/firestore';
import { executerParEmf } from '../src/taches.ts';

/** Firestore réduit à l'unique document écrit par le suivi. */
function fausseBase(enPanne = false) {
  const doc: Record<string, unknown> = {};
  const set = async (d: Record<string, unknown>) => {
    if (enPanne) throw new Error('Firestore indisponible');
    Object.assign(doc, d);
  };
  return { doc, db: { collection: () => ({ doc: () => ({ set }) }) } as unknown as Firestore };
}

describe('Suivi des traitements planifiés', () => {
  test('un EMF en échec n’arrête pas les autres ; le texte de l’erreur n’est pas enregistré', async () => {
    const { db, doc } = fausseBase();
    const vus: string[] = [];
    const statut = await executerParEmf(db, 'T', async () => ['a', 'b', 'c'], async (id) => {
      vus.push(id);
      if (id === 'a') throw new Error('client Jean MOUKALA');
      return id === 'b' ? 'PARTIEL' : 'COMPLET';
    });
    assert.deepEqual(vus, ['a', 'b', 'c']);
    assert.equal(statut, 'PARTIELLE');
    assert.equal(doc.statut, 'PARTIELLE');
    assert.equal(doc.emfs_total, 3);
    assert.deepEqual(doc.emfs_en_echec, ['a']);
    assert.deepEqual(doc.emfs_partiels, ['b']);
    assert.ok(!JSON.stringify(doc).includes('MOUKALA'));
  });

  test('réussite, échec complet, liste des EMF illisible', async () => {
    assert.equal(await executerParEmf(fausseBase().db, 'T', async () => ['a'], async () => 'COMPLET'), 'REUSSIE');
    assert.equal(await executerParEmf(fausseBase().db, 'T', async () => ['a'], async () => Promise.reject(new Error('x'))), 'ECHEC');
    const { db, doc } = fausseBase();
    await assert.rejects(executerParEmf(db, 'T', async () => Promise.reject(new Error('lecture')), async () => 'COMPLET'), /lecture/);
    assert.equal(doc.statut, 'ECHEC');
  });

  test('une panne du suivi n’empêche pas le traitement', async () => {
    let traites = 0;
    assert.equal(await executerParEmf(fausseBase(true).db, 'T', async () => ['a', 'b'], async () => (traites++, 'COMPLET')), 'REUSSIE');
    assert.equal(traites, 2);
  });
});
