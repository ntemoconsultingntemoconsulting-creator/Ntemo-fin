import { test } from 'node:test';
import assert from 'node:assert/strict';
import { notificationDecisionKyc, notificationRappelKyc, rappelKycDu, refusDefinitif } from '../src/rappelsKyc.ts';

const base = {
  statut: 'A_COMPLETER',
  motif: 'Merci de reprendre la photo du recto (floue ou coupée)',
  revuLe: '2027-01-10',
  aujourdhui: '2027-01-10',
  dossierPlusRecent: false,
  niveauActuel: 0,
  niveauDemande: 2,
  statutClient: 'EN_INSCRIPTION',
};

test('rappels KYC : 3 jours puis 7 jours après la décision, pas avant, pas après 30 jours', () => {
  assert.equal(rappelKycDu({ ...base, aujourdhui: '2027-01-12' }), null);
  assert.equal(rappelKycDu({ ...base, aujourdhui: '2027-01-13' }), 1);
  assert.equal(rappelKycDu({ ...base, aujourdhui: '2027-01-16' }), 1);
  assert.equal(rappelKycDu({ ...base, aujourdhui: '2027-01-17' }), 2);
  assert.equal(rappelKycDu({ ...base, aujourdhui: '2027-02-09' }), 2, 'le 2e rappel a sa clé : il ne repart pas');
  assert.equal(rappelKycDu({ ...base, aujourdhui: '2027-02-10' }), null);
});

test('rappels KYC : rien si le client a renvoyé un dossier, a son niveau, ou si le refus est définitif', () => {
  const j7 = { ...base, aujourdhui: '2027-01-17' };
  assert.equal(rappelKycDu({ ...j7, dossierPlusRecent: true }), null);
  assert.equal(rappelKycDu({ ...j7, niveauActuel: 2 }), null);
  assert.equal(rappelKycDu({ ...j7, statut: 'SOUMIS' }), null);
  assert.equal(rappelKycDu({ ...j7, statut: 'VALIDE' }), null);
  assert.equal(rappelKycDu({ ...j7, statutClient: 'CLOTURE' }), null);
  assert.equal(rappelKycDu({ ...j7, statut: 'REFUSE', motif: 'Pièce illisible ou incomplète' }), 2, 'refus corrigible : relancé');
  assert.equal(rappelKycDu({ ...j7, statut: 'REFUSE', motif: 'Client mineur' }), null);
  assert.equal(rappelKycDu({ ...j7, statut: 'REFUSE', motif: 'Suspicion de fraude ou de document falsifié' }), null);
  assert.equal(refusDefinitif('Compte supprimé par le client'), true);
  assert.equal(refusDefinitif('Pièce expirée'), false);
});

test('notifications KYC : décision avec le motif, lien vers la vérification d’identité', () => {
  const a = notificationDecisionKyc({ dossierId: 'd1', decision: 'A_COMPLETER', motif: 'Merci d’ajouter le verso de la pièce', niveau: 2 });
  assert.equal(a.type, 'KYC_A_COMPLETER');
  assert.match(a.corps, /Merci d’ajouter le verso de la pièce/);
  assert.match(a.corps, /vraies pièces/);
  assert.deepEqual(a.lien, { ecran: 'IDENTITE', id: 'd1' });

  const r = notificationDecisionKyc({ dossierId: 'd1', decision: 'REFUSE', motif: 'Pièce expirée', niveau: 2 });
  assert.match(r.corps, /nouveau dossier/);
  const f = notificationDecisionKyc({ dossierId: 'd1', decision: 'REFUSE', motif: 'Suspicion de fraude ou de document falsifié', niveau: 2 });
  assert.doesNotMatch(f.corps, /nouveau dossier/);
  assert.match(f.corps, /contactez votre établissement/);

  assert.match(notificationDecisionKyc({ dossierId: 'd1', decision: 'VALIDE', motif: null, niveau: 2 }).corps, /compte d’épargne est ouvert/);
  assert.match(notificationDecisionKyc({ dossierId: 'd1', decision: 'VALIDE', motif: null, niveau: 3 }).corps, /plafonds/);

  // Motif très long : coupé.
  const long = notificationDecisionKyc({ dossierId: 'd1', decision: 'A_COMPLETER', motif: 'x'.repeat(500), niveau: 2 });
  assert.ok(long.corps.length < 260);

  const r1 = notificationRappelKyc({ dossierId: 'd1', motif: 'Pièce illisible', etape: 1 });
  const r2 = notificationRappelKyc({ dossierId: 'd1', motif: 'Pièce illisible', etape: 2 });
  assert.equal(r1.type, 'KYC_RAPPEL');
  assert.doesNotMatch(r1.titre, /Dernier/);
  assert.match(r2.titre, /Dernier rappel/);
  assert.match(r2.corps, /\(Pièce illisible\)/);
});
