import { test } from 'node:test';
import assert from 'node:assert/strict';
import { etatCycle, type Paiement } from '../src/moteurTontine.ts';
import { parametresMoteur, type TontineDoc } from '../src/tontineClient.ts';
import {
  cleNotification, dateLisible, moisLisible, notificationReleve, notificationCoffre, notificationCollecte, notificationReclamation, notificationSecurite, typeNotificationReclamation, notificationTontine, nouveauxInvites, rappelsCotisation,
  type TypeCollecte, type TypeSecurite, type TypeTontine,
} from '../src/notifications.ts';

// 3 membres, 10 000 par semaine à partir du lundi 04/01/2027, 2 jours de grâce.
const tontine: TontineDoc = {
  emf_id: 'emf-a', nom: 'T', description: null, createur_uid: 'a', createur_nom: 'A', montant_cotisation: 10_000, frequence: 'HEBDOMADAIRE',
  nb_membres: 3, date_debut: '2027-01-04', mode_ordre: 'FIXE', graine_tirage: null, montant_garantie: 10_000, taux_commission: 1,
  penalite_retard: 500, delai_grace_jours: 2, nb_retards_avant_exclusion: 3, code_invitation: 'ABCDEFGH', reference_creation: 'r', statut: 'EN_COURS',
  membres: ['a', 'b', 'c'].map((uid, i) => ({ uid, nom: uid, telephone: null, rang: i + 1, statut: 'ACTIF' as const, accepte_le: '2027-01-01' })),
  membres_uids: ['a', 'b', 'c'], demandes: [], demandes_uids: [],
};
const garanties: Paiement[] = ['a', 'b', 'c'].map((uid) => ({ type: 'GARANTIE_DEPOT', tour: null, membre_uid: uid, montant: 10_000, date: '2027-01-02' }));
const etat = (paiements: Paiement[], jour: string) => etatCycle(parametresMoteur(tontine), paiements, jour);

test('rappels : la veille du tour pour qui n’a pas cotisé, puis le dernier jour de grâce', () => {
  // Veille du tour 1 : a a déjà payé, b et c reçoivent un rappel.
  const payeA: Paiement[] = [...garanties, { type: 'COTISATION', tour: 1, membre_uid: 'a', montant: 10_000, date: '2027-01-02' }];
  const veille = rappelsCotisation(etat(payeA, '2027-01-03'), ['a', 'b', 'c'], '2027-01-03');
  assert.deepEqual(veille.map((r) => [r.uid, r.type, r.cotisation.tour]), [['b', 'COTISATION_RAPPEL', 1], ['c', 'COTISATION_RAPPEL', 1]]);
  // Pendant le délai de grâce (04 → 06/01), rien avant le dernier jour.
  assert.deepEqual(rappelsCotisation(etat(payeA, '2027-01-05'), ['a', 'b', 'c'], '2027-01-05'), []);
  const dernier = rappelsCotisation(etat(payeA, '2027-01-06'), ['a', 'b', 'c'], '2027-01-06');
  assert.deepEqual(dernier.map((r) => [r.uid, r.type]), [['b', 'COTISATION_DERNIER_JOUR'], ['c', 'COTISATION_DERNIER_JOUR']]);
  // Deux jours avant : pas encore de rappel.
  assert.deepEqual(rappelsCotisation(etat(garanties, '2027-01-02'), ['a', 'b', 'c'], '2027-01-02'), []);
});

