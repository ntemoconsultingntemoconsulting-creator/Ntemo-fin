import { test } from 'node:test';
import assert from 'node:assert/strict';
import { age, ErreurClient, telephoneLisible, validerDossierKyc, validerInscription } from '../src/clients.ts';

const JOUR = '2026-12-05';
const inscription = (x: Record<string, unknown> = {}) => ({
  emf_id: 'emf-demo',
  nom: 'koumba',
  prenoms: 'jean-paul  marie',
  date_naissance: '1990-04-12',
  ville: 'Brazzaville',
  acceptations: { CGU: 'cgu-v1', CONFIDENTIALITE: 'conf-v1' },
  ...x,
});

test('inscription : nom en majuscules, prénoms normalisés, niveau et champs facultatifs', () => {
  const v = validerInscription(inscription({ quartier: ' ', sexe: 'F', code_parrainage: 'grac10' }), JOUR);
  assert.equal(v.nom, 'KOUMBA');
  assert.equal(v.prenoms, 'Jean-Paul Marie');
  assert.equal(v.quartier, null);
  assert.equal(v.sexe, 'F');
  assert.equal(v.langue, 'fr');
  assert.equal(v.code_parrainage, 'GRAC10');
});

test('inscription : majorité, dates, sexe et acceptations obligatoires', () => {
  assert.throws(() => validerInscription(inscription({ date_naissance: '2009-12-06' }), JOUR), /18 ans/);
  assert.doesNotThrow(() => validerInscription(inscription({ date_naissance: '2008-12-05' }), JOUR));
  assert.throws(() => validerInscription(inscription({ date_naissance: '1990-02-30' }), JOUR), ErreurClient);
  assert.throws(() => validerInscription(inscription({ date_naissance: '2027-01-01' }), JOUR), /futur/);
  assert.throws(() => validerInscription(inscription({ sexe: 'X' }), JOUR), /Sexe/);
  assert.throws(() => validerInscription(inscription({ acceptations: { CGU: 'cgu-v1' } }), JOUR), /accepter/);
  assert.throws(() => validerInscription(inscription({ nom: '  ' }), JOUR), /Nom obligatoire/);
  assert.throws(() => validerInscription(inscription({ code_parrainage: 'a b' }), JOUR), /parrainage/);
});

test('âge en années révolues et téléphone lisible', () => {
  assert.equal(age('1990-12-06', JOUR), 35);
  assert.equal(age('1990-12-05', JOUR), 36);
  assert.equal(telephoneLisible('+242061234567'), '+242 06 123 45 67');
  assert.equal(telephoneLisible('+33612345678'), '+33612345678');
});

const ctx = { uid: 'u1', emfId: 'emf-demo', niveauActuel: 1, jour: JOUR };
const chemin = (f: string) => `kyc/emf-demo/u1/dossier-abc123/${f}`;
const dossier = (x: Record<string, unknown> = {}) => ({
  dossier_id: 'dossier-abc123',
  niveau_demande: 2,
  type_piece: 'CNI',
  numero_piece: 'cg-1990-0001',
  date_delivrance: '2022-01-10',
  date_expiration: '2032-01-09',
  documents: [
    { type: 'PIECE_RECTO', chemin: chemin('recto.jpg') },
    { type: 'PIECE_VERSO', chemin: chemin('verso.jpg') },
    { type: 'SELFIE', chemin: chemin('selfie.jpg') },
  ],
  ...x,
});

test('dossier KYC : complet et valide', () => {
  const v = validerDossierKyc(dossier(), ctx);
  assert.equal(v.numero_piece, 'CG-1990-0001');
  assert.equal(v.documents.length, 3);
});

test('dossier KYC : photos requises selon la pièce et le niveau', () => {
  const sansVerso = dossier({ documents: dossier().documents.filter((d) => d.type !== 'PIECE_VERSO') });
  assert.throws(() => validerDossierKyc(sansVerso, ctx), /verso/);
  assert.doesNotThrow(() => validerDossierKyc({ ...sansVerso, type_piece: 'PASSEPORT' }, ctx));
  assert.throws(() => validerDossierKyc(dossier({ niveau_demande: 3 }), ctx), /justificatif de domicile/);
});

test('dossier KYC : pièce expirée, dates incohérentes, niveau déjà atteint', () => {
  assert.throws(() => validerDossierKyc(dossier({ date_expiration: '2026-12-04' }), ctx), /expirée/);
  assert.throws(() => validerDossierKyc(dossier({ date_delivrance: '2033-01-01' }), ctx), /futur/);
  assert.throws(() => validerDossierKyc(dossier(), { ...ctx, niveauActuel: 2 }), /déjà vérifiée/);
  assert.throws(() => validerDossierKyc(dossier({ niveau_demande: 1 }), ctx), /Niveau/);
});

test('dossier KYC : les photos doivent être dans le dossier du client, sans doublon', () => {
  const autre = dossier({ documents: [...dossier().documents.slice(1), { type: 'PIECE_RECTO', chemin: 'kyc/emf-demo/AUTRE/dossier-abc123/recto.jpg' }] });
  assert.throws(() => validerDossierKyc(autre, ctx), /Emplacement/);
  const remonte = dossier({ documents: [...dossier().documents.slice(1), { type: 'PIECE_RECTO', chemin: chemin('../../x.jpg') }] });
  assert.throws(() => validerDossierKyc(remonte, ctx), /Emplacement/);
  const double = dossier({ documents: [...dossier().documents, { type: 'SELFIE', chemin: chemin('selfie2.jpg') }] });
  assert.throws(() => validerDossierKyc(double, ctx), /deux fois/);
  assert.throws(() => validerDossierKyc(dossier({ dossier_id: '../x' }), ctx), /Identifiant/);
});
