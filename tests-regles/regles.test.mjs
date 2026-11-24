/**
 * Tests des règles Firestore (../firestore.rules) dans l'émulateur local.
 * Lancer : cd tests-regles && npm test
 */
import { readFileSync } from 'node:fs';
import { after, before, beforeEach, describe, test } from 'node:test';
import { assertFails, assertSucceeds, initializeTestEnvironment } from '@firebase/rules-unit-testing';
import { collection, doc, getDoc, serverTimestamp, setDoc, updateDoc, writeBatch } from 'firebase/firestore';

let env;

const SUPER_ADMIN = { uid: 'super', claims: { roles: ['SUPER_ADMIN'], emf_id: null } };
const ADMIN = { uid: 'admin', claims: { roles: ['ADMIN_NTEMO'], emf_id: null } };
const SUPPORT = { uid: 'support', claims: { roles: ['SUPPORT_NTEMO'], emf_id: null } };
const GESTIONNAIRE_A = { uid: 'gest-a', claims: { roles: ['GESTIONNAIRE_EMF'], emf_id: 'emf-a' } };
const AUDITEUR = { uid: 'audit', claims: { roles: ['AUDITEUR'], emf_id: null } };

const db = (u) => (u ? env.authenticatedContext(u.uid, u.claims).firestore() : env.unauthenticatedContext().firestore());

const PARAMETRES = {
  seuil_retrait_double_validation: 500000,
  delai_retrait_anticipe_jours: 7,
  frais_retrait_anticipe_pct: 2,
  heure_cloture_journee: '18:00',
};

function ficheEmf(code, u, extra = {}) {
  return {
    code,
    raison_sociale: `Établissement ${code}`,
    sigle: code.toUpperCase(),
    numero_agrement_cobac: `COBAC-${code}`,
    ville: 'Brazzaville',
    adresse: null,
    telephone: null,
    email: null,
    statut: 'EN_ONBOARDING',
    parametres: PARAMETRES,
    created_at: serverTimestamp(),
    created_by: u.uid,
    updated_at: serverTimestamp(),
    updated_by: u.uid,
    ...extra,
  };
}

/** Écrit une donnée avec son entrée de journal, dans un même lot — comme le fait l'application. */
function ecrireAvecAudit(firestore, u, chemin, donnees, { objetId, objetType = 'EMF', acteur = u.uid, avecAudit = true } = {}) {
  const lot = writeBatch(firestore);
  const audit = doc(collection(firestore, 'journal_audit'));
  if (avecAudit) {
    lot.set(audit, {
      horodatage: serverTimestamp(),
      acteur_type: 'PERSONNEL',
      acteur_id: acteur,
      action: 'TEST',
      objet_type: objetType,
      objet_id: objetId,
    });
  }
  lot.set(doc(firestore, chemin), { ...donnees, audit_id: audit.id });
  return lot.commit();
}

/** Crée un EMF sans passer par les règles (données de départ). */
async function seedEmf(code) {
  await env.withSecurityRulesDisabled(async (ctx) => {
    await setDoc(doc(ctx.firestore(), 'emf', code), { ...ficheEmf(code, SUPER_ADMIN), audit_id: 'seed' });
  });
}

before(async () => {
  env = await initializeTestEnvironment({
    projectId: 'demo-ntemo',
    firestore: { rules: readFileSync(new URL('../firestore.rules', import.meta.url), 'utf8') },
  });
});
after(() => env.cleanup());
beforeEach(() => env.clearFirestore());