test('textes : sans montant, avec la tontine et l’écran à ouvrir', () => {
  const types: TypeTontine[] = [
    'TONTINE_INVITATION', 'TONTINE_INVITATION_ACCEPTEE', 'TONTINE_DEMANDE', 'TONTINE_DEMANDE_ACCEPTEE', 'TONTINE_DEMANDE_REFUSEE', 'TONTINE_DEMARREE',
    'TONTINE_ANNULEE', 'COTISATION_RAPPEL', 'COTISATION_DERNIER_JOUR', 'GARANTIE_MOBILISEE', 'CAGNOTTE_VERSEE',
    'COTISATION_PRELEVEMENT_DEMAIN', 'COTISATION_PRELEVEE', 'COTISATION_PRELEVEMENT_ECHEC', 'TONTINE_RETARD_AVERTISSEMENT',
    'TONTINE_EXCLUSION_PROPOSEE', 'TONTINE_EXCLU', 'TONTINE_MEMBRE_EXCLU', 'TONTINE_CAS_EMF', 'TONTINE_CAS_EMF_CREATEUR',
  ];
  for (const type of types) {
    const n = notificationTontine(type, { tontineId: 'ton-1', tontine: 'Amis', qui: 'Paul NGOMA', tour: 2, date: '2027-01-04' });
    assert.ok(n.titre && n.corps.includes('« Amis »'), type);
    assert.ok(!/FCFA|\d{3} \d{3}/.test(n.corps), `${type} : pas de montant sur l’écran verrouillé`);
    assert.ok(!n.corps.includes('undefined'), type);
    assert.deepEqual(n.lien, { ecran: type === 'TONTINE_INVITATION' ? 'INVITATION' : 'TONTINE', id: 'ton-1' });
  }
  assert.equal(notificationTontine('TONTINE_INVITATION', { tontineId: 'x', tontine: 'Amis', qui: 'Paul NGOMA' }).corps,
    'Paul NGOMA vous invite à rejoindre « Amis ». Lisez le règlement avant de répondre.');
  assert.match(notificationTontine('TONTINE_DEMARREE', { tontineId: 'x', tontine: 'Amis', date: '2027-01-04' }).corps, /04\/01\/2027/);
  assert.equal(dateLisible('2026-12-24'), '24/12/2026');
});

test('clé stable (une seule notification par événement) et nouveaux invités', () => {
  assert.equal(cleNotification('COTISATION_RAPPEL', 'ton-1', 2, 'u1'), cleNotification('COTISATION_RAPPEL', 'ton-1', 2, 'u1'));
  assert.notEqual(cleNotification('COTISATION_RAPPEL', 'ton-1', 2, 'u1'), cleNotification('COTISATION_RAPPEL', 'ton-1', 3, 'u1'));
  assert.deepEqual(nouveauxInvites(['+242061'], ['+242061', '+242052']), ['+242052']);
  assert.deepEqual(nouveauxInvites(undefined, ['+242061']), ['+242061']);
  assert.deepEqual(nouveauxInvites(['+242061'], []), []);
});

test('collectes : textes sans montant, contribution anonyme sans nom, lien vers la collecte', () => {
  const types: TypeCollecte[] = [
    'COLLECTE_VALIDATEUR', 'COLLECTE_CONTRIBUTION', 'COLLECTE_RETRAIT_A_APPROUVER', 'COLLECTE_RETRAIT_TRANSMIS', 'COLLECTE_RETRAIT_PAYE',
    'COLLECTE_RETRAIT_REFUSE', 'COLLECTE_CLOSE',
  ];
  for (const type of types) {
    const n = notificationCollecte(type, { collecteId: 'col-1', collecte: 'Mariage', qui: 'Awa MAMPOUYA' });
    assert.ok(n.titre && n.corps.includes('« Mariage »'), type);
    assert.ok(!/FCFA|\d{3} \d{3}|undefined/.test(n.corps), type);
    assert.deepEqual(n.lien, { ecran: 'COLLECTE', id: 'col-1' });
  }
  assert.equal(notificationCollecte('COLLECTE_CONTRIBUTION', { collecteId: 'c', collecte: 'Mariage' }).corps, 'Une contribution anonyme est arrivée sur « Mariage ».');
  assert.match(notificationCollecte('COLLECTE_RETRAIT_REFUSE', { collecteId: 'c', collecte: 'Mariage' }).corps, /par votre établissement/);
  assert.match(notificationCollecte('COLLECTE_RETRAIT_REFUSE', { collecteId: 'c', collecte: 'Mariage', qui: 'Paul' }).corps, /par Paul/);
});

test('sécurité : chaque alerte dit quoi faire, avec ou sans nom d’appareil', () => {
  const types: TypeSecurite[] = [
    'SECURITE_NOUVEL_APPAREIL', 'SECURITE_COMPTE_BLOQUE', 'SECURITE_CONNEXION_SUSPENDUE', 'SECURITE_PIN_CHANGE', 'SECURITE_MOT_DE_PASSE_CHANGE', 'SECURITE_DEBLOQUE',
  ];
  for (const type of types) {
    for (const appareil of ['Pixel 8', null]) {
      const n = notificationSecurite(type, { appareil });
      assert.ok(n.titre && n.corps && !n.corps.includes('undefined') && !n.corps.includes('null'), `${type} ${appareil}`);
      assert.deepEqual(n.lien, { ecran: 'SECURITE', id: '' });
    }
  }
  assert.match(notificationSecurite('SECURITE_NOUVEL_APPAREIL', { appareil: 'Pixel 8' }).corps, /^« Pixel 8 » vient de se connecter/);
  assert.match(notificationSecurite('SECURITE_NOUVEL_APPAREIL').corps, /^Un appareil vient de se connecter/);
  assert.match(notificationSecurite('SECURITE_PIN_CHANGE').corps, /prévenez tout de suite votre agence/);
});

