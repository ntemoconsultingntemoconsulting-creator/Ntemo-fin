import { test } from 'node:test';
import assert from 'node:assert/strict';
import { etatCycle, type Paiement } from '../src/moteurTontine.ts';
import {
  accepterInvitation,
  actionsAutomatiques,
  ajouterInvitation,
  retirerInvitation,
  ErreurTontine,
  idTontine,
  normaliserCode,
  nouveauCode,
  parametresMoteur,
  prochaineCotisation,
  referenceAction,
  tauxCommission,
  validerNouvelleTontine,
  type TontineDoc,
} from '../src/tontineClient.ts';

const base = { reference: 'abcdefgh1234', nom: ' Tontine  du quartier ', montant_cotisation: 10_000, frequence: 'HEBDOMADAIRE', nb_membres: 3, mode_ordre: 'FIXE' };

test('création : contrôles, identifiant stable, code d’invitation lisible', () => {
  assert.equal(validerNouvelleTontine(base).nom, 'Tontine du quartier');
  const refus = (x: Record<string, unknown>) => assert.throws(() => validerNouvelleTontine({ ...base, ...x }), ErreurTontine);
  refus({ nom: 'ab' });
  refus({ montant_cotisation: 499 });
  refus({ montant_cotisation: 1000.5 });
  refus({ nb_membres: 2 });
  refus({ nb_membres: 21 });
  refus({ frequence: 'ANNUELLE' });
  refus({ mode_ordre: 'ENCHERES' });
  assert.equal(idTontine('u1', 'ref-00001'), idTontine('u1', 'ref-00001'));
  assert.notEqual(idTontine('u1', 'ref-00001'), idTontine('u2', 'ref-00001'));
  const code = nouveauCode();
  assert.match(code, /^[A-HJ-NP-Z2-9]{8}$/);
  assert.equal(normaliserCode(` ${code.slice(0, 4).toLowerCase()}-${code.slice(4)} `), code);
  assert.throws(() => normaliserCode('ABC'), ErreurTontine);
});

test('commission : règle de l’EMF, sinon règle générale, sinon 1 %', () => {
  const r = (emf_id: string | null, taux: number, date_effet = '2026-01-01', actif = true) => ({ emf_id, type: 'TOUR_TONTINE', taux, date_effet, date_fin: null, actif });
  assert.equal(tauxCommission([], 'emf-a', '2026-12-09'), 1);
  assert.equal(tauxCommission([r(null, 1.5)], 'emf-a', '2026-12-09'), 1.5);
  assert.equal(tauxCommission([r(null, 1.5), r('emf-a', 2)], 'emf-a', '2026-12-09'), 2);
  assert.equal(tauxCommission([r('emf-a', 2, '2027-01-01')], 'emf-a', '2026-12-09'), 1, 'pas encore en vigueur');
  assert.equal(tauxCommission([r('emf-a', 2, '2026-01-01', false)], 'emf-a', '2026-12-09'), 1, 'inactive');
});

// Tontine de 3 membres, 10 000 par semaine, garantie 10 000, 1 %, pénalité 500, 2 jours de grâce.
const tontine: TontineDoc = {
  emf_id: 'emf-a', nom: 'T', description: null, createur_uid: 'a', createur_nom: 'A', montant_cotisation: 10_000, frequence: 'HEBDOMADAIRE',
  nb_membres: 3, date_debut: '2027-01-04', mode_ordre: 'FIXE', graine_tirage: null, montant_garantie: 10_000, taux_commission: 1,
  penalite_retard: 500, delai_grace_jours: 2, nb_retards_avant_exclusion: 3, code_invitation: 'ABCDEFGH', reference_creation: 'r', statut: 'EN_COURS',
  membres: ['a', 'b', 'c'].map((uid, i) => ({ uid, nom: uid, telephone: null, rang: i + 1, statut: 'ACTIF' as const, accepte_le: '2027-01-01' })),
  membres_uids: ['a', 'b', 'c'], demandes: [], demandes_uids: [],
};
const paiements: Paiement[] = ['a', 'b', 'c'].map((uid) => ({ type: 'GARANTIE_DEPOT', tour: null, membre_uid: uid, montant: 10_000, date: '2027-01-02' }));
const cot = (tour: number, uid: string, date: string) => paiements.push({ type: 'COTISATION', tour, membre_uid: uid, montant: 10_000, date });
/** Applique les actions automatiques jusqu'à ce qu'il n'y en ait plus, comme le serveur. */
function avancer(jour: string) {
  const faites = [];
  for (let i = 0; i < 20; i++) {
    const actions = actionsAutomatiques(tontine, etatCycle(parametresMoteur(tontine), paiements, jour), jour);
    if (!actions.length) break;
    for (const a of actions) {
      faites.push(a);
      paiements.push({ type: a.type, tour: a.tour, membre_uid: a.membre_uid, montant: a.type === 'VERSEMENT_TOUR' ? a.montant - a.frais : a.montant, date: jour });
    }
  }
  return faites;
}