describe('Création et modification d’un EMF', () => {
  test('un admin NTÊMO crée un EMF avec son entrée de journal', async () => {
    await assertSucceeds(ecrireAvecAudit(db(ADMIN), ADMIN, 'emf/emf-a', ficheEmf('emf-a', ADMIN), { objetId: 'emf-a' }));
  });

  test('refusé sans entrée de journal', async () => {
    await assertFails(
      ecrireAvecAudit(db(ADMIN), ADMIN, 'emf/emf-a', ficheEmf('emf-a', ADMIN), { objetId: 'emf-a', avecAudit: false }),
    );
  });

  test('refusé si le journal vise un autre EMF', async () => {
    await assertFails(ecrireAvecAudit(db(ADMIN), ADMIN, 'emf/emf-a', ficheEmf('emf-a', ADMIN), { objetId: 'emf-b' }));
  });

  test('refusé si le journal est signé par quelqu’un d’autre', async () => {
    await assertFails(
      ecrireAvecAudit(db(ADMIN), ADMIN, 'emf/emf-a', ficheEmf('emf-a', ADMIN), { objetId: 'emf-a', acteur: 'super' }),
    );
  });

  test('refusé pour le support NTÊMO (lecture seule)', async () => {
    await assertFails(ecrireAvecAudit(db(SUPPORT), SUPPORT, 'emf/emf-a', ficheEmf('emf-a', SUPPORT), { objetId: 'emf-a' }));
  });

  test('refusé pour un gestionnaire EMF, même sur son propre EMF', async () => {
    await seedEmf('emf-a');
    await assertFails(
      ecrireAvecAudit(db(GESTIONNAIRE_A), GESTIONNAIRE_A, 'emf/emf-a', ficheEmf('emf-a', GESTIONNAIRE_A), { objetId: 'emf-a' }),
    );
  });

  test('impossible d’écraser un EMF existant en le « recréant »', async () => {
    await seedEmf('emf-a');
    await assertFails(ecrireAvecAudit(db(ADMIN), ADMIN, 'emf/emf-a', ficheEmf('emf-a', ADMIN), { objetId: 'emf-a' }));
  });

  test('refusé si le code ne correspond pas à l’identifiant', async () => {
    await assertFails(
      ecrireAvecAudit(db(ADMIN), ADMIN, 'emf/emf-a', ficheEmf('emf-a', ADMIN, { code: 'autre' }), { objetId: 'emf-a' }),
    );
  });

  test('refusé avec un statut inconnu ou une heure de clôture invalide', async () => {
    await assertFails(
      ecrireAvecAudit(db(ADMIN), ADMIN, 'emf/emf-a', ficheEmf('emf-a', ADMIN, { statut: 'SUPPRIME' }), { objetId: 'emf-a' }),
    );
    await assertFails(
      ecrireAvecAudit(
        db(ADMIN),
        ADMIN,
        'emf/emf-a',
        ficheEmf('emf-a', ADMIN, { parametres: { ...PARAMETRES, heure_cloture_journee: '25:00' } }),
        { objetId: 'emf-a' },
      ),
    );
  });

  test('refusé avec un champ non prévu', async () => {
    await assertFails(
      ecrireAvecAudit(db(ADMIN), ADMIN, 'emf/emf-a', ficheEmf('emf-a', ADMIN, { solde: 1000 }), { objetId: 'emf-a' }),
    );
  });

  test('modification acceptée avec une nouvelle entrée de journal', async () => {
    await seedEmf('emf-a');
    let existant;
    await env.withSecurityRulesDisabled(async (c) => {
      existant = (await getDoc(doc(c.firestore(), 'emf/emf-a'))).data();
    });
    await assertSucceeds(
      ecrireAvecAudit(
        db(ADMIN),
        ADMIN,
        'emf/emf-a',
        { ...existant, statut: 'ACTIF', updated_at: serverTimestamp(), updated_by: ADMIN.uid },
        { objetId: 'emf-a' },
      ),
    );
  });

  test('suppression toujours refusée', async () => {
    await seedEmf('emf-a');
    const fs = db(SUPER_ADMIN);
    const lot = writeBatch(fs);
    lot.delete(doc(fs, 'emf/emf-a'));
    await assertFails(lot.commit());
  });
});

