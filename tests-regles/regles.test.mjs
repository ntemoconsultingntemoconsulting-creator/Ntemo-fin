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

describe('Référentiel EMF : frais, agences, comptes, conventions', () => {
  const meta = (u) => ({ updated_at: serverTimestamp(), updated_by: u.uid });
  const ecrire = (u, chemin, donnees, objetType) =>
    ecrireAvecAudit(db(u), u, chemin, { ...donnees, ...meta(u) }, { objetId: 'emf-a', objetType });

  const frais = (extra = {}) => ({
    type_operation: 'RETRAIT_MM',
    operateur: 'MTN',
    mode: 'POURCENTAGE',
    valeur: 1.5,
    minimum: 100,
    maximum: 5000,
    tranche_min: 0,
    tranche_max: null,
    payeur: 'CLIENT',
    actif: true,
    ...extra,
  });
  const agence = (extra = {}) => ({ nom: 'Agence Poto-Poto', ville: 'Brazzaville', adresse: null, telephone: null, actif: true, ...extra });
  const marchand = (extra = {}) => ({
    operateur: 'MTN',
    numero_marchand: '123456',
    nom_titulaire: 'EMF A',
    ref_secret_coffre: 'secret-manager://emf-a/mtn',
    seuil_liquidite_bas: 1000000,
    seuil_liquidite_haut: 10000000,
    statut: 'EN_ATTENTE_CONTRAT',
    ...extra,
  });
  const convention = (extra = {}) => ({
    reference: 'CONV-2026-01',
    date_debut: '2026-12-01',
    date_fin: null,
    part_ntemo_commission_pct: 60,
    licence_mode: 'FORFAIT',
    licence_forfait_mensuel: 250000,
    licence_prix_par_client: 0,
    statut: 'BROUILLON',
    document_reference: null,
    notes: null,
    ...extra,
  });

  test('un admin enregistre une ligne de frais, une agence, un compte marchand et une convention', async () => {
    await seedEmf('emf-a');
    await assertSucceeds(ecrire(ADMIN, 'emf/emf-a/grilles_frais/l1', frais(), 'EMF_FRAIS'));
    await assertSucceeds(ecrire(ADMIN, 'emf/emf-a/agences/a1', agence(), 'EMF_AGENCE'));
    await assertSucceeds(ecrire(ADMIN, 'emf/emf-a/comptes_marchands/MTN', marchand(), 'EMF_COMPTE_MARCHAND'));
    await assertSucceeds(
      ecrire(ADMIN, 'emf/emf-a/comptes_bancaires/b1', { banque: 'BGFI', intitule: 'EMF A', numero_compte: 'CG123456789', actif: true }, 'EMF_COMPTE_BANCAIRE'),
    );
    await assertSucceeds(ecrire(ADMIN, 'emf/emf-a/conventions/c1', convention(), 'EMF_CONVENTION'));
  });

  test('frais refusés : tranche incohérente, pourcentage > 100, minimum > maximum, payeur inconnu', async () => {
    await seedEmf('emf-a');
    for (const extra of [{ tranche_min: 5000, tranche_max: 1000 }, { valeur: 150 }, { minimum: 9000, maximum: 100 }, { payeur: 'OPERATEUR' }]) {
      await assertFails(ecrire(ADMIN, 'emf/emf-a/grilles_frais/l1', frais(extra), 'EMF_FRAIS'));
    }
  });

  test('frais fixes : montant entier obligatoire', async () => {
    await seedEmf('emf-a');
    await assertSucceeds(ecrire(ADMIN, 'emf/emf-a/grilles_frais/l2', frais({ mode: 'FIXE', valeur: 200 }), 'EMF_FRAIS'));
    await assertFails(ecrire(ADMIN, 'emf/emf-a/grilles_frais/l3', frais({ mode: 'FIXE', valeur: 199.5 }), 'EMF_FRAIS'));
  });

  test('compte marchand refusé : opérateur incohérent, seuils inversés, opérateur inconnu', async () => {
    await seedEmf('emf-a');
    await assertFails(ecrire(ADMIN, 'emf/emf-a/comptes_marchands/AIRTEL', marchand(), 'EMF_COMPTE_MARCHAND'));
    await assertFails(
      ecrire(ADMIN, 'emf/emf-a/comptes_marchands/MTN', marchand({ seuil_liquidite_bas: 10000000, seuil_liquidite_haut: 100 }), 'EMF_COMPTE_MARCHAND'),
    );
    await assertFails(ecrire(ADMIN, 'emf/emf-a/comptes_marchands/ORANGE', marchand({ operateur: 'ORANGE' }), 'EMF_COMPTE_MARCHAND'));
  });

  test('convention refusée : date de fin avant le début, date mal formée, part > 100 %', async () => {
    await seedEmf('emf-a');
    for (const extra of [{ date_fin: '2026-01-01' }, { date_debut: '01/12/2026' }, { part_ntemo_commission_pct: 120 }]) {
      await assertFails(ecrire(ADMIN, 'emf/emf-a/conventions/c1', convention(extra), 'EMF_CONVENTION'));
    }
  });

  test('sans journal ou par le support : refusé', async () => {
    await seedEmf('emf-a');
    await assertFails(
      ecrireAvecAudit(db(ADMIN), ADMIN, 'emf/emf-a/agences/a1', { ...agence(), ...meta(ADMIN) }, { objetId: 'emf-a', objetType: 'EMF_AGENCE', avecAudit: false }),
    );
    await assertFails(ecrire(SUPPORT, 'emf/emf-a/agences/a1', agence(), 'EMF_AGENCE'));
  });

  test('le gestionnaire lit le référentiel de son EMF, pas celui d’un autre, et ne le modifie pas', async () => {
    await seedEmf('emf-a');
    await seedEmf('emf-b');
    await env.withSecurityRulesDisabled(async (c) => {
      await setDoc(doc(c.firestore(), 'emf/emf-a/conventions/c1'), convention());
      await setDoc(doc(c.firestore(), 'emf/emf-b/conventions/c1'), convention());
    });
    await assertSucceeds(getDoc(doc(db(GESTIONNAIRE_A), 'emf/emf-a/conventions/c1')));
    await assertFails(getDoc(doc(db(GESTIONNAIRE_A), 'emf/emf-b/conventions/c1')));
    await assertFails(ecrire(GESTIONNAIRE_A, 'emf/emf-a/conventions/c1', convention({ part_ntemo_commission_pct: 10 }), 'EMF_CONVENTION'));
  });

  test('aucune suppression dans le référentiel', async () => {
    await seedEmf('emf-a');
    await env.withSecurityRulesDisabled((c) => setDoc(doc(c.firestore(), 'emf/emf-a/agences/a1'), agence()));
    const fs = db(SUPER_ADMIN);
    const lot = writeBatch(fs);
    lot.delete(doc(fs, 'emf/emf-a/agences/a1'));
    await assertFails(lot.commit());
  });
});