test('cycle complet : tours versés à leur date, retard couvert par la garantie, pénalité retenue en fin de cycle', () => {
  // Tour 1 : tout le monde paie en avance ; rien n'est versé avant la date du tour.
  for (const uid of ['a', 'b', 'c']) cot(1, uid, '2027-01-02');
  assert.deepEqual(avancer('2027-01-03'), []);
  const v1 = avancer('2027-01-04');
  assert.deepEqual(v1.map((a) => [a.type, a.tour, a.membre_uid, a.montant, a.frais]), [['VERSEMENT_TOUR', 1, 'a', 30_000, 300]]);

  // Tour 2 : c ne paie pas. Pendant le délai de grâce, rien ; ensuite sa garantie couvre, et le tour est versé à b.
  cot(2, 'a', '2027-01-11');
  cot(2, 'b', '2027-01-11');
  const e = etatCycle(parametresMoteur(tontine), paiements, '2027-01-11');
  assert.deepEqual(prochaineCotisation(e, 'c', '2027-01-11'), { tour: 2, date: '2027-01-11', date_limite: '2027-01-13', statut: 'A_PAYER', payable: true });
  assert.equal(prochaineCotisation(e, 'a', '2027-01-11')?.payable, true, 'le tour 3 (18/01) est payable 7 jours avant');
  assert.equal(prochaineCotisation(e, 'a', '2027-01-10')?.payable, false);
  assert.deepEqual(avancer('2027-01-13'), []);
  assert.deepEqual(avancer('2027-01-14').map((a) => [a.type, a.tour, a.membre_uid]), [['GARANTIE_MOBILISEE', 2, 'c'], ['VERSEMENT_TOUR', 2, 'b']]);

  // Tour 3 : c paie mais sa garantie est vide ; tout est payé → versement à c, puis fin du cycle.
  for (const uid of ['a', 'b', 'c']) cot(3, uid, '2027-01-18');
  const fin = avancer('2027-01-18');
  assert.deepEqual(fin.map((a) => [a.type, a.membre_uid, a.montant]), [
    ['VERSEMENT_TOUR', 'c', 30_000],
    ['RESTITUTION_GARANTIE', 'a', 10_000],
    ['RESTITUTION_GARANTIE', 'b', 10_000],
  ], 'la garantie de c a servi ; sa pénalité (500) ne peut plus être retenue');
  assert.deepEqual(avancer('2027-01-19'), [], 'rien de plus');
  assert.equal(referenceAction('ton-x', fin[0]), 'ton-x-tour-3');
});

test('fin de cycle : la pénalité d’un retard payé est retenue sur la garantie, le reste restitué', () => {
  const t = { ...tontine };
  const p: Paiement[] = ['a', 'b', 'c'].map((uid) => ({ type: 'GARANTIE_DEPOT', tour: null, membre_uid: uid, montant: 10_000, date: '2027-01-02' }));
  for (const [tour, date] of [[1, '2027-01-04'], [2, '2027-01-11'], [3, '2027-01-18']] as const) {
    for (const uid of ['a', 'b', 'c']) p.push({ type: 'COTISATION', tour, membre_uid: uid, montant: 10_000, date: uid === 'b' && tour === 2 ? '2027-01-15' : date });
    p.push({ type: 'VERSEMENT_TOUR', tour, membre_uid: ['a', 'b', 'c'][tour - 1], montant: 29_700, date });
  }
  const a1 = actionsAutomatiques(t, etatCycle(parametresMoteur(t), p, '2027-01-19'), '2027-01-19');
  assert.deepEqual(a1.map((a) => [a.type, a.membre_uid, a.montant]), [['PENALITE', 'b', 500]]);
  p.push({ type: 'PENALITE', tour: null, membre_uid: 'b', montant: 500, date: '2027-01-19' });
  const a2 = actionsAutomatiques(t, etatCycle(parametresMoteur(t), p, '2027-01-19'), '2027-01-19');
  assert.deepEqual(a2.map((a) => [a.type, a.membre_uid, a.montant]), [
    ['RESTITUTION_GARANTIE', 'a', 10_000],
    ['RESTITUTION_GARANTIE', 'b', 9_500],
    ['RESTITUTION_GARANTIE', 'c', 10_000],
  ]);
});