describe('Lecture et cloisonnement', () => {
  test('un gestionnaire lit son EMF mais pas celui d’un autre', async () => {
    await seedEmf('emf-a');
    await seedEmf('emf-b');
    await assertSucceeds(getDoc(doc(db(GESTIONNAIRE_A), 'emf/emf-a')));
    await assertFails(getDoc(doc(db(GESTIONNAIRE_A), 'emf/emf-b')));
  });

  test('le personnel NTÊMO et les auditeurs lisent les EMF', async () => {
    await seedEmf('emf-a');
    await assertSucceeds(getDoc(doc(db(SUPPORT), 'emf/emf-a')));
    await assertSucceeds(getDoc(doc(db(AUDITEUR), 'emf/emf-a')));
  });

  test('un visiteur non connecté ne lit rien', async () => {
    await seedEmf('emf-a');
    await assertFails(getDoc(doc(db(null), 'emf/emf-a')));
  });
});

describe('Plafonds KYC', () => {
  const plafond = (u, extra = {}) => ({
    niveau: 2,
    solde_max: 2000000,
    depot_max_operation: 500000,
    retrait_max_operation: 500000,
    cumul_max_jour: 1000000,
    cumul_max_mois: 5000000,
    nb_operations_max_jour: 20,
    updated_at: serverTimestamp(),
    updated_by: u.uid,
    ...extra,
  });

  test('un admin enregistre les plafonds du niveau 2 avec journal', async () => {
    await seedEmf('emf-a');
    await assertSucceeds(
      ecrireAvecAudit(db(ADMIN), ADMIN, 'emf/emf-a/plafonds_kyc/2', plafond(ADMIN), {
        objetId: 'emf-a',
        objetType: 'EMF_PLAFONDS_KYC',
      }),
    );
  });

  test('refusé si le cumul du jour dépasse celui du mois', async () => {
    await seedEmf('emf-a');
    await assertFails(
      ecrireAvecAudit(db(ADMIN), ADMIN, 'emf/emf-a/plafonds_kyc/2', plafond(ADMIN, { cumul_max_jour: 9000000 }), {
        objetId: 'emf-a',
        objetType: 'EMF_PLAFONDS_KYC',
      }),
    );
  });

  test('refusé pour un niveau inexistant ou un montant décimal', async () => {
    await seedEmf('emf-a');
    await assertFails(
      ecrireAvecAudit(db(ADMIN), ADMIN, 'emf/emf-a/plafonds_kyc/4', plafond(ADMIN, { niveau: 4 }), {
        objetId: 'emf-a',
        objetType: 'EMF_PLAFONDS_KYC',
      }),
    );
    await assertFails(
      ecrireAvecAudit(db(ADMIN), ADMIN, 'emf/emf-a/plafonds_kyc/2', plafond(ADMIN, { solde_max: 1500.5 }), {
        objetId: 'emf-a',
        objetType: 'EMF_PLAFONDS_KYC',
      }),
    );
  });
});

describe('Journal d’audit', () => {
  test('une entrée ne peut être ni modifiée ni supprimée', async () => {
    await env.withSecurityRulesDisabled((c) =>
      setDoc(doc(c.firestore(), 'journal_audit/j1'), { action: 'X', acteur_id: 'admin', objet_id: 'emf-a' }),
    );
    const fs = db(SUPER_ADMIN);
    await assertFails(updateDoc(doc(fs, 'journal_audit/j1'), { action: 'Y' }));
    const lot = writeBatch(fs);
    lot.delete(doc(fs, 'journal_audit/j1'));
    await assertFails(lot.commit());
  });

  test('impossible d’antidater une entrée', async () => {
    await assertFails(
      setDoc(doc(db(ADMIN), 'journal_audit/j2'), {
        horodatage: new Date('2020-01-01'),
        acteur_type: 'PERSONNEL',
        acteur_id: ADMIN.uid,
        action: 'EMF_CREE',
        objet_type: 'EMF',
        objet_id: 'emf-a',
      }),
    );
  });

  test('l’admin NTÊMO ne lit pas le journal, l’auditeur oui', async () => {
    await env.withSecurityRulesDisabled((c) => setDoc(doc(c.firestore(), 'journal_audit/j1'), { action: 'X' }));
    await assertFails(getDoc(doc(db(ADMIN), 'journal_audit/j1')));
    await assertSucceeds(getDoc(doc(db(AUDITEUR), 'journal_audit/j1')));
  });
});
