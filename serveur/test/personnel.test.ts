import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { AccesRefuse, exigerSuperAdmin, type Jeton } from '../src/acces.ts';
import {
  ErreurPersonnel,
  validerAffectation,
  validerCreationPersonnel,
  validerModificationPersonnel,
  verifierDesactivationPersonnel,
} from '../src/personnel.ts';

const jeton = (roles: string[], emf_id: string | null = null, uid = 'u-super'): Jeton => ({ uid, roles, emf_id });

describe('Gestion du personnel (règles et accès)', () => {
  it('réserve la gestion du personnel au SUPER_ADMIN', () => {
    assert.doesNotThrow(() => exigerSuperAdmin(jeton(['SUPER_ADMIN'])));
    for (const r of [['ADMIN_NTEMO'], ['GESTIONNAIRE_EMF'], ['AUDITEUR'], []]) {
      assert.throws(() => exigerSuperAdmin(jeton(r, r[0]?.endsWith('EMF') ? 'emf-demo' : null)), AccesRefuse);
    }
  });

  it('valide une création NTÊMO, EMF et Auditeur', () => {
    const n = validerCreationPersonnel({
      email: '  Alice@Ntemo.CG ',
      prenoms: 'Alice',
      nom: 'MBEMBA',
      fonction: 'Support niveau 1',
      roles: ['SUPPORT_NTEMO'],
    });
    assert.equal(n.email, 'alice@ntemo.cg');
    assert.equal(n.organisation, 'NTEMO');
    assert.equal(n.emf_id, null);

    const e = validerCreationPersonnel({
      email: 'gest@emf.cg',
      prenoms: 'Grâce',
      nom: 'LOEMBA',
      roles: ['GESTIONNAIRE_EMF', 'VALIDEUR_EMF', 'GESTIONNAIRE_EMF'],
      emf_id: 'emf-demo',
    });
    assert.deepEqual(e.roles, ['GESTIONNAIRE_EMF', 'VALIDEUR_EMF']);
    assert.equal(e.organisation, 'EMF');
    assert.equal(e.emf_id, 'emf-demo');

    const a = validerCreationPersonnel({
      email: 'audit@externe.cg',
      prenoms: 'Paul',
      nom: 'AUDIT',
      roles: ['AUDITEUR'],
    });
    assert.equal(a.organisation, 'EXTERNE');
    assert.equal(a.emf_id, null);
  });

  it('refuse le cumul de familles de rôles et les rattachements incohérents', () => {
    assert.throws(() => validerAffectation(['ADMIN_NTEMO', 'GESTIONNAIRE_EMF'], 'emf-demo'), ErreurPersonnel);
    assert.throws(() => validerAffectation(['AUDITEUR', 'ADMIN_NTEMO'], null), ErreurPersonnel);
    assert.throws(() => validerAffectation(['GESTIONNAIRE_EMF'], null), ErreurPersonnel);
    assert.throws(() => validerAffectation(['ADMIN_NTEMO'], 'emf-demo'), ErreurPersonnel);
    assert.throws(() => validerAffectation(['INCONNU'], null), ErreurPersonnel);
    assert.throws(() => validerAffectation([], null), ErreurPersonnel);
  });

  it('empêche un super admin de se retirer son propre rôle ou de se désactiver', () => {
    assert.throws(
      () =>
        validerModificationPersonnel(
          { prenoms: 'Sophie', nom: 'SUPER', roles: ['ADMIN_NTEMO'], emf_id: null },
          { acteurUid: 'u1', cibleUid: 'u1' },
        ),
      ErreurPersonnel,
    );
    assert.doesNotThrow(() =>
      validerModificationPersonnel(
        { prenoms: 'Sophie', nom: 'SUPER', roles: ['SUPER_ADMIN', 'ADMIN_NTEMO'], emf_id: null },
        { acteurUid: 'u1', cibleUid: 'u1' },
      ),
    );
    assert.throws(() => verifierDesactivationPersonnel('u1', 'u1'), ErreurPersonnel);
    assert.doesNotThrow(() => verifierDesactivationPersonnel('u1', 'u2'));
  });
});