test('réclamations : le client est prévenu des seuls messages publics du support', () => {
  const m = (auteur_type: string, visibilite: string, evenement: string | null = null) => typeNotificationReclamation({ auteur_type, visibilite, evenement });
  assert.equal(m('SUPPORT', 'PUBLIC'), 'RECLAMATION_REPONSE');
  assert.equal(m('SUPPORT', 'PUBLIC', 'CREATION'), 'RECLAMATION_ENREGISTREE');
  assert.equal(m('SUPPORT', 'PUBLIC', 'ATTENTE_CLIENT'), 'RECLAMATION_ATTENTE_CLIENT');
  assert.equal(m('SUPPORT', 'PUBLIC', 'RESOUDRE'), 'RECLAMATION_RESOLUE');
  assert.equal(m('SUPPORT', 'PUBLIC', 'REJETER'), 'RECLAMATION_REJETEE');
  assert.equal(m('SUPPORT', 'PUBLIC', 'PRENDRE_EN_CHARGE'), 'RECLAMATION_REPONSE');
  // Rien pour : une note interne, l'escalade (interne), la réponse de l'EMF, la clôture, le client lui-même.
  assert.equal(m('SUPPORT', 'EQUIPE'), null);
  assert.equal(m('SUPPORT', 'EQUIPE', 'ESCALADER'), null);
  assert.equal(m('EMF', 'EQUIPE', 'REPONSE_EMF'), null);
  assert.equal(m('SUPPORT', 'PUBLIC', 'CLOTURER'), null);
  assert.equal(m('CLIENT', 'PUBLIC'), null);
  for (const type of ['RECLAMATION_ENREGISTREE', 'RECLAMATION_REPONSE', 'RECLAMATION_ATTENTE_CLIENT', 'RECLAMATION_RESOLUE', 'RECLAMATION_REJETEE'] as const) {
    const n = notificationReclamation(type, { reclamationId: 'r1', numero: 'REC-20270102-AB12' });
    assert.match(n.corps, /REC-20270102-AB12/);
    assert.doesNotMatch(`${n.titre} ${n.corps}`, /\d[\d\s]*FCFA/);
    assert.deepEqual(n.lien, { ecran: 'RECLAMATION', id: 'r1' });
  }
});

test('notifications : versement programmé vers un coffre, sans montant', () => {
  for (const type of [
    'COFFRE_VERSEMENT_DEMAIN', 'COFFRE_VERSEMENT_EFFECTUE', 'COFFRE_VERSEMENT_ECHEC', 'COFFRE_VERSEMENT_SUSPENDU', 'COFFRE_PARTICIPANT_ARRIVE', 'COFFRE_PARTICIPANT_VERSE',
    'COFFRE_PARTICIPANT_PARTI', 'COFFRE_PARTAGE_RETIRE', 'COFFRE_PARTAGE_FERME', 'COFFRE_INTERETS_VERSES',
  ] as const) {
    const n = notificationCoffre(type, { coffreId: 'k1', coffre: 'Rentrée', soldeInsuffisant: true, qui: 'Awa M.' });
    assert.deepEqual(n.lien, { ecran: 'COFFRE', id: 'k1' });
    assert.match(n.corps, /« Rentrée »/);
    assert.doesNotMatch(n.corps, /\d/);
  }
  assert.match(notificationCoffre('COFFRE_VERSEMENT_ECHEC', { coffreId: 'k1', coffre: 'X', soldeInsuffisant: true }).corps, /épargne ne suffisait pas/);
  assert.match(notificationCoffre('COFFRE_VERSEMENT_ECHEC', { coffreId: 'k1', coffre: 'X' }).corps, /compte ne permettait pas/);
});

test('notification du relevé mensuel : le mois en toutes lettres, sans montant', () => {
  assert.equal(moisLisible('2026-12'), 'de décembre 2026');
  assert.equal(moisLisible('2027-04'), 'd’avril 2027');
  assert.equal(moisLisible('2027-08'), 'd’août 2027');
  const n = notificationReleve('2027-01');
  assert.equal(n.type, 'RELEVE_DISPONIBLE');
  assert.match(n.corps, /relevé de janvier 2027/);
  assert.deepEqual(n.lien, { ecran: 'RELEVE', id: '2027-01' });
  assert.doesNotMatch(n.corps, /FCFA/);
});