describe('Paramétrage de la plateforme : offres, commissions, TVA, contenus', () => {
  const meta = (u) => ({ updated_at: serverTimestamp(), updated_by: u.uid });
  const ecrire = (u, chemin, donnees, objetId, objetType) =>
    ecrireAvecAudit(db(u), u, chemin, { ...donnees, ...meta(u) }, { objetId, objetType });

  const offre = (extra = {}) => ({
    code: 'STANDARD',
    nom: 'Standard',
    description: 'Pour organiser ses propres tontines',
    prix_mensuel_ht: 1000,
    cible: 'PARTICULIER',
    actif: true,
    ordre: 2,
    droits: { COFFRES_MAX: 10, CREER_TONTINE_MAX: 3, RAPPELS_AUTO_MEMBRES: true },
    ...extra,
  });
  const regle = (extra = {}) => ({
    emf_id: null,
    type: 'TOUR_TONTINE',
    taux: 1,
    minimum: null,
    maximum: null,
    date_effet: '2026-12-01',
    date_fin: null,
    actif: true,
    ...extra,
  });
  const document = (extra = {}) => ({
    type: 'CGU',
    version: '1.0',
    titre: 'Conditions générales d’utilisation',
    contenu: 'Article 1. Objet. Les présentes conditions…',
    statut: 'BROUILLON',
    date_effet: null,
    ...extra,
  });

  test('un admin crée une offre, une règle de commission, la TVA, une FAQ et une annonce', async () => {
    await assertSucceeds(ecrire(ADMIN, 'offres/STANDARD', offre(), 'STANDARD', 'OFFRE'));
    await assertSucceeds(ecrire(ADMIN, 'regles_commission/r1', regle(), 'r1', 'REGLE_COMMISSION'));
    await assertSucceeds(ecrire(ADMIN, 'parametres_plateforme/fiscalite', { taux_tva: 0.189 }, 'fiscalite', 'PARAMETRES_PLATEFORME'));
    await assertSucceeds(
      ecrire(ADMIN, 'faq/f1', { categorie: 'FRAIS', question: 'Combien coûte un retrait ?', reponse: 'Les frais sont affichés avant validation.', langue: 'fr', ordre: 1, publie: true }, 'f1', 'FAQ'),
    );
    await assertSucceeds(
      ecrire(ADMIN, 'annonces/a1', { titre: 'Maintenance', contenu: 'Maintenance dimanche de 2 h à 4 h.', cible: 'TOUS', debut: '2026-12-01', fin: '2026-12-02', publiee: true }, 'a1', 'ANNONCE'),
    );
  });

  test('valeurs invalides refusées : prix décimal, taux > 100 %, TVA ≥ 100 %, offre au code minuscule', async () => {
    await assertFails(ecrire(ADMIN, 'offres/STANDARD', offre({ prix_mensuel_ht: 999.5 }), 'STANDARD', 'OFFRE'));
    await assertFails(ecrire(ADMIN, 'offres/standard', offre({ code: 'standard' }), 'standard', 'OFFRE'));
    await assertFails(ecrire(ADMIN, 'regles_commission/r1', regle({ taux: 120 }), 'r1', 'REGLE_COMMISSION'));
    await assertFails(ecrire(ADMIN, 'regles_commission/r1', regle({ date_fin: '2026-01-01' }), 'r1', 'REGLE_COMMISSION'));
    await assertFails(ecrire(ADMIN, 'parametres_plateforme/fiscalite', { taux_tva: 18.9 }, 'fiscalite', 'PARAMETRES_PLATEFORME'));
  });

  test('le support NTÊMO ne modifie pas les offres', async () => {
    await assertFails(ecrire(SUPPORT, 'offres/STANDARD', offre(), 'STANDARD', 'OFFRE'));
  });

  test('un visiteur non connecté lit une offre active et une FAQ publiée, pas une offre inactive', async () => {
    await env.withSecurityRulesDisabled(async (c) => {
      await setDoc(doc(c.firestore(), 'offres/STANDARD'), offre());
      await setDoc(doc(c.firestore(), 'offres/COMMUNAUTES'), offre({ code: 'COMMUNAUTES', actif: false }));
      await setDoc(doc(c.firestore(), 'faq/f1'), { publie: true, question: 'Q ?' });
      await setDoc(doc(c.firestore(), 'faq/f2'), { publie: false, question: 'Brouillon ?' });
    });
    await assertSucceeds(getDoc(doc(db(null), 'offres/STANDARD')));
    await assertFails(getDoc(doc(db(null), 'offres/COMMUNAUTES')));
    await assertSucceeds(getDoc(doc(db(null), 'faq/f1')));
    await assertFails(getDoc(doc(db(null), 'faq/f2')));
  });

  test('documents légaux : un brouillon se crée puis se publie', async () => {
    await assertSucceeds(ecrire(ADMIN, 'documents_legaux/d1', document(), 'CGU', 'DOCUMENT_LEGAL'));
    await assertSucceeds(
      ecrire(ADMIN, 'documents_legaux/d1', document({ statut: 'PUBLIE', date_effet: '2026-12-01' }), 'CGU', 'DOCUMENT_LEGAL'),
    );
  });

  test('documents légaux : impossible de créer directement une version publiée', async () => {
    await assertFails(ecrire(ADMIN, 'documents_legaux/d1', document({ statut: 'PUBLIE', date_effet: '2026-12-01' }), 'CGU', 'DOCUMENT_LEGAL'));
  });

  test('documents légaux : une version publiée est figée, on peut seulement l’archiver telle quelle', async () => {
    const publie = document({ statut: 'PUBLIE', date_effet: '2026-12-01' });
    await env.withSecurityRulesDisabled((c) => setDoc(doc(c.firestore(), 'documents_legaux/d1'), publie));
    await assertFails(ecrire(ADMIN, 'documents_legaux/d1', { ...publie, contenu: 'Texte modifié en douce…………' }, 'CGU', 'DOCUMENT_LEGAL'));
    await assertFails(ecrire(ADMIN, 'documents_legaux/d1', { ...publie, statut: 'BROUILLON' }, 'CGU', 'DOCUMENT_LEGAL'));
    await assertFails(ecrire(ADMIN, 'documents_legaux/d1', { ...publie, statut: 'ARCHIVE', contenu: 'Autre texte pour l’archive' }, 'CGU', 'DOCUMENT_LEGAL'));
    await assertSucceeds(ecrire(ADMIN, 'documents_legaux/d1', { ...publie, statut: 'ARCHIVE' }, 'CGU', 'DOCUMENT_LEGAL'));
  });

  test('documents légaux : publier la v2 et archiver la v1 dans le même lot', async () => {
    const v1 = document({ statut: 'PUBLIE', date_effet: '2026-12-01' });
    await env.withSecurityRulesDisabled(async (c) => {
      await setDoc(doc(c.firestore(), 'documents_legaux/v1'), v1);
      await setDoc(doc(c.firestore(), 'documents_legaux/v2'), document({ version: '2.0', contenu: 'Nouvelle version des conditions générales.' }));
    });
    const fs = db(ADMIN);
    const lot = writeBatch(fs);
    const audit = doc(collection(fs, 'journal_audit'));
    lot.set(audit, { horodatage: serverTimestamp(), acteur_type: 'PERSONNEL', acteur_id: ADMIN.uid, action: 'DOCUMENT_PUBLIE', objet_type: 'DOCUMENT_LEGAL', objet_id: 'CGU' });
    lot.set(doc(fs, 'documents_legaux/v1'), { ...v1, statut: 'ARCHIVE', ...meta(ADMIN), audit_id: audit.id });
    lot.set(doc(fs, 'documents_legaux/v2'), {
      ...document({ version: '2.0', contenu: 'Nouvelle version des conditions générales.', statut: 'PUBLIE', date_effet: '2027-01-01' }),
      ...meta(ADMIN),
      audit_id: audit.id,
    });
    await assertSucceeds(lot.commit());
  });

  test('documents légaux : un brouillon n’est pas lisible publiquement, une version publiée oui', async () => {
    await env.withSecurityRulesDisabled(async (c) => {
      await setDoc(doc(c.firestore(), 'documents_legaux/b'), document());
      await setDoc(doc(c.firestore(), 'documents_legaux/p'), document({ statut: 'PUBLIE', date_effet: '2026-12-01' }));
    });
    await assertFails(getDoc(doc(db(null), 'documents_legaux/b')));
    await assertSucceeds(getDoc(doc(db(null), 'documents_legaux/p')));
  });
});
