import { test } from 'node:test';
import assert from 'node:assert/strict';
import { etatCycle, type Paiement } from '../src/moteurTontine.ts';
import {
  actionsAutomatiques,
  avertissementsRetards,
  cotisationsAPrelever,
  ErreurTontine,
  exclureMembre,
  garderMembre,
  parametresMoteur,
  referenceCotisation,
  signalementsRetards,
  type TontineDoc,
} from '../src/tontineClient.ts';
import { rappelsCotisation } from '../src/notifications.ts';

// 4 membres (a crée), 10 000 par semaine à partir du lundi 04/01/2027, garantie 30 000, 2 jours de
// grâce, exclusion proposée au 2e incident.
function nouvelle(): TontineDoc {
  return {
    emf_id: 'emf-a', nom: 'T', description: null, createur_uid: 'a', createur_nom: 'a', montant_cotisation: 10_000, frequence: 'HEBDOMADAIRE',
    nb_membres: 4, date_debut: '2027-01-04', mode_ordre: 'FIXE', graine_tirage: null, montant_garantie: 30_000, taux_commission: 1,
    penalite_retard: 500, delai_grace_jours: 2, nb_retards_avant_exclusion: 2, code_invitation: 'ABCDEFGH', reference_creation: 'r', statut: 'EN_COURS',
    membres: ['a', 'b', 'c', 'd'].map((uid, i) => ({ uid, nom: uid.toUpperCase(), telephone: null, rang: i + 1, statut: 'ACTIF' as const, accepte_le: '2027-01-01' })),
    membres_uids: ['a', 'b', 'c', 'd'], demandes: [], demandes_uids: [],
  };
}
const garanties = (): Paiement[] => ['a', 'b', 'c', 'd'].map((uid) => ({ type: 'GARANTIE_DEPOT', tour: null, membre_uid: uid, montant: 30_000, date: '2027-01-02' }));
const cot = (p: Paiement[], tour: number, uids: string[], date: string) => uids.forEach((membre_uid) => p.push({ type: 'COTISATION', tour, membre_uid, montant: 10_000, date }));
const etat = (t: TontineDoc, p: Paiement[], jour: string) => etatCycle(parametresMoteur(t), p, jour);
/** Actions automatiques jusqu'à épuisement, comme la nuit sur le serveur. */
function nuit(t: TontineDoc, p: Paiement[], jour: string) {
  for (let i = 0; i < 20; i++) {
    const actions = actionsAutomatiques(t, etat(t, p, jour), jour);
    if (!actions.length) return;
    for (const a of actions) p.push({ type: a.type, tour: a.tour, membre_uid: a.membre_uid, montant: a.type === 'VERSEMENT_TOUR' ? a.montant - a.frais : a.montant, date: jour });
  }
}

test('retards répétés : avertissement au seuil moins un, puis exclusion proposée au créateur', () => {
  const t = nouvelle();
  const p = garanties();
  // Tour 1 : d ne paie pas ; sa garantie paie après le délai de grâce.
  cot(p, 1, ['a', 'b', 'c'], '2027-01-04');
  nuit(t, p, '2027-01-07');
  const e1 = etat(t, p, '2027-01-07');
  assert.equal(e1.tours[0].statut, 'VERSE');
  assert.deepEqual(avertissementsRetards(t, e1), [{ uid: 'd', incidents: 1 }]);
  assert.deepEqual(signalementsRetards(t, e1), []);
  // Tour 2 : même chose → 2e incident.
  cot(p, 2, ['a', 'b', 'c'], '2027-01-11');
  nuit(t, p, '2027-01-14');
  const e2 = etat(t, p, '2027-01-14');
  assert.deepEqual(signalementsRetards(t, e2), [{ uid: 'd', nom: 'D', incidents: 2, suite: 'EXCLUSION' }]);
  assert.deepEqual(avertissementsRetards(t, e2), []);

  // Le créateur le garde : plus rien de proposé jusqu'au prochain incident.
  Object.assign(t, garderMembre(t, 'd', e2));
  assert.deepEqual(signalementsRetards(t, e2), []);
  assert.throws(() => exclureMembre(t, 'd', e2, '2027-01-14'), ErreurTontine);
  cot(p, 3, ['a', 'b', 'c'], '2027-01-18');
  nuit(t, p, '2027-01-21');
  const e3 = etat(t, p, '2027-01-21');
  assert.equal(signalementsRetards(t, e3)[0]?.incidents, 3, 'nouvel incident : de nouveau proposé');

  // Exclusion : le tour 4 (celui de d) disparaît, le cycle est terminé et sa garantie lui reviendra.
  Object.assign(t, exclureMembre(t, 'd', e3, '2027-01-21'));
  const m = t.membres.find((x) => x.uid === 'd')!;
  assert.deepEqual([m.statut, m.exclu_au_tour, m.exclu_le], ['EXCLU', 4, '2027-01-21']);
  const apres = etat(t, p, '2027-01-21');
  assert.equal(apres.tours.length, 3);
  assert.ok(apres.termine);
  assert.deepEqual(signalementsRetards(t, apres), []);
});