test('invitations par numéro : ajout sans doublon, limites, acceptation directe, refus', () => {
  const t: TontineDoc = {
    ...tontine, statut: 'RECRUTEMENT', nb_membres: 3, date_debut: null,
    membres: [{ uid: 'a', nom: 'Awa', telephone: '+242 06 111 11 11', rang: 1, statut: 'ACTIF', accepte_le: '2027-01-01' }],
    membres_uids: ['a'],
    demandes: [{ uid: 'b', nom: 'Ben', telephone: '+242 05 222 22 22', accepte_le: '2027-01-01' }],
    demandes_uids: ['b'],
  };
  const createur = '+242061111111';
  const refus = (f: () => unknown, motif: RegExp) => assert.throws(f, (e: Error) => e instanceof ErreurTontine && motif.test(e.message));

  // Ajout, puis le même numéro une seconde fois : rien de plus.
  const un = ajouterInvitation(t, '+242052222222', createur, '2027-01-02');
  assert.deepEqual(un.invitations_tel, ['+242052222222']);
  const t1 = { ...t, ...un };
  assert.deepEqual(ajouterInvitation(t1, '+242052222222', createur, '2027-01-03').invitations, [{ telephone: '+242052222222', invite_le: '2027-01-02' }]);

  // Refus : son propre numéro, un membre, une tontine commencée, trop d'invitations en attente.
  refus(() => ajouterInvitation(t1, createur, createur, '2027-01-02'), /propre numéro/);
  refus(() => ajouterInvitation(t1, '+242061111111', '+242069999999', '2027-01-02'), /déjà partie/);
  refus(() => ajouterInvitation({ ...t1, statut: 'EN_COURS' }, '+242043333333', createur, '2027-01-02'), /déjà commencé/);
  let plein: TontineDoc = t;
  for (let i = 0; i < 6; i++) plein = { ...plein, ...ajouterInvitation(plein, `+24206000000${i}`, createur, '2027-01-02') };
  refus(() => ajouterInvitation(plein, '+242060000009', createur, '2027-01-02'), /6 invitations en attente/);

  // Ben (qui avait aussi demandé avec le code) accepte : membre tout de suite, demande et invitation retirées.
  const ben = { uid: 'b', nom: 'Ben', telephone: '+242052222222' };
  const acc = accepterInvitation(t1, ben, '2027-01-04');
  assert.deepEqual(acc.membres_uids, ['a', 'b']);
  assert.deepEqual(acc.membres[1], { uid: 'b', nom: 'Ben', telephone: '+242 05 222 22 22', rang: 2, statut: 'ACTIF', accepte_le: '2027-01-04' });
  assert.deepEqual([acc.demandes_uids, acc.invitations_tel], [[], []]);
  refus(() => accepterInvitation({ ...t1, ...acc }, ben, '2027-01-04'), /n’existe plus/);
  refus(() => accepterInvitation({ ...t1, statut: 'EN_COURS' }, ben, '2027-01-04'), /déjà commencé/);
  refus(() => accepterInvitation({ ...t1, membres_uids: ['a', 'b'] }, ben, '2027-01-04'), /déjà partie/);
  refus(() => accepterInvitation({ ...t1, nb_membres: 1 }, ben, '2027-01-04'), /complète/);

  // Refus ou annulation : l'invitation disparaît.
  assert.deepEqual(retirerInvitation(t1, '+242052222222'), { invitations: [], invitations_tel: [] });
});

