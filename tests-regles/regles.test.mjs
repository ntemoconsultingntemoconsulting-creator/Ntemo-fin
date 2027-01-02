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
    storage: { rules: readFileSync(new URL('../storage.rules', import.meta.url), 'utf8') },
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

  test('taux des coffres bloqués facultatif, entre 0 et 20 %', async () => {
    await assertSucceeds(
      ecrireAvecAudit(db(ADMIN), ADMIN, 'emf/emf-a', ficheEmf('emf-a', ADMIN, { parametres: { ...PARAMETRES, taux_remuneration_coffre_bloque: 3.5 } }), {
        objetId: 'emf-a',
      }),
    );
    await assertFails(
      ecrireAvecAudit(db(ADMIN), ADMIN, 'emf/emf-b', ficheEmf('emf-b', ADMIN, { parametres: { ...PARAMETRES, taux_remuneration_coffre_bloque: 25 } }), {
        objetId: 'emf-b',
      }),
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

  test('identité de NTÊMO sur les factures : complète et bornée ; ni le support ni un EMF ne la modifient', async () => {
    const societe = { raison_sociale: 'NTÊMO Fin SAS', adresse: '12 avenue Foch', ville: 'Brazzaville', rccm: 'CG-BZV-01-2026-B12-00001', niu: 'M2026000000001X', delai_paiement_jours: 30 };
    await assertSucceeds(ecrire(ADMIN, 'parametres_plateforme/societe', societe, 'societe', 'PARAMETRES_PLATEFORME'));
    await assertFails(ecrire(ADMIN, 'parametres_plateforme/societe', { ...societe, delai_paiement_jours: 365 }, 'societe', 'PARAMETRES_PLATEFORME'));
    await assertFails(ecrire(ADMIN, 'parametres_plateforme/societe', { ...societe, niu: '' }, 'societe', 'PARAMETRES_PLATEFORME'));
    await assertFails(ecrire(ADMIN, 'parametres_plateforme/societe', { ...societe, logo: 'x' }, 'societe', 'PARAMETRES_PLATEFORME'));
    await assertFails(ecrire(ADMIN, 'parametres_plateforme/autre', { taux_tva: 0.1 }, 'autre', 'PARAMETRES_PLATEFORME'));
    await assertFails(ecrire(SUPPORT, 'parametres_plateforme/societe', societe, 'societe', 'PARAMETRES_PLATEFORME'));
  });

  test('règles de tontine : bornées, complètes, modifiées par l’administration seulement', async () => {
    const regles = { penalite_retard_pct: 5, delai_grace_jours: 2, nb_retards_avant_exclusion: 3 };
    const poser = (u, d) => ecrire(u, 'parametres_plateforme/tontine', d, 'tontine', 'PARAMETRES_PLATEFORME');
    await assertSucceeds(poser(ADMIN, regles));
    await assertFails(poser(ADMIN, { ...regles, penalite_retard_pct: 21 }));
    await assertFails(poser(ADMIN, { ...regles, delai_grace_jours: 7 }));
    await assertFails(poser(ADMIN, { ...regles, nb_retards_avant_exclusion: 0 }));
    await assertFails(poser(ADMIN, { penalite_retard_pct: 5 }));
    await assertFails(poser(ADMIN, { ...regles, autre: 1 }));
    for (const u of [SUPPORT, GESTIONNAIRE_A]) await assertFails(poser(u, regles));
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

  test('documents légaux : un projet qui contient encore « [À COMPLÉTER » ne se publie pas', async () => {
    const projet = 'Article 1. Éditeur : [À COMPLÉTER : raison sociale], République du Congo.';
    await assertSucceeds(ecrire(ADMIN, 'documents_legaux/d1', document({ contenu: projet }), 'CGU', 'DOCUMENT_LEGAL'));
    await assertFails(ecrire(ADMIN, 'documents_legaux/d1', document({ contenu: projet, statut: 'PUBLIE', date_effet: '2026-12-01' }), 'CGU', 'DOCUMENT_LEGAL'));
    await assertSucceeds(
      ecrire(ADMIN, 'documents_legaux/d1', document({ contenu: 'Article 1. Éditeur : NTÊMO SA, République du Congo.', statut: 'PUBLIE', date_effet: '2026-12-01' }), 'CGU', 'DOCUMENT_LEGAL'),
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

describe('Clients et KYC (étape 4)', () => {
  const GEST_B = { uid: 'gest-b', claims: { roles: ['GESTIONNAIRE_EMF'], emf_id: 'emf-b' } };
  const CONF_A = { uid: 'conf-a', claims: { roles: ['CONFORMITE_EMF'], emf_id: 'emf-a' } };
  const VALIDEUR_A = { uid: 'val-a', claims: { roles: ['VALIDEUR_EMF'], emf_id: 'emf-a' } };
  const CLIENT = { uid: 'client-1', claims: {} };

  const client = (extra = {}) => ({
    emf_id: 'emf-a',
    telephone: '+242060000001',
    nom: 'MOUKALA',
    prenoms: 'Jean',
    niveau_kyc: 1,
    statut: 'EN_INSCRIPTION',
    compte_epargne: null,
    dernier_dossier_kyc: null,
    ...extra,
  });
  const dossier = (extra = {}) => ({
    utilisateur_id: 'client-1',
    emf_id: 'emf-a',
    niveau_demande: 2,
    type_piece: 'CNI',
    numero_piece: '123456',
    statut: 'SOUMIS',
    motif: null,
    revu_par: null,
    revu_le: null,
    documents: [],
    ...extra,
  });

  async function seed({ c = client(), d = dossier(), id = 'd1' } = {}) {
    await env.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(doc(ctx.firestore(), 'utilisateurs/client-1'), c);
      await setDoc(doc(ctx.firestore(), `dossiers_kyc/${id}`), d);
    });
  }

  /** Décision telle que l'écrit le portail : journal + dossier (+ client), dans un même lot. */
  function decider(u, { statut = 'VALIDE', motif = null, dossierId = 'd1', majClient = true, niveau = 2, compte = 'EMF-A-0001', emfJournal = 'emf-a', base = client(), telephone = statut === 'VALIDE', ficheTelephone = telephone } = {}) {
    const fs = db(u);
    const lot = writeBatch(fs);
    const audit = doc(collection(fs, 'journal_audit'));
    lot.set(audit, {
      horodatage: serverTimestamp(),
      acteur_type: 'PERSONNEL',
      acteur_id: u.uid,
      action: 'KYC_DECISION',
      objet_type: 'CLIENT_KYC',
      objet_id: 'client-1',
      emf_id: emfJournal,
    });
    lot.update(doc(fs, `dossiers_kyc/${dossierId}`), {
      statut,
      motif,
      revu_par: u.uid,
      revu_le: serverTimestamp(),
      ...(telephone ? { telephone_confirme: true } : {}),
      updated_at: serverTimestamp(),
      updated_by: u.uid,
      audit_id: audit.id,
    });
    if (majClient) {
      lot.set(doc(fs, 'utilisateurs/client-1'), {
        ...base,
        niveau_kyc: niveau,
        dernier_dossier_kyc: dossierId,
        statut: 'ACTIF',
        compte_epargne: compte ? { numero: compte, ouvert_le: serverTimestamp(), ouvert_par: u.uid } : base.compte_epargne,
        ...(ficheTelephone ? { telephone_confirme: true } : {}),
        updated_at: serverTimestamp(),
        updated_by: u.uid,
        audit_id: audit.id,
      });
    }
    return lot.commit();
  }

  test('le gestionnaire valide un dossier de niveau 2 et ouvre le compte d’épargne', async () => {
    await seed();
    await assertSucceeds(decider(GESTIONNAIRE_A));
  });

  test('valider exige la confirmation du numéro de téléphone par l’agent', async () => {
    await seed();
    await assertFails(decider(GESTIONNAIRE_A, { telephone: false, ficheTelephone: false }));
    // La fiche ne peut pas se dire « numéro confirmé » si le dossier validé ne l'est pas.
    await assertFails(decider(GESTIONNAIRE_A, { telephone: false, ficheTelephone: true }));
    await assertSucceeds(decider(GESTIONNAIRE_A));
  });

  test('le numéro ne se confirme pas sans dossier validé dans le même lot', async () => {
    await seed();
    const fs = db(GESTIONNAIRE_A);
    const lot = writeBatch(fs);
    const audit = doc(collection(fs, 'journal_audit'));
    lot.set(audit, { horodatage: serverTimestamp(), acteur_type: 'PERSONNEL', acteur_id: GESTIONNAIRE_A.uid, action: 'X_TRICHE', objet_type: 'CLIENT_KYC', objet_id: 'client-1', emf_id: 'emf-a' });
    lot.set(doc(fs, 'utilisateurs/client-1'), { ...client(), telephone_confirme: true, updated_at: serverTimestamp(), updated_by: GESTIONNAIRE_A.uid, audit_id: audit.id });
    await assertFails(lot.commit());
  });

  test('le niveau ne monte pas sans dossier validé dans le même lot', async () => {
    await seed();
    const fs = db(GESTIONNAIRE_A);
    const lot = writeBatch(fs);
    const audit = doc(collection(fs, 'journal_audit'));
    lot.set(audit, { horodatage: serverTimestamp(), acteur_type: 'PERSONNEL', acteur_id: GESTIONNAIRE_A.uid, action: 'X_TRICHE', objet_type: 'CLIENT_KYC', objet_id: 'client-1', emf_id: 'emf-a' });
    lot.set(doc(fs, 'utilisateurs/client-1'), { ...client(), niveau_kyc: 3, dernier_dossier_kyc: 'd1', updated_at: serverTimestamp(), updated_by: GESTIONNAIRE_A.uid, audit_id: audit.id });
    await assertFails(lot.commit());
  });

  test('le niveau accordé doit être celui du dossier', async () => {
    await seed();
    await assertFails(decider(GESTIONNAIRE_A, { niveau: 3 }));
  });

  test('un dossier refusé ou à compléter exige un motif', async () => {
    await seed();
    await assertFails(decider(GESTIONNAIRE_A, { statut: 'REFUSE', majClient: false }));
    await assertSucceeds(decider(GESTIONNAIRE_A, { statut: 'REFUSE', motif: 'Pièce illisible', majClient: false }));
  });

  test('une décision est définitive', async () => {
    await seed({ d: dossier({ statut: 'VALIDE', revu_par: 'x' }) });
    await assertFails(decider(GESTIONNAIRE_A, { statut: 'REFUSE', motif: 'Changement d’avis', majClient: false }));
  });

  test('niveau 3 : réservé au responsable conformité', async () => {
    await seed({ d: dossier({ niveau_demande: 3 }) });
    await assertFails(decider(GESTIONNAIRE_A, { niveau: 3 }));
    await assertSucceeds(decider(CONF_A, { niveau: 3 }));
  });

  test('un valideur EMF ou le support NTÊMO ne décide pas du KYC', async () => {
    await seed();
    await assertFails(decider(VALIDEUR_A));
    await assertFails(decider(SUPPORT));
  });

  test('cloisonnement : un autre EMF ne lit ni ne décide', async () => {
    await seed();
    await assertFails(getDoc(doc(db(GEST_B), 'utilisateurs/client-1')));
    await assertFails(getDoc(doc(db(GEST_B), 'dossiers_kyc/d1')));
    await assertFails(decider(GEST_B, { emfJournal: 'emf-b' }));
  });

  test('journal : on ne signe pas au nom d’un autre EMF', async () => {
    await seed();
    await assertFails(decider(GESTIONNAIRE_A, { emfJournal: 'emf-b' }));
  });

  test('le numéro de compte ne change plus une fois saisi', async () => {
    const dejaOuvert = client({ compte_epargne: { numero: 'EMF-A-0001', ouvert_le: new Date(), ouvert_par: 'x' } });
    await seed({ c: dejaOuvert });
    await assertFails(decider(GESTIONNAIRE_A, { compte: 'AUTRE-NUMERO', base: dejaOuvert }));
  });

  test('minimisation : le personnel NTÊMO lit la fiche client mais pas le dossier KYC', async () => {
    await seed();
    await assertSucceeds(getDoc(doc(db(ADMIN), 'utilisateurs/client-1')));
    await assertFails(getDoc(doc(db(ADMIN), 'dossiers_kyc/d1')));
    await assertFails(getDoc(doc(db(SUPER_ADMIN), 'dossiers_kyc/d1')));
    await assertSucceeds(getDoc(doc(db(AUDITEUR), 'dossiers_kyc/d1')));
  });

  test('vérification automatique des photos : lue par l’EMF et l’auditeur, pas par le client ; écrite par le serveur seul', async () => {
    await env.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(doc(ctx.firestore(), 'verifications_kyc/d1'), { emf_id: 'emf-a', utilisateur_id: 'client-1', statut: 'FAIT', alertes: [] });
    });
    await assertSucceeds(getDoc(doc(db(GESTIONNAIRE_A), 'verifications_kyc/d1')));
    await assertSucceeds(getDoc(doc(db(AUDITEUR), 'verifications_kyc/d1')));
    await assertFails(getDoc(doc(db(CLIENT), 'verifications_kyc/d1')));
    await assertFails(getDoc(doc(db(GEST_B), 'verifications_kyc/d1')));
    await assertFails(setDoc(doc(db(GESTIONNAIRE_A), 'verifications_kyc/d1'), { emf_id: 'emf-a', statut: 'FAIT', alertes: [] }));
    await assertFails(setDoc(doc(db(CLIENT), 'verifications_kyc/d2'), { emf_id: 'emf-a', statut: 'FAIT', alertes: [] }));
  });

  test('le client lit sa fiche et son dossier, pas ceux des autres', async () => {
    await seed();
    await assertSucceeds(getDoc(doc(db(CLIENT), 'utilisateurs/client-1')));
    await assertSucceeds(getDoc(doc(db(CLIENT), 'dossiers_kyc/d1')));
    await assertFails(getDoc(doc(db({ uid: 'client-2', claims: {} }), 'dossiers_kyc/d1')));
  });

  test('notifications : le client lit les siennes, personne d’autre ; seul le serveur écrit', async () => {
    await env.withSecurityRulesDisabled(async (c) => {
      await setDoc(doc(c.firestore(), 'utilisateurs/client-1/notifications/n1'), { type: 'TONTINE_INVITATION', titre: 'T', corps: 'C', lue: false });
    });
    await assertSucceeds(getDoc(doc(db(CLIENT), 'utilisateurs/client-1/notifications/n1')));
    await assertFails(getDoc(doc(db({ uid: 'client-2', claims: {} }), 'utilisateurs/client-1/notifications/n1')));
    await assertFails(getDoc(doc(db(GESTIONNAIRE_A), 'utilisateurs/client-1/notifications/n1')));
    await assertFails(getDoc(doc(db(ADMIN), 'utilisateurs/client-1/notifications/n1')));
    await assertFails(updateDoc(doc(db(CLIENT), 'utilisateurs/client-1/notifications/n1'), { lue: true }));
    await assertFails(setDoc(doc(db(CLIENT), 'utilisateurs/client-1/notifications/n2'), { type: 'X', titre: 'faux', corps: 'faux', lue: false }));
  });

  describe('Pièces d’identité (Storage)', () => {
    const chemin = 'kyc/emf-a/client-1/d1/recto.jpg';
    const image = new Uint8Array([0xff, 0xd8, 0xff, 0xe0]);
    const stockage = (u) => (u ? env.authenticatedContext(u.uid, u.claims).storage() : env.unauthenticatedContext().storage());

    test('le client dépose sa pièce, puis ne peut ni la remplacer ni déposer un autre format', async () => {
      const { ref, uploadBytes } = await import('firebase/storage');
      await assertSucceeds(uploadBytes(ref(stockage(CLIENT), chemin), image, { contentType: 'image/jpeg' }));
      await assertFails(uploadBytes(ref(stockage(CLIENT), chemin), image, { contentType: 'image/jpeg' }));
      await assertFails(uploadBytes(ref(stockage(CLIENT), 'kyc/emf-a/client-1/d1/doc.pdf'), image, { contentType: 'application/pdf' }));
      await assertFails(uploadBytes(ref(stockage(CLIENT), 'kyc/emf-a/client-1/d1/piege.svg'), image, { contentType: 'image/svg+xml' }));
      await assertFails(uploadBytes(ref(stockage({ uid: 'client-2', claims: {} }), chemin.replace('recto', 'autre')), image, { contentType: 'image/jpeg' }));
    });

    test('lecture : EMF du client oui ; autre EMF, NTÊMO et visiteur non', async () => {
      const { ref, getBytes, uploadBytes } = await import('firebase/storage');
      await env.withSecurityRulesDisabled((c) => uploadBytes(ref(c.storage(), chemin), image, { contentType: 'image/jpeg' }));
      await assertSucceeds(getBytes(ref(stockage(GESTIONNAIRE_A), chemin)));
      await assertSucceeds(getBytes(ref(stockage(AUDITEUR), chemin)));
      await assertFails(getBytes(ref(stockage(GEST_B), chemin)));
      await assertFails(getBytes(ref(stockage(SUPER_ADMIN), chemin)));
      await assertFails(getBytes(ref(stockage(null), chemin)));
    });
  });
});

describe('Réclamations (étape 8)', () => {
  const GEST_B = { uid: 'gest-b', claims: { roles: ['GESTIONNAIRE_EMF'], emf_id: 'emf-b' } };
  const CLIENT = { uid: 'client-1', claims: {} };
  const AUTRE_CLIENT = { uid: 'client-2', claims: {} };

  const reclamation = (u, extra = {}) => ({
    numero: 'REC-20261129-AB12',
    utilisateur_id: 'client-1',
    emf_id: 'emf-a',
    client_nom: 'Jean MOUKALA',
    client_telephone: '+242060000001',
    categorie: 'OPERATION',
    priorite: 'NORMALE',
    objet: 'Dépôt non crédité',
    description: 'J’ai fait un dépôt de 10 000 FCFA hier, il n’apparaît pas.',
    reference_operation: null,
    canal: 'TELEPHONE',
    statut: 'OUVERTE',
    assigne_a: null,
    assigne_nom: null,
    escaladee_le: null,
    motif_escalade: null,
    reponse_emf: null,
    resolue_le: null,
    resolution: null,
    cree_par: u.uid,
    created_at: serverTimestamp(),
    updated_at: serverTimestamp(),
    updated_by: u.uid,
    ...extra,
  });
  const existante = (extra = {}) => ({ ...reclamation({ uid: 'support' }), created_at: new Date(), updated_at: new Date(), ...extra });
  const maj = (u, extra) => ({ ...extra, updated_at: serverTimestamp(), updated_by: u.uid });
  const message = (u, extra = {}) => ({
    auteur_type: 'SUPPORT', auteur_id: u.uid, auteur_nom: 'Sarah', contenu: 'Bonjour, nous vérifions.', visibilite: 'PUBLIC', evenement: null, cree_le: serverTimestamp(), ...extra,
  });

  async function seed(rec = existante(), messages = {}) {
    await env.withSecurityRulesDisabled(async (c) => {
      await setDoc(doc(c.firestore(), 'utilisateurs/client-1'), { emf_id: 'emf-a', nom: 'MOUKALA', prenoms: 'Jean', niveau_kyc: 2, statut: 'ACTIF' });
      if (rec) await setDoc(doc(c.firestore(), 'reclamations/r1'), rec);
      for (const [id, m] of Object.entries(messages)) await setDoc(doc(c.firestore(), `reclamations/r1/messages/${id}`), m);
    });
  }

  test('le support enregistre une réclamation reçue par téléphone', async () => {
    await seed(null);
    await assertSucceeds(setDoc(doc(db(SUPPORT), 'reclamations/r1'), reclamation(SUPPORT)));
  });

  test('création refusée : EMF qui ne correspond pas au client, réclamation déjà résolue, canal APP par le support', async () => {
    await seed(null);
    await assertFails(setDoc(doc(db(SUPPORT), 'reclamations/r1'), reclamation(SUPPORT, { emf_id: 'emf-b' })));
    await assertFails(setDoc(doc(db(SUPPORT), 'reclamations/r1'), reclamation(SUPPORT, { statut: 'RESOLUE' })));
    await assertFails(setDoc(doc(db(SUPPORT), 'reclamations/r1'), reclamation(SUPPORT, { canal: 'APP' })));
  });

  test('le client crée sa réclamation depuis l’application, pas celle d’un autre', async () => {
    await seed(null);
    await assertSucceeds(setDoc(doc(db(CLIENT), 'reclamations/r1'), reclamation(CLIENT, { canal: 'APP' })));
    await assertFails(setDoc(doc(db(AUTRE_CLIENT), 'reclamations/r2'), reclamation(AUTRE_CLIENT, { canal: 'APP' })));
  });

  test('un gestionnaire EMF ne crée pas de réclamation', async () => {
    await seed(null);
    await assertFails(setDoc(doc(db(GESTIONNAIRE_A), 'reclamations/r1'), reclamation(GESTIONNAIRE_A)));
  });

  test('escalade : motif obligatoire ; l’EMF ne voit la réclamation qu’une fois escaladée', async () => {
    await seed();
    await assertFails(getDoc(doc(db(GESTIONNAIRE_A), 'reclamations/r1')));
    await assertFails(updateDoc(doc(db(SUPPORT), 'reclamations/r1'), maj(SUPPORT, { statut: 'ESCALADEE_EMF', escaladee_le: serverTimestamp() })));
    await assertSucceeds(
      updateDoc(doc(db(SUPPORT), 'reclamations/r1'), maj(SUPPORT, { statut: 'ESCALADEE_EMF', escaladee_le: serverTimestamp(), motif_escalade: 'Vérifier le crédit chez l’EMF' })),
    );
    await assertSucceeds(getDoc(doc(db(GESTIONNAIRE_A), 'reclamations/r1')));
    await assertFails(getDoc(doc(db(GEST_B), 'reclamations/r1')));
  });

  test('l’EMF répond à une réclamation escaladée et la renvoie au support, sans toucher au reste', async () => {
    await seed(existante({ statut: 'ESCALADEE_EMF', escaladee_le: new Date(), motif_escalade: 'Vérifier' }));
    await assertFails(updateDoc(doc(db(GESTIONNAIRE_A), 'reclamations/r1'), maj(GESTIONNAIRE_A, { statut: 'RESOLUE' })));
    await assertFails(
      updateDoc(doc(db(GESTIONNAIRE_A), 'reclamations/r1'), maj(GESTIONNAIRE_A, { statut: 'EN_COURS', reponse_emf: 'Crédité ce matin.', priorite: 'HAUTE' })),
    );
    await assertSucceeds(updateDoc(doc(db(GESTIONNAIRE_A), 'reclamations/r1'), maj(GESTIONNAIRE_A, { statut: 'EN_COURS', reponse_emf: 'Crédité ce matin.' })));
    await assertFails(updateDoc(doc(db(GEST_B), 'reclamations/r1'), maj(GEST_B, { statut: 'EN_COURS', reponse_emf: 'Rien à voir.' })));
  });

  test('résolution : motif obligatoire ; clôture seulement après résolution ; une réclamation clôturée est figée', async () => {
    await seed(existante({ statut: 'EN_COURS' }));
    await assertFails(updateDoc(doc(db(SUPPORT), 'reclamations/r1'), maj(SUPPORT, { statut: 'CLOTUREE' })));
    await assertFails(updateDoc(doc(db(SUPPORT), 'reclamations/r1'), maj(SUPPORT, { statut: 'RESOLUE', resolue_le: serverTimestamp() })));
    await assertSucceeds(
      updateDoc(doc(db(SUPPORT), 'reclamations/r1'), maj(SUPPORT, { statut: 'RESOLUE', resolue_le: serverTimestamp(), resolution: 'Dépôt crédité après vérification.' })),
    );
    await assertSucceeds(updateDoc(doc(db(SUPPORT), 'reclamations/r1'), maj(SUPPORT, { statut: 'CLOTUREE' })));
    await assertFails(updateDoc(doc(db(SUPPORT), 'reclamations/r1'), maj(SUPPORT, { statut: 'EN_COURS' })));
  });

  test('la description d’origine du client ne se modifie pas', async () => {
    await seed();
    await assertFails(updateDoc(doc(db(SUPPORT), 'reclamations/r1'), maj(SUPPORT, { description: 'Version réécrite par le support.' })));
  });

  test('messages : le client ne lit que les messages publics ; l’équipe EMF lit tout après escalade', async () => {
    await seed(existante({ escaladee_le: new Date(), statut: 'ESCALADEE_EMF', motif_escalade: 'Vérifier' }), {
      pub: { ...message(SUPPORT), cree_le: new Date() },
      equipe: { ...message(SUPPORT, { visibilite: 'EQUIPE', contenu: 'Note interne' }), cree_le: new Date() },
    });
    await assertSucceeds(getDoc(doc(db(CLIENT), 'reclamations/r1/messages/pub')));
    await assertFails(getDoc(doc(db(CLIENT), 'reclamations/r1/messages/equipe')));
    await assertSucceeds(getDoc(doc(db(GESTIONNAIRE_A), 'reclamations/r1/messages/equipe')));
    await assertFails(getDoc(doc(db(GEST_B), 'reclamations/r1/messages/pub')));
  });

  test('messages : chacun écrit à son nom ; le client seulement en public ; jamais de modification', async () => {
    await seed(existante({ escaladee_le: new Date(), statut: 'ESCALADEE_EMF', motif_escalade: 'Vérifier' }));
    await assertSucceeds(setDoc(doc(db(SUPPORT), 'reclamations/r1/messages/m1'), message(SUPPORT)));
    await assertFails(setDoc(doc(db(SUPPORT), 'reclamations/r1/messages/m2'), message(SUPPORT, { auteur_id: 'quelqu-un' })));
    await assertSucceeds(setDoc(doc(db(CLIENT), 'reclamations/r1/messages/m3'), message(CLIENT, { auteur_type: 'CLIENT' })));
    await assertFails(setDoc(doc(db(CLIENT), 'reclamations/r1/messages/m4'), message(CLIENT, { auteur_type: 'CLIENT', visibilite: 'EQUIPE' })));
    await assertSucceeds(setDoc(doc(db(GESTIONNAIRE_A), 'reclamations/r1/messages/m5'), message(GESTIONNAIRE_A, { auteur_type: 'EMF', visibilite: 'EQUIPE' })));
    await assertFails(setDoc(doc(db(GEST_B), 'reclamations/r1/messages/m6'), message(GEST_B, { auteur_type: 'EMF' })));
    await assertFails(updateDoc(doc(db(SUPPORT), 'reclamations/r1/messages/m1'), { contenu: 'modifié' }));
  });

  describe('Pièces jointes (SUP-02)', () => {
    const pdf = new Uint8Array([0x25, 0x50, 0x44, 0x46]);
    const stockage = (u) => (u ? env.authenticatedContext(u.uid, u.claims).storage() : env.unauthenticatedContext().storage());
    const piece = (mid, nom = 'releve.pdf', extra = {}) => ({ nom, chemin: `reclamations/r1/${mid}/${nom}`, type: 'application/pdf', taille: 4, ...extra });
    const escaladee = () => existante({ escaladee_le: new Date(), statut: 'ESCALADEE_EMF', motif_escalade: 'Vérifier' });

    test('le support dépose une pièce puis envoie le message qui la référence ; ni remplacement ni ajout après coup', async () => {
      const { ref, uploadBytes } = await import('firebase/storage');
      await seed(escaladee());
      await assertSucceeds(uploadBytes(ref(stockage(SUPPORT), 'reclamations/r1/m1/releve.pdf'), pdf, { contentType: 'application/pdf' }));
      await assertFails(uploadBytes(ref(stockage(SUPPORT), 'reclamations/r1/m1/releve.pdf'), pdf, { contentType: 'application/pdf' }));
      await assertSucceeds(setDoc(doc(db(SUPPORT), 'reclamations/r1/messages/m1'), message(SUPPORT, { contenu: '', pieces: [piece('m1')] })));
      // Le message existe : plus aucune pièce ne peut s'y ajouter.
      await assertFails(uploadBytes(ref(stockage(SUPPORT), 'reclamations/r1/m1/autre.pdf'), pdf, { contentType: 'application/pdf' }));
    });

    test('formats et taille : photo ou PDF seulement ; jamais de SVG ou de HTML', async () => {
      const { ref, uploadBytes } = await import('firebase/storage');
      await seed(escaladee());
      await assertSucceeds(uploadBytes(ref(stockage(SUPPORT), 'reclamations/r1/m2/capture.png'), pdf, { contentType: 'image/png' }));
      await assertFails(uploadBytes(ref(stockage(SUPPORT), 'reclamations/r1/m2/piege.svg'), pdf, { contentType: 'image/svg+xml' }));
      await assertFails(uploadBytes(ref(stockage(SUPPORT), 'reclamations/r1/m2/page.html'), pdf, { contentType: 'text/html' }));
      await assertFails(uploadBytes(ref(stockage(SUPPORT), 'reclamations/r1/m2/gros.pdf'), new Uint8Array(10 * 1024 * 1024 + 1), { contentType: 'application/pdf' }));
    });

    test('dépôt : l’EMF seulement après escalade ; pas un autre EMF ni un autre client ; rien sur une réclamation clôturée', async () => {
      const { ref, uploadBytes } = await import('firebase/storage');
      await seed(existante());
      await assertFails(uploadBytes(ref(stockage(GESTIONNAIRE_A), 'reclamations/r1/m3/a.pdf'), pdf, { contentType: 'application/pdf' }));
      await assertSucceeds(uploadBytes(ref(stockage(CLIENT), 'reclamations/r1/m3/b.pdf'), pdf, { contentType: 'application/pdf' }));
      await assertFails(uploadBytes(ref(stockage(AUTRE_CLIENT), 'reclamations/r1/m3/c.pdf'), pdf, { contentType: 'application/pdf' }));
      await seed(escaladee());
      await assertSucceeds(uploadBytes(ref(stockage(GESTIONNAIRE_A), 'reclamations/r1/m4/a.pdf'), pdf, { contentType: 'application/pdf' }));
      await assertFails(uploadBytes(ref(stockage(GEST_B), 'reclamations/r1/m4/b.pdf'), pdf, { contentType: 'application/pdf' }));
      await seed(existante({ statut: 'CLOTUREE' }));
      await assertFails(uploadBytes(ref(stockage(SUPPORT), 'reclamations/r1/m5/a.pdf'), pdf, { contentType: 'application/pdf' }));
    });

    test('lecture : le client ne voit pas les pièces d’une note interne ; l’EMF après escalade ; pas l’autre EMF', async () => {
      const { ref, getBytes, uploadBytes } = await import('firebase/storage');
      await seed(escaladee(), {
        pub: { ...message(SUPPORT, { pieces: [piece('pub')] }), cree_le: new Date() },
        int: { ...message(SUPPORT, { visibilite: 'EQUIPE', pieces: [piece('int')] }), cree_le: new Date() },
      });
      for (const mid of ['pub', 'int']) {
        await env.withSecurityRulesDisabled((c) => uploadBytes(ref(c.storage(), `reclamations/r1/${mid}/releve.pdf`), pdf, { contentType: 'application/pdf' }));
      }
      await assertSucceeds(getBytes(ref(stockage(CLIENT), 'reclamations/r1/pub/releve.pdf')));
      await assertFails(getBytes(ref(stockage(CLIENT), 'reclamations/r1/int/releve.pdf')));
      await assertFails(getBytes(ref(stockage(AUTRE_CLIENT), 'reclamations/r1/pub/releve.pdf')));
      await assertSucceeds(getBytes(ref(stockage(GESTIONNAIRE_A), 'reclamations/r1/int/releve.pdf')));
      await assertSucceeds(getBytes(ref(stockage(AUDITEUR), 'reclamations/r1/int/releve.pdf')));
      await assertFails(getBytes(ref(stockage(GEST_B), 'reclamations/r1/pub/releve.pdf')));
      await assertFails(getBytes(ref(stockage(null), 'reclamations/r1/pub/releve.pdf')));
    });

    test('message : pièces rangées sous ce message, 3 au plus, formats connus ; texte vide seulement avec une pièce', async () => {
      await seed(escaladee());
      await assertFails(setDoc(doc(db(SUPPORT), 'reclamations/r1/messages/m6'), message(SUPPORT, { contenu: '' })));
      await assertFails(setDoc(doc(db(SUPPORT), 'reclamations/r1/messages/m6'), message(SUPPORT, { pieces: [piece('autre-message')] })));
      await assertFails(setDoc(doc(db(SUPPORT), 'reclamations/r1/messages/m6'), message(SUPPORT, { pieces: [{ ...piece('m6'), chemin: 'kyc/emf-a/client-1/d1/recto.jpg' }] })));
      await assertFails(setDoc(doc(db(SUPPORT), 'reclamations/r1/messages/m6'), message(SUPPORT, { pieces: [piece('m6', 'x.svg', { type: 'image/svg+xml' })] })));
      await assertFails(setDoc(doc(db(SUPPORT), 'reclamations/r1/messages/m6'), message(SUPPORT, { pieces: ['a', 'b', 'c', 'd'].map((n) => piece('m6', `${n}.pdf`)) })));
      await assertSucceeds(setDoc(doc(db(SUPPORT), 'reclamations/r1/messages/m6'), message(SUPPORT, { pieces: ['a', 'b', 'c'].map((n) => piece('m6', `${n}.pdf`)) })));
    });
  });
});

describe('Tontines et collectes (étape 6)', () => {
  const GEST_B = { uid: 'gest-b', claims: { roles: ['GESTIONNAIRE_EMF'], emf_id: 'emf-b' } };
  const MEMBRE = { uid: 'client-1', claims: {} };
  const ETRANGER = { uid: 'client-9', claims: {} };

  async function seed() {
    await env.withSecurityRulesDisabled(async (c) => {
      const f = c.firestore();
      await setDoc(doc(f, 'utilisateurs/client-1'), { emf_id: 'emf-a', nom: 'MOUKALA', prenoms: 'Jean' });
      await setDoc(doc(f, 'tontines/t1'), { emf_id: 'emf-a', nom: 'Tontine Famille', membres_uids: ['client-1', 'client-2'] });
      await setDoc(doc(f, 'tontines/t1/paiements/p1'), { type: 'COTISATION', tour: 1, membre_uid: 'client-1', montant: 10000 });
      await setDoc(doc(f, 'tontines/t2'), { emf_id: 'emf-a', nom: 'Autre tontine', membres_uids: ['client-2'] });
      await setDoc(doc(f, 'collectes/c1'), { emf_id: 'emf-a', titre: 'Mariage', membres_uids: ['client-1'] });
      await setDoc(doc(f, 'collectes/c1/contributions/x'), { montant: 5000 });
    });
  }

  test('lecture : membres, EMF du groupe, support NTÊMO et auditeur', async () => {
    await seed();
    for (const u of [MEMBRE, GESTIONNAIRE_A, SUPPORT, AUDITEUR]) {
      await assertSucceeds(getDoc(doc(db(u), 'tontines/t1')));
      await assertSucceeds(getDoc(doc(db(u), 'tontines/t1/paiements/p1')));
      await assertSucceeds(getDoc(doc(db(u), 'collectes/c1/contributions/x')));
    }
  });

  test('refus : non-membre, autre EMF, visiteur ; aucune écriture depuis le web', async () => {
    await seed();
    for (const u of [ETRANGER, GEST_B, null]) {
      await assertFails(getDoc(doc(db(u), 'tontines/t1')));
      await assertFails(getDoc(doc(db(u), 'tontines/t1/paiements/p1')));
    }
    await assertFails(setDoc(doc(db(SUPER_ADMIN), 'tontines/t3'), { emf_id: 'emf-a', membres_uids: [] }));
    await assertFails(setDoc(doc(db(MEMBRE), 'tontines/t1/paiements/p2'), { type: 'COTISATION', montant: 10000 }));
    await assertFails(updateDoc(doc(db(GESTIONNAIRE_A), 'collectes/c1'), { titre: 'Modifié' }));
  });

  test('litige : une réclamation ne vise qu’une tontine dont le client est membre', async () => {
    await seed();
    const rec = (tontine) => ({
      numero: 'REC-20261129-TT01', utilisateur_id: 'client-1', emf_id: 'emf-a', client_nom: 'Jean MOUKALA', client_telephone: null,
      categorie: 'TONTINE_LITIGE', priorite: 'NORMALE', objet: 'Tour non reçu', description: 'Je n’ai pas reçu mon tour.',
      reference_operation: null, canal: 'TELEPHONE', statut: 'OUVERTE', assigne_a: null, assigne_nom: null, escaladee_le: null,
      motif_escalade: null, reponse_emf: null, resolue_le: null, resolution: null, cree_par: SUPPORT.uid,
      created_at: serverTimestamp(), updated_at: serverTimestamp(), updated_by: SUPPORT.uid, tontine_id: tontine,
    });
    await assertFails(setDoc(doc(db(SUPPORT), 'reclamations/r-t2'), rec('t2')));
    await assertSucceeds(setDoc(doc(db(SUPPORT), 'reclamations/r-t1'), rec('t1')));
  });
});

describe('Validations à deux personnes (étape 7)', () => {
  const VAL_A = { uid: 'val-a', claims: { roles: ['VALIDEUR_EMF'], emf_id: 'emf-a' } };
  const VAL_A2 = { uid: 'val-a2', claims: { roles: ['VALIDEUR_EMF'], emf_id: 'emf-a' } };
  const CONF_A = { uid: 'conf-a', claims: { roles: ['CONFORMITE_EMF'], emf_id: 'emf-a' } };
  const VAL_B = { uid: 'val-b', claims: { roles: ['VALIDEUR_EMF'], emf_id: 'emf-b' } };
  const dans = (h) => new Date(Date.now() + h * 3_600_000);

  const demande = (extra = {}) => ({
    emf_id: 'emf-a', type: 'RETRAIT_SEUIL', statut: 'EN_ATTENTE', montant: 750000,
    objet: { client_nom: 'Paul MAKAYA' }, demandeur: { type: 'CLIENT', uid: 'client-paul', nom: 'Paul MAKAYA' },
    signatures_requises: 2, approbateurs: [], signatures: {}, created_at: new Date(), expire_le: dans(24), ...extra,
  });
  const seed = (d = demande()) => env.withSecurityRulesDisabled((c) => setDoc(doc(c.firestore(), 'validations/v1'), d));

  /** Écrit la modification avec son entrée de journal, comme le portail. */
  function ecrire(u, maj, { emf = 'emf-a', creation = false } = {}) {
    const fs = db(u);
    const lot = writeBatch(fs);
    const audit = doc(collection(fs, 'journal_audit'));
    lot.set(audit, { horodatage: serverTimestamp(), acteur_type: 'PERSONNEL', acteur_id: u.uid, action: 'VALIDATION_DECISION', objet_type: 'VALIDATION', objet_id: 'v1', emf_id: emf });
    const donnees = { ...maj, updated_at: serverTimestamp(), updated_by: u.uid, audit_id: audit.id };
    if (creation) lot.set(doc(fs, 'validations/v1'), donnees);
    else lot.update(doc(fs, 'validations/v1'), donnees);
    return lot.commit();
  }
  // avant : signatures déjà présentes, { uid: { nom, le } }.
  const signer = (u, avant = {}, statut = 'EN_ATTENTE') =>
    ecrire(u, {
      approbateurs: [...Object.keys(avant), u.uid],
      [`signatures.${u.uid}`]: { nom: u.uid, le: serverTimestamp() },
      statut,
    });
  const une = (u) => ({ [u.uid]: { nom: u.uid, le: new Date() } });

  test('deux signatures distinctes : la première laisse la demande en attente, la seconde l’approuve', async () => {
    await seed();
    await assertSucceeds(signer(VAL_A));
    await assertSucceeds(signer(VAL_A2, une(VAL_A), 'APPROUVEE'));
  });

  test('on ne signe pas deux fois, on n’approuve pas avec une seule signature sur deux', async () => {
    await seed();
    await assertFails(signer(VAL_A, {}, 'APPROUVEE'));
    await seed(demande({ approbateurs: [VAL_A.uid], signatures: une(VAL_A) }));
    await assertFails(signer(VAL_A, une(VAL_A), 'APPROUVEE'));
  });

  test('on ne valide pas sa propre demande de réapprovisionnement', async () => {
    const reappro = {
      emf_id: 'emf-a', type: 'REAPPRO_MARCHAND', statut: 'EN_ATTENTE', montant: 2000000, objet: { compte: 'MTN', motif: 'Seuil bas atteint' },
      demandeur: { type: 'PERSONNEL', uid: GESTIONNAIRE_A.uid, nom: 'Grâce' }, signatures_requises: 1, approbateurs: [], signatures: {},
      created_at: serverTimestamp(), expire_le: dans(48),
    };
    await assertSucceeds(ecrire(GESTIONNAIRE_A, reappro, { creation: true }));
    await assertFails(signer(GESTIONNAIRE_A, {}, 'APPROUVEE'));
    await assertSucceeds(signer(VAL_A, {}, 'APPROUVEE'));
  });

  test('création depuis le portail : seulement un réapprovisionnement, par un gestionnaire, sans signature d’avance', async () => {
    const base = {
      emf_id: 'emf-a', type: 'REAPPRO_MARCHAND', statut: 'EN_ATTENTE', montant: 1000000, objet: { compte: 'MTN', motif: 'Seuil bas atteint' },
      demandeur: { type: 'PERSONNEL', uid: GESTIONNAIRE_A.uid, nom: 'Grâce' }, signatures_requises: 1, approbateurs: [], signatures: {},
      created_at: serverTimestamp(), expire_le: dans(48),
    };
    await assertFails(ecrire(GESTIONNAIRE_A, { ...base, type: 'RETRAIT_SEUIL' }, { creation: true }));
    await assertFails(ecrire(GESTIONNAIRE_A, { ...base, statut: 'APPROUVEE' }, { creation: true }));
    await assertFails(ecrire(GESTIONNAIRE_A, { ...base, expire_le: dans(24 * 30) }, { creation: true }));
    await assertFails(ecrire(VAL_A, { ...base, demandeur: { type: 'PERSONNEL', uid: VAL_A.uid, nom: 'V' } }, { creation: true }));
  });

  test('demande expirée : plus aucune signature', async () => {
    await seed(demande({ expire_le: dans(-1) }));
    await assertFails(signer(VAL_A));
  });

  test('refus : motif obligatoire ; une demande refusée est figée', async () => {
    await seed();
    const rejet = (motif) => ecrire(VAL_A, { statut: 'REJETEE', rejete_par: VAL_A.uid, rejete_nom: 'Val', motif_rejet: motif, rejete_le: serverTimestamp() });
    await assertFails(rejet(''));
    await assertSucceeds(rejet('Opération inhabituelle, client à rappeler.'));
    await assertFails(signer(VAL_A2, {}, 'EN_ATTENTE'));
  });

  test('le montant ou le bénéficiaire ne se modifient pas en signant', async () => {
    await seed();
    await assertFails(ecrire(VAL_A, { approbateurs: [VAL_A.uid], [`signatures.${VAL_A.uid}`]: { nom: 'V', le: serverTimestamp() }, statut: 'EN_ATTENTE', montant: 75 }));
  });

  test('ni la conformité, ni un autre EMF, ni NTÊMO ne signent ; signature sans journal refusée', async () => {
    await seed();
    await assertFails(signer(CONF_A));
    await assertFails(ecrire(VAL_B, { approbateurs: [VAL_B.uid], [`signatures.${VAL_B.uid}`]: { nom: 'B', le: serverTimestamp() }, statut: 'EN_ATTENTE' }, { emf: 'emf-b' }));
    await assertFails(signer(SUPER_ADMIN));
    await assertFails(updateDoc(doc(db(VAL_A), 'validations/v1'), { approbateurs: [VAL_A.uid], [`signatures.${VAL_A.uid}`]: { nom: 'V', le: serverTimestamp() }, updated_at: serverTimestamp(), updated_by: VAL_A.uid }));
  });

  test('lecture : l’EMF concerné, l’auditeur et l’administration NTÊMO ; pas un autre EMF', async () => {
    await seed();
    await assertSucceeds(getDoc(doc(db(VAL_A), 'validations/v1')));
    await assertSucceeds(getDoc(doc(db(AUDITEUR), 'validations/v1')));
    await assertSucceeds(getDoc(doc(db(ADMIN), 'validations/v1')));
    await assertFails(getDoc(doc(db(VAL_B), 'validations/v1')));
  });
});

describe('Listes de sanctions et PPE (KYC-06)', () => {
  const CONF_A = { uid: 'conf-a', claims: { roles: ['CONFORMITE_EMF'], emf_id: 'emf-a' } };
  const COMMERCIAL = { uid: 'commercial', claims: { roles: ['COMMERCIAL_NTEMO'], emf_id: null } };
  const entree = (u, extra = {}) => ({
    liste: 'SANCTIONS', nom_complet: 'Jean MOUKALA', alias: ['Abou Moukala'], date_naissance: '1970-04-12', nationalite: null, fonction: null,
    source: 'ONU', reference: 'QDi.001', actif: true, created_at: serverTimestamp(), updated_at: serverTimestamp(), updated_by: u.uid, ...extra,
  });
  const ecrire = (u, donnees, { avecAudit = true, objetId = 'e1' } = {}) =>
    ecrireAvecAudit(db(u), u, 'listes_surveillance/e1', donnees, { objetId, objetType: 'LISTE_SURVEILLANCE', avecAudit });

  test('écriture : l’administration NTÊMO seulement, avec son entrée de journal', async () => {
    await assertSucceeds(ecrire(ADMIN, entree(ADMIN)));
    await assertFails(ecrire(ADMIN, entree(ADMIN), { avecAudit: false }));
    await assertFails(ecrire(ADMIN, entree(ADMIN), { objetId: 'autre' }));
    for (const u of [SUPPORT, COMMERCIAL, GESTIONNAIRE_A, CONF_A, AUDITEUR]) await assertFails(ecrire(u, entree(u)));
  });

  test('contenu contrôlé : liste connue, nom, source, date au bon format, 20 alias au plus', async () => {
    await assertFails(ecrire(ADMIN, entree(ADMIN, { liste: 'AUTRE' })));
    await assertFails(ecrire(ADMIN, entree(ADMIN, { nom_complet: 'X' })));
    await assertFails(ecrire(ADMIN, entree(ADMIN, { source: '' })));
    await assertFails(ecrire(ADMIN, entree(ADMIN, { date_naissance: '12/04/1970' })));
    await assertFails(ecrire(ADMIN, entree(ADMIN, { alias: Array.from({ length: 21 }, (_, i) => `Alias ${i}`) })));
    await assertFails(ecrire(ADMIN, entree(ADMIN, { pirate: true })));
    await assertSucceeds(ecrire(ADMIN, entree(ADMIN, { liste: 'PPE', date_naissance: null, fonction: 'Député' })));
  });

  test('lecture : administration, EMF (examen KYC et conformité) et auditeur ; ni le support ni un client ; jamais de suppression', async () => {
    await env.withSecurityRulesDisabled((c) => setDoc(doc(c.firestore(), 'listes_surveillance/e1'), { ...entree(ADMIN), created_at: new Date(), updated_at: new Date() }));
    for (const u of [ADMIN, SUPER_ADMIN, GESTIONNAIRE_A, CONF_A, AUDITEUR]) await assertSucceeds(getDoc(doc(db(u), 'listes_surveillance/e1')));
    for (const u of [SUPPORT, COMMERCIAL, { uid: 'client-1', claims: {} }, null]) await assertFails(getDoc(doc(db(u), 'listes_surveillance/e1')));
    const { deleteDoc } = await import('firebase/firestore');
    await assertFails(deleteDoc(doc(db(ADMIN), 'listes_surveillance/e1')));
  });
});

describe('Sceaux du journal d’audit', () => {
  test('inaccessibles depuis le navigateur, même au super administrateur et à l’auditeur', async () => {
    for (const chemin of ['sceaux_journal/e1', 'etat_journal/tete']) {
      await env.withSecurityRulesDisabled((c) => setDoc(doc(c.firestore(), chemin), { rang: 1, hash: 'x' }));
      for (const u of [SUPER_ADMIN, AUDITEUR]) {
        await assertFails(getDoc(doc(db(u), chemin)));
        await assertFails(setDoc(doc(db(u), chemin), { rang: 1, hash: 'y' }));
      }
    }
  });
});

describe('Suivi des traitements planifiés', () => {
  const COMMERCIAL = { uid: 'commercial', claims: { roles: ['COMMERCIAL_NTEMO'] } };

  test('lu par l’administration NTÊMO seulement ; personne n’écrit depuis le navigateur', async () => {
    const donnees = { tache: 'ANALYSE_LBC_NUIT', statut: 'REUSSIE' };
    await env.withSecurityRulesDisabled((c) => setDoc(doc(c.firestore(), 'executions_taches/t1'), donnees));
    for (const u of [ADMIN, SUPER_ADMIN]) await assertSucceeds(getDoc(doc(db(u), 'executions_taches/t1')));
    for (const u of [SUPPORT, COMMERCIAL, GESTIONNAIRE_A, AUDITEUR, null]) await assertFails(getDoc(doc(db(u), 'executions_taches/t1')));
    for (const u of [ADMIN, SUPER_ADMIN]) await assertFails(setDoc(doc(db(u), 'executions_taches/t2'), donnees));
  });
});

describe('Conformité anti-blanchiment (étape 10)', () => {
  const CONF_A = { uid: 'conf-a', claims: { roles: ['CONFORMITE_EMF'], emf_id: 'emf-a' } };
  const CONF_B = { uid: 'conf-b', claims: { roles: ['CONFORMITE_EMF'], emf_id: 'emf-b' } };
  const CLIENT = { uid: 'client-1', claims: {} };

  const alerte = (extra = {}) => ({
    emf_id: 'emf-a', regle: 'FRACTIONNEMENT', client_uid: 'client-1', client_nom: 'Jean MOUKALA', gravite: 'ELEVEE',
    description: '3 dépôts sous le seuil', operations: [], montant_total: 2750000, statut: 'NOUVELLE', created_at: new Date(), ...extra,
  });
  const seed = (a = alerte()) => env.withSecurityRulesDisabled((c) => setDoc(doc(c.firestore(), 'alertes_lbc/a1'), a));

  /** Modification de l'alerte + entrée d'historique, dans un même lot (comme le portail). */
  function agir(u, maj, { type = 'NOTE', contenu = 'Analyse en cours.', declaration = null, sansHistorique = false } = {}) {
    const fs = db(u);
    const lot = writeBatch(fs);
    const ev = doc(collection(fs, 'alertes_lbc/a1/historique'));
    if (!sansHistorique) lot.set(ev, { type, contenu, auteur_uid: u.uid, auteur_nom: 'Carine', le: serverTimestamp() });
    if (declaration) lot.set(doc(fs, `declarations_soupcon/${declaration.id}`), declaration.donnees);
    lot.update(doc(fs, 'alertes_lbc/a1'), { ...maj, evenement_id: ev.id, updated_at: serverTimestamp(), updated_by: u.uid });
    return lot.commit();
  }
  const priseEnCharge = (u) => agir(u, { statut: 'EN_ANALYSE', analyste_uid: u.uid, analyste_nom: 'Carine' }, { type: 'PRISE_EN_CHARGE' });

  test('confidentialité : seuls la conformité de l’EMF et l’auditeur lisent une alerte', async () => {
    await seed();
    await assertSucceeds(getDoc(doc(db(CONF_A), 'alertes_lbc/a1')));
    await assertSucceeds(getDoc(doc(db(AUDITEUR), 'alertes_lbc/a1')));
    for (const u of [GESTIONNAIRE_A, SUPER_ADMIN, ADMIN, SUPPORT, CONF_B, CLIENT, null]) {
      await assertFails(getDoc(doc(db(u), 'alertes_lbc/a1')));
    }
  });

  test('prise en charge puis note : chaque action laisse une trace dans l’historique de l’alerte', async () => {
    await seed();
    await assertFails(agir(CONF_A, { statut: 'EN_ANALYSE', analyste_uid: CONF_A.uid, analyste_nom: 'Carine' }, { sansHistorique: true }));
    await assertSucceeds(priseEnCharge(CONF_A));
    await assertSucceeds(agir(CONF_A, {}, { contenu: 'Le client est commerçant : vérifier ses ventes.' }));
  });

  test('classement sans suite : seulement après analyse, avec un motif détaillé', async () => {
    await seed();
    await assertFails(agir(CONF_A, { statut: 'CLASSEE', motif_classement: 'Activité commerciale justifiée par factures.', cloturee_le: serverTimestamp() }, { type: 'CLASSEMENT' }));
    await seed(alerte({ statut: 'EN_ANALYSE', analyste_uid: CONF_A.uid }));
    await assertFails(agir(CONF_A, { statut: 'CLASSEE', motif_classement: 'RAS', cloturee_le: serverTimestamp() }, { type: 'CLASSEMENT' }));
    await assertSucceeds(agir(CONF_A, { statut: 'CLASSEE', motif_classement: 'Activité commerciale justifiée par factures.', cloturee_le: serverTimestamp() }, { type: 'CLASSEMENT' }));
    await assertFails(agir(CONF_A, {}, { contenu: 'Après coup' }));
  });

  test('déclaration de soupçon : créée avec l’alerte dans le même lot, puis transmise et figée', async () => {
    await seed(alerte({ statut: 'EN_ANALYSE', analyste_uid: CONF_A.uid }));
    const declaration = {
      id: 'd1',
      donnees: {
        emf_id: 'emf-a', alerte_id: 'a1', client_uid: 'client-1', client_nom: 'Jean MOUKALA', montant_total: 2750000,
        faits: 'Trois dépôts de 900 000 à 950 000 FCFA en 30 heures, depuis trois numéros différents, sans activité connue justifiant ces montants.',
        statut: 'PREPAREE', redigee_par: CONF_A.uid, redigee_nom: 'Carine', created_at: serverTimestamp(),
      },
    };
    await assertSucceeds(agir(CONF_A, { statut: 'DECLAREE', declaration_id: 'd1', cloturee_le: serverTimestamp() }, { type: 'DECLARATION', declaration }));
    await assertFails(getDoc(doc(db(GESTIONNAIRE_A), 'declarations_soupcon/d1')));
    await assertFails(getDoc(doc(db(SUPER_ADMIN), 'declarations_soupcon/d1')));
    await assertSucceeds(updateDoc(doc(db(CONF_A), 'declarations_soupcon/d1'), { statut: 'TRANSMISE', reference_anif: 'ANIF-2026-0042', transmise_le: serverTimestamp(), transmise_par: CONF_A.uid }));
    await assertFails(updateDoc(doc(db(CONF_A), 'declarations_soupcon/d1'), { faits: 'Texte réécrit après transmission, ce qui est interdit car la déclaration est figée.' }));
  });

  test('déclaration d’une correspondance sur liste de sanctions : montant nul accepté, négatif refusé', async () => {
    await seed(alerte({ statut: 'EN_ANALYSE', analyste_uid: CONF_A.uid, regle: 'LISTE_SANCTIONS', montant_total: 0 }));
    const declaration = (montant) => ({
      id: 'd2',
      donnees: {
        emf_id: 'emf-a', alerte_id: 'a1', client_uid: 'client-1', client_nom: 'Jean MOUKALA', montant_total: montant,
        faits: 'Le client correspond à une personne inscrite sur la liste des sanctions de l’ONU (même date de naissance), aucune opération.',
        statut: 'PREPAREE', redigee_par: CONF_A.uid, redigee_nom: 'Carine', created_at: serverTimestamp(),
      },
    });
    await assertFails(agir(CONF_A, { statut: 'DECLAREE', declaration_id: 'd2', cloturee_le: serverTimestamp() }, { type: 'DECLARATION', declaration: declaration(-1) }));
    await assertSucceeds(agir(CONF_A, { statut: 'DECLAREE', declaration_id: 'd2', cloturee_le: serverTimestamp() }, { type: 'DECLARATION', declaration: declaration(0) }));
  });

  test('une déclaration ne peut pas exister sans son alerte, ni viser l’alerte d’un autre EMF', async () => {
    await seed(alerte({ statut: 'EN_ANALYSE' }));
    await assertFails(setDoc(doc(db(CONF_A), 'declarations_soupcon/d2'), {
      emf_id: 'emf-a', alerte_id: 'a1', client_uid: 'client-1', client_nom: 'X', montant_total: 1,
      faits: 'Déclaration isolée, sans mise à jour de l’alerte correspondante dans le même lot.', statut: 'PREPAREE',
      redigee_par: CONF_A.uid, redigee_nom: 'Carine', created_at: serverTimestamp(),
    }));
    await assertFails(priseEnCharge(CONF_B));
  });

  test('le gestionnaire de l’EMF ne traite pas les alertes', async () => {
    await seed();
    await assertFails(priseEnCharge(GESTIONNAIRE_A));
  });

  test('paramètres de détection : fixés par la conformité de l’EMF, avec journal ; lisibles par NTÊMO', async () => {
    await seed();
    await env.withSecurityRulesDisabled((c) => setDoc(doc(c.firestore(), 'emf/emf-a'), { code: 'emf-a' }));
    const ecrireParams = (u, emf = 'emf-a') => {
      const fs = db(u);
      const lot = writeBatch(fs);
      const audit = doc(collection(fs, 'journal_audit'));
      lot.set(audit, { horodatage: serverTimestamp(), acteur_type: 'PERSONNEL', acteur_id: u.uid, action: 'REGLES_LBC_MODIFIEES', objet_type: 'REGLES_LBC', objet_id: 'emf-a', emf_id: emf });
      lot.set(doc(fs, 'emf/emf-a/regles_lbc/parametres'), { regles: { MONTANT_ELEVE: { actif: true, seuil: 3000000 } }, updated_at: serverTimestamp(), updated_by: u.uid, audit_id: audit.id });
      return lot.commit();
    };
    await assertSucceeds(ecrireParams(CONF_A));
    await assertFails(ecrireParams(GESTIONNAIRE_A));
    await assertSucceeds(getDoc(doc(db(ADMIN), 'emf/emf-a/regles_lbc/parametres')));
    await assertFails(getDoc(doc(db(GESTIONNAIRE_A), 'emf/emf-a/regles_lbc/parametres')));
  });
});

describe('Ambassadeurs et parrainage', () => {
  const COMMERCIAL = { uid: 'commercial', claims: { roles: ['COMMERCIAL_NTEMO'], emf_id: null } };
  const amb = (u, extra = {}) => ({
    code: 'GRACE24', nom: 'MBEMBA', prenoms: 'Grâce', telephone: '+242 06 444 55 66', zone: 'Brazzaville Nord',
    statut: 'ACTIF', prime_par_client: 500, created_at: serverTimestamp(), updated_at: serverTimestamp(), updated_by: u.uid, ...extra,
  });
  const ecrire = (u, d, code = 'GRACE24') => {
    const fs = db(u);
    const lot = writeBatch(fs);
    const audit = doc(collection(fs, 'journal_audit'));
    lot.set(audit, { horodatage: serverTimestamp(), acteur_type: 'PERSONNEL', acteur_id: u.uid, action: 'AMBASSADEUR_AJOUTE', objet_type: 'AMBASSADEUR', objet_id: code });
    lot.set(doc(fs, `ambassadeurs/${code}`), { ...d, audit_id: audit.id });
    return lot.commit();
  };

  test('le commercial NTÊMO ajoute un ambassadeur, avec journal', async () => {
    await assertSucceeds(ecrire(COMMERCIAL, amb(COMMERCIAL)));
  });

  test('refus : code mal formé, code différent de l’identifiant, prime négative, support NTÊMO, gestionnaire EMF', async () => {
    await assertFails(ecrire(COMMERCIAL, amb(COMMERCIAL, { code: 'grace' }), 'grace'));
    await assertFails(ecrire(COMMERCIAL, amb(COMMERCIAL, { code: 'AUTRE1' })));
    await assertFails(ecrire(COMMERCIAL, amb(COMMERCIAL, { prime_par_client: -1 })));
    await assertFails(ecrire(SUPPORT, amb(SUPPORT)));
    await assertFails(ecrire(GESTIONNAIRE_A, amb(GESTIONNAIRE_A)));
  });

  test('modification : la date de création ne change pas ; aucune suppression', async () => {
    await env.withSecurityRulesDisabled((c) => setDoc(doc(c.firestore(), 'ambassadeurs/GRACE24'), { ...amb(COMMERCIAL), created_at: new Date('2026-01-01'), updated_at: new Date() }));
    await assertFails(ecrire(COMMERCIAL, amb(COMMERCIAL, { statut: 'SUSPENDU' })));
    await assertSucceeds(ecrire(COMMERCIAL, amb(COMMERCIAL, { statut: 'SUSPENDU', created_at: new Date('2026-01-01') })));
    const fs = db(SUPER_ADMIN);
    const lot = writeBatch(fs);
    lot.delete(doc(fs, 'ambassadeurs/GRACE24'));
    await assertFails(lot.commit());
  });

  test('lecture : personnel NTÊMO et auditeur ; pas les EMF', async () => {
    await env.withSecurityRulesDisabled((c) => setDoc(doc(c.firestore(), 'ambassadeurs/GRACE24'), { code: 'GRACE24' }));
    await assertSucceeds(getDoc(doc(db(SUPPORT), 'ambassadeurs/GRACE24')));
    await assertSucceeds(getDoc(doc(db(AUDITEUR), 'ambassadeurs/GRACE24')));
    await assertFails(getDoc(doc(db(GESTIONNAIRE_A), 'ambassadeurs/GRACE24')));
  });
});