test('membre déjà servi ou créateur : jamais exclu, cas transmis à l’EMF une seule fois', () => {
  const t = nouvelle();
  const p = garanties();
  // a (créateur, servi au tour 1) puis b (servi au tour 2) ne paient plus ensuite.
  cot(p, 1, ['a', 'b', 'c', 'd'], '2027-01-04');
  nuit(t, p, '2027-01-04');
  cot(p, 2, ['b', 'c', 'd'], '2027-01-11');
  nuit(t, p, '2027-01-14');
  cot(p, 3, ['c', 'd'], '2027-01-18');
  nuit(t, p, '2027-01-21');
  const e = etat(t, p, '2027-01-21');
  const s = signalementsRetards(t, e);
  assert.deepEqual(s.map((x) => [x.uid, x.suite]), [['a', 'EMF']]);
  assert.throws(() => exclureMembre(t, 'a', e, '2027-01-21'), /lui-même/);
  t.cas_emf = [{ uid: 'a', nom: 'A', incidents: 2, le: '2027-01-21' }];
  assert.deepEqual(signalementsRetards(t, e), [], 'déjà transmis');
  // b, servi au tour 2, en retard au tour 3 et 4 : EMF, pas d'exclusion possible.
  // (État avant la nuit du 28 : une fois le dernier tour versé, le cycle est fini et plus rien n'est signalé.)
  cot(p, 4, ['c', 'd'], '2027-01-25');
  const e4 = etat(t, p, '2027-01-28');
  assert.deepEqual(signalementsRetards(t, e4).map((x) => [x.uid, x.suite]), [['b', 'EMF']]);
  assert.throws(() => exclureMembre(t, 'b', e4, '2027-01-28'), /pas encore servi/);
});

test('exclusion : au moins deux membres doivent rester dans la rotation', () => {
  // b et c déjà exclus : restent a et d ; d est en retard au tour 1 (seuil à 1 incident ici).
  const t = { ...nouvelle(), nb_retards_avant_exclusion: 1 };
  t.membres = t.membres.map((m) => (m.uid === 'b' || m.uid === 'c' ? { ...m, statut: 'EXCLU' as const, exclu_au_tour: 1 } : m));
  const p = garanties();
  cot(p, 1, ['a'], '2027-01-04');
  nuit(t, p, '2027-01-07');
  const e = etat(t, p, '2027-01-07');
  assert.equal(signalementsRetards(t, e)[0]?.uid, 'd');
  assert.throws(() => exclureMembre(t, 'd', e, '2027-01-14'), /au moins deux membres/);
});

test('prélèvement automatique : à la date du tour et pendant la grâce, jamais avant ni pour un exclu', () => {
  const t = nouvelle();
  t.prelevement_auto_uids = ['b', 'd'];
  const p = garanties();
  assert.deepEqual(cotisationsAPrelever(t, etat(t, p, '2027-01-03'), '2027-01-03'), [], 'la veille : rien');
  // La veille : rappel « prélèvement demain » pour b et d, rappel ordinaire pour a et c.
  const veille = rappelsCotisation(etat(t, p, '2027-01-03'), t.membres_uids, '2027-01-03', t.prelevement_auto_uids);
  assert.deepEqual(veille.map((r) => [r.uid, r.type]), [['a', 'COTISATION_RAPPEL'], ['b', 'COTISATION_PRELEVEMENT_DEMAIN'], ['c', 'COTISATION_RAPPEL'], ['d', 'COTISATION_PRELEVEMENT_DEMAIN']]);
  const jour = cotisationsAPrelever(t, etat(t, p, '2027-01-04'), '2027-01-04');
  assert.deepEqual(jour.map((x) => [x.uid, x.cotisation.tour]), [['b', 1], ['d', 1]]);
  // b déjà payé à la main : plus rien à prélever pour lui ; d toujours, jusqu'à la fin de la grâce.
  cot(p, 1, ['b'], '2027-01-04');
  assert.deepEqual(cotisationsAPrelever(t, etat(t, p, '2027-01-06'), '2027-01-06').map((x) => x.uid), ['d']);
  assert.deepEqual(cotisationsAPrelever(t, etat(t, p, '2027-01-07'), '2027-01-07'), [], 'après la grâce : la garantie paie');
  assert.equal(referenceCotisation('ton-1', 1, 'd'), 'ton-1-cot-1-d');
  t.membres = t.membres.map((m) => (m.uid === 'd' ? { ...m, statut: 'EXCLU' as const, exclu_au_tour: 1 } : m));
  assert.deepEqual(cotisationsAPrelever(t, etat(t, p, '2027-01-05'), '2027-01-05'), []);
});
