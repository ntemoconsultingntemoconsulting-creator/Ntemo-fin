import assert from 'node:assert/strict';
import { test } from 'node:test';
import { SANS_ETABLISSEMENT, chiffresUtilisateurs, filtrerUtilisateurs, trierUtilisateurs, type LigneUtilisateur } from './utilisateursFiltres.ts';

const u = (x: Partial<LigneUtilisateur>): LigneUtilisateur => ({
  uid: 'u',
  nom: 'Mabiala',
  prenoms: 'Zoé',
  telephone: '+242 06 812 34 56',
  email: null,
  emf_id: 'MUCODEC',
  niveau_kyc: 1,
  statut: 'EN_INSCRIPTION',
  fournisseur: 'TELEPHONE',
  telephone_confirme: false,
  compte_numero: null,
  ville: null,
  parrainage: null,
  inscrit_le: '2026-12-01',
  supprime_le: null,
  ...x,
});

const lignes = [
  u({ uid: 'a' }),
  u({ uid: 'b', prenoms: 'Yan', nom: 'Okemba', telephone: '+242 05 900 00 01', emf_id: null, inscrit_le: '2026-12-20' }),
  u({ uid: 'c', prenoms: 'Paul', nom: 'Ngoma', niveau_kyc: 2, statut: 'ACTIF', compte_numero: 'EP-001', inscrit_le: null }),
  u({ uid: 'd', prenoms: 'Ange', nom: 'Itoua', niveau_kyc: 2, statut: 'CLOTURE', supprime_le: '2026-12-30' }),
];
const tous = { recherche: '', statut: '', emf: '', niveau: '' };
const uids = (l: LigneUtilisateur[]) => l.map((x) => x.uid);

test('recherche sans accents, par numéro ou par numéro de compte', () => {
  assert.deepEqual(uids(filtrerUtilisateurs(lignes, { ...tous, recherche: 'zoe' })), ['a']);
  assert.deepEqual(uids(filtrerUtilisateurs(lignes, { ...tous, recherche: '05 900' })), ['b']);
  assert.deepEqual(uids(filtrerUtilisateurs(lignes, { ...tous, recherche: 'ep-001' })), ['c']);
  // Deux chiffres ne suffisent pas à chercher un numéro (tout le monde a « 06 » ou « 05 »).
  assert.deepEqual(uids(filtrerUtilisateurs(lignes, { ...tous, recherche: '06' })), []);
});

test('filtres statut, établissement (dont « sans établissement ») et niveau', () => {
  assert.deepEqual(uids(filtrerUtilisateurs(lignes, { ...tous, statut: 'CLOTURE' })), ['d']);
  assert.deepEqual(uids(filtrerUtilisateurs(lignes, { ...tous, emf: SANS_ETABLISSEMENT })), ['b']);
  assert.deepEqual(uids(filtrerUtilisateurs(lignes, { ...tous, emf: 'MUCODEC', niveau: '2' })), ['c', 'd']);
});

test('tri : plus récents d’abord, sans date en dernier', () => {
  assert.deepEqual(uids(trierUtilisateurs(lignes)), ['b', 'd', 'a', 'c']);
});

test('chiffres : les comptes supprimés ne comptent pas comme vérifiés', () => {
  const c = chiffresUtilisateurs(lignes);
  assert.equal(c.total, 4);
  assert.equal(c.verifies, 1);
  assert.equal(c.enInscription, 2);
  assert.equal(c.supprimes, 1);
  assert.equal(c.sansEtablissement, 1);
  assert.deepEqual(c.parEmf, { MUCODEC: 3 });
});
