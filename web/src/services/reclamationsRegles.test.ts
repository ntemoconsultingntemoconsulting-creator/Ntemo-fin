import { test } from 'node:test';
import assert from 'node:assert/strict';
import { actionsPossibles, etatDelai, formaterDuree, indicateurs, numeroReclamation } from './reclamationsRegles.ts';

const t = (iso: string) => new Date(iso);

test('délai de 48 h : restant, retard, traitée dans le délai ou non', () => {
  const cree = t('2026-11-27T10:00:00Z');
  assert.equal(etatDelai(cree, null, t('2026-11-28T10:00:00Z')).restantMinutes, 24 * 60);
  const retard = etatDelai(cree, null, t('2026-11-29T12:00:00Z'));
  assert.equal(retard.dansLeDelai, false);
  assert.equal(retard.restantMinutes, -120);
  assert.equal(etatDelai(cree, t('2026-11-29T10:00:00Z'), t('2026-12-01T00:00:00Z')).dansLeDelai, true);
  assert.equal(etatDelai(cree, t('2026-11-29T10:01:00Z'), t('2026-12-01T00:00:00Z')).dansLeDelai, false);
});

test('durées lisibles', () => {
  assert.equal(formaterDuree(45), '45 min');
  assert.equal(formaterDuree(200), '3 h 20');
  assert.equal(formaterDuree(180), '3 h');
  assert.equal(formaterDuree(-(52 * 60)), '2 j 4 h');
});

test('actions selon l’état : une réclamation clôturée n’a plus d’action', () => {
  assert.ok(actionsPossibles('OUVERTE').includes('PRENDRE_EN_CHARGE'));
  assert.ok(actionsPossibles('RESOLUE').includes('CLOTURER'));
  assert.ok(!actionsPossibles('OUVERTE').includes('CLOTURER'));
  assert.deepEqual(actionsPossibles('CLOTUREE'), []);
});

test('numéro lisible', () => {
  assert.equal(numeroReclamation(t('2026-11-29T08:00:00Z'), 'ab-1x9Zq'), 'REC-20261129-AB1X');
});

test('indicateurs : en cours, en retard, escaladées, part traitée sous 48 h, délai moyen', () => {
  const maintenant = t('2026-11-29T12:00:00Z');
  const i = indicateurs(
    [
      { statut: 'OUVERTE', creeLe: t('2026-11-29T08:00:00Z'), resolueLe: null },
      { statut: 'EN_COURS', creeLe: t('2026-11-26T08:00:00Z'), resolueLe: null },
      { statut: 'ESCALADEE_EMF', creeLe: t('2026-11-28T08:00:00Z'), resolueLe: null },
      { statut: 'RESOLUE', creeLe: t('2026-11-20T08:00:00Z'), resolueLe: t('2026-11-20T18:00:00Z') },
      { statut: 'CLOTUREE', creeLe: t('2026-11-10T08:00:00Z'), resolueLe: t('2026-11-13T08:00:00Z') },
    ],
    maintenant,
  );
  assert.equal(i.ouvertes, 3);
  assert.equal(i.enRetard, 1);
  assert.equal(i.escaladees, 1);
  assert.equal(i.traitees, 2);
  assert.equal(i.tauxDansLeDelai, 50);
  assert.equal(i.delaiMoyenMinutes, (10 * 60 + 72 * 60) / 2);
});

test('pièces jointes : nombre, formats, taille', async () => {
  const { controlerPieces } = await import('./reclamationsRegles.ts');
  const pdf = (name: string, size = 1000) => ({ name, type: 'application/pdf', size });
  assert.equal(controlerPieces([]), null);
  assert.equal(controlerPieces([pdf('a.pdf'), { name: 'b.jpg', type: 'image/jpeg', size: 5 }]), null);
  assert.match(controlerPieces([pdf('a'), pdf('b'), pdf('c'), pdf('d')])!, /3 pièces/);
  assert.match(controlerPieces([{ name: 'x.svg', type: 'image/svg+xml', size: 10 }])!, /x\.svg/);
  assert.match(controlerPieces([pdf('gros.pdf', 10 * 1024 * 1024)])!, /10 Mo/);
  assert.match(controlerPieces([pdf('vide.pdf', 0)])!, /vide/);
});

test('nom de stockage sûr et taille lisible', async () => {
  const { nomStockage, tailleLisible } = await import('./reclamationsRegles.ts');
  assert.equal(nomStockage('Relevé MTN (oct.).pdf', 1), '1-Releve_MTN_oct._.pdf');
  assert.equal(nomStockage('../../piège.pdf', 2), '2-piege.pdf');
  assert.equal(nomStockage('???', 3), '3-fichier');
  assert.equal(tailleLisible(512), '512 o');
  assert.equal(tailleLisible(2048), '2 Ko');
  assert.equal(tailleLisible(1_572_864), '1,5 Mo');
});
