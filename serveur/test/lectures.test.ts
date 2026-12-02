import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { AccesRefuse, emfDuGestionnaire, estAdminNtemo, lireJeton, masquerNumero, perimetreFacturation, perimetreRegistre, peutSuperviser } from '../src/acces.ts';
import { creerPool, enTransaction, migrer, type Pool } from '../src/base.ts';
import { comptesEmf, detailOperation, operations, supervision } from '../src/lectures.ts';
import { demanderDepotMobileMoney, demanderRetraitMobileMoney, ouvrirCompte, traiterConfirmation, type Compte } from '../src/registre.ts';
import { demarrerPostgres, type PgTemporaire } from './pgTemporaire.ts';

describe('Accès au registre (pur)', () => {
  const j = (roles: string[], emf_id: string | null = null) => ({ uid: 'u', roles, emf_id });

  test('gestionnaire : son EMF seulement, numéros complets', () => {
    assert.deepEqual(perimetreRegistre(j(['GESTIONNAIRE_EMF'], 'emf-a'), null), { emfId: 'emf-a', masquerNumeros: false });
    assert.deepEqual(perimetreRegistre(j(['GESTIONNAIRE_EMF'], 'emf-a'), 'emf-a'), { emfId: 'emf-a', masquerNumeros: false });
    assert.throws(() => perimetreRegistre(j(['GESTIONNAIRE_EMF'], 'emf-a'), 'emf-b'), AccesRefuse);
    assert.throws(() => perimetreRegistre(j(['GESTIONNAIRE_EMF'], null), null), AccesRefuse);
  });

  test('NTÊMO : tous les EMF, numéros masqués ; auditeur : tout ; autres rôles refusés', () => {
    assert.deepEqual(perimetreRegistre(j(['ADMIN_NTEMO']), null), { emfId: null, masquerNumeros: true });
    assert.deepEqual(perimetreRegistre(j(['SUPER_ADMIN']), 'emf-b'), { emfId: 'emf-b', masquerNumeros: true });
    assert.deepEqual(perimetreRegistre(j(['AUDITEUR']), null), { emfId: null, masquerNumeros: false });
    for (const r of ['SUPPORT_NTEMO', 'COMMERCIAL_NTEMO', 'VALIDEUR_EMF', 'CONFORMITE_EMF']) {
      assert.throws(() => perimetreRegistre(j([r], 'emf-a'), null), AccesRefuse, r);
    }
    assert.equal(peutSuperviser(j(['ADMIN_NTEMO'])), true);
    assert.equal(peutSuperviser(j(['GESTIONNAIRE_EMF'], 'emf-a')), false);
  });

  test('rapprochement : écriture réservée au gestionnaire de l’EMF', () => {
    assert.equal(emfDuGestionnaire(j(['GESTIONNAIRE_EMF'], 'emf-a')), 'emf-a');
    for (const r of ['ADMIN_NTEMO', 'SUPER_ADMIN', 'AUDITEUR', 'VALIDEUR_EMF', 'CONFORMITE_EMF']) {
      assert.throws(() => emfDuGestionnaire(j([r], 'emf-a')), AccesRefuse, r);
    }
  });

  test('facturation : NTÊMO tout, gestionnaire son EMF sans brouillons, auditeur sans brouillons, autres refusés', () => {
    assert.deepEqual(perimetreFacturation(j(['ADMIN_NTEMO']), null), { emfId: null, masquerBrouillons: false });
    assert.deepEqual(perimetreFacturation(j(['GESTIONNAIRE_EMF'], 'emf-a'), null), { emfId: 'emf-a', masquerBrouillons: true });
    assert.throws(() => perimetreFacturation(j(['GESTIONNAIRE_EMF'], 'emf-a'), 'emf-b'), AccesRefuse);
    assert.deepEqual(perimetreFacturation(j(['AUDITEUR']), 'emf-b'), { emfId: 'emf-b', masquerBrouillons: true });
    for (const r of ['SUPPORT_NTEMO', 'COMMERCIAL_NTEMO', 'VALIDEUR_EMF', 'CONFORMITE_EMF']) assert.throws(() => perimetreFacturation(j([r], 'emf-a'), null), AccesRefuse, r);
    assert.equal(estAdminNtemo(j(['SUPER_ADMIN'])), true);
    assert.equal(estAdminNtemo(j(['AUDITEUR'])), false);
  });

  test('jeton absent ou mal formé', () => {
    assert.throws(() => lireJeton(undefined), AccesRefuse);
    assert.deepEqual(lireJeton({ uid: 'x', token: { roles: 'ADMIN_NTEMO', emf_id: 42 } }), { uid: 'x', roles: [], emf_id: null });
  });

  test('masquage des numéros', () => {
    assert.equal(masquerNumero('+242 06 111 22 33'), '•••• 22 33');
    assert.equal(masquerNumero('123'), '••••');
    assert.equal(masquerNumero(null), null);
  });
});

describe('Lectures du registre', () => {
  let pg: PgTemporaire;
  let pool: Pool;
  const ref = (p: string) => `${p}-${randomUUID()}`;
  const CLIENT = { type: 'UTILISATEUR', id: 'client' } as const;
  let compteA: Compte;
  let depotReussi: string;
  let retraitEchoue: string;

  before(async () => {
    pg = await demarrerPostgres();
    pool = creerPool(pg.url);
    await migrer(pool);
    const ouvrir = (emfId: string, uid: string) =>
      enTransaction(pool, (c) => ouvrirCompte(c, { emfId, type: 'EPARGNE_CLIENT', titulaireType: 'UTILISATEUR', titulaireId: uid }));
    compteA = await ouvrir('emf-a', 'client-a');
    const compteB = await ouvrir('emf-b', 'client-b');
    const depot = async (cpt: Compte, montant: number, frais: number, numero: string, ok: boolean | null) => {
      const { operation } = await demanderDepotMobileMoney(pool, {
        reference: ref('dep'), emfId: cpt.emf_id, operateur: 'MTN', numero, compteClientId: cpt.id, montant, frais, initiateur: CLIENT,
      });
      if (ok !== null)
        await traiterConfirmation(pool, { operateur: 'MTN', refExterne: ref('MP'), operationId: operation.id, statut: ok ? 'SUCCES' : 'ECHEC', montant, signatureValide: true, payload: {}, motif: 'Solde opérateur insuffisant' });
      return operation.id;
    };
    depotReussi = await depot(compteA, 100000, 1000, '+242 06 111 22 33', true);
    await depot(compteA, 5000, 0, '+242 06 111 22 33', false);
    await depot(compteB, 70000, 0, '+242 05 999 88 77', true);
    const { operation } = await demanderRetraitMobileMoney(pool, {
      reference: ref('ret'), emfId: 'emf-a', operateur: 'MTN', numero: '+242 06 111 22 33', compteClientId: compteA.id, montant: 20000, frais: 500, initiateur: CLIENT,
    });
    retraitEchoue = operation.id;
    await traiterConfirmation(pool, { operateur: 'MTN', refExterne: ref('MP'), operationId: retraitEchoue, statut: 'ECHEC', montant: 20000, signatureValide: true, payload: {}, motif: 'Numéro inactif' });
    // Une fausse confirmation (signature invalide) : à signaler, sans effet.
    await traiterConfirmation(pool, { operateur: 'MTN', refExterne: 'FAUX-1', operationId: depotReussi, statut: 'SUCCES', montant: 100000, signatureValide: false, payload: {} });
  });
  after(async () => {
    await pool?.end();
    await pg?.arreter();
  });

  const GEST_A = { emfId: 'emf-a', masquerNumeros: false };
  const NTEMO = { emfId: null, masquerNumeros: true };
  const aujourdhui = new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Brazzaville' }).format(new Date());

  test('comptes d’un EMF : encours des clients, trésorerie et produits cohérents', async () => {
    const { comptes, totaux } = await comptesEmf(pool, 'emf-a');
    assert.ok(comptes.every((c) => c.titulaire_id !== 'client-b'), 'aucun compte de l’autre EMF');
    // Dépôt 100 000 dont 1 000 de frais ; retrait échoué : réservation libérée.
    assert.equal(comptes.find((c) => c.id === compteA.id)?.solde, 99000);
    assert.equal(totaux.encours_clients, 99000);
    assert.equal(totaux.tresorerie, 100000);
    assert.equal(totaux.produits, 1000);
    // Actif = passif + produits : l'argent reçu est entièrement expliqué.
    assert.equal(totaux.tresorerie, totaux.encours_clients + totaux.produits);
  });

  test('opérations : périmètre, filtres, titulaire, pagination', async () => {
    const tout = await operations(pool, GEST_A, {});
    assert.ok(tout.operations.length >= 5);
    assert.ok(tout.operations.every((o) => o.emf_id === 'emf-a'));
    assert.ok(tout.operations.some((o) => o.titulaire_id === 'client-a'));
    const echecs = await operations(pool, GEST_A, { statut: 'ECHOUEE' });
    assert.deepEqual(echecs.operations.map((o) => o.motif_echec).sort(), ['Numéro inactif', 'Solde opérateur insuffisant']);
    const p1 = await operations(pool, GEST_A, { limite: 2 });
    assert.equal(p1.suite, true);
    const p2 = await operations(pool, GEST_A, { limite: 2, apres: p1.operations[1].id });
    assert.ok(p2.operations.every((o) => !p1.operations.some((x) => x.id === o.id)), 'pages disjointes');
    const parNumero = await operations(pool, GEST_A, { recherche: '22 33' });
    assert.ok(parNumero.operations.length >= 3);
    const hier = new Date(Date.now() - 2 * 86400000).toISOString().slice(0, 10);
    assert.equal((await operations(pool, GEST_A, { du: hier, au: hier })).operations.length, 0);
    assert.ok((await operations(pool, GEST_A, { du: aujourdhui, au: aujourdhui })).operations.length >= 5);
  });

  test('NTÊMO : tous les EMF, numéros masqués, pas de recherche par numéro', async () => {
    const { operations: ops } = await operations(pool, NTEMO, { type: 'DEPOT_MM' });
    assert.deepEqual([...new Set(ops.map((o) => o.emf_id))].sort(), ['emf-a', 'emf-b']);
    assert.ok(ops.every((o) => o.numero_mobile_money?.startsWith('••••')));
    assert.equal((await operations(pool, NTEMO, { recherche: '111 22 33' })).operations.length, 0);
  });

  test('détail : mouvements, écritures, confirmations, opérations liées ; hors périmètre = introuvable', async () => {
    const d = await detailOperation(pool, GEST_A, depotReussi);
    assert.ok(d);
    assert.equal(d.ecritures.length, 3);
    assert.equal(d.ecritures.filter((e) => e.sens === 'DEBIT').reduce((s, e) => s + e.montant, 0), 100000);
    assert.deepEqual(d.confirmations.map((c) => c.resultat), ['CREDITE']);
    const r = await detailOperation(pool, GEST_A, retraitEchoue);
    // Le retrait ne mouvemente que des comptes de l'EMF : le client est retrouvé par sa réservation.
    assert.equal(r?.operation.titulaire_id, 'client-a');
    const duClient = await operations(pool, GEST_A, { titulaireId: 'client-a', type: 'RETRAIT_MM' });
    assert.deepEqual(duClient.operations.map((o) => o.id), [retraitEchoue]);
    assert.deepEqual(r?.liees.map((o) => o.type).sort(), ['LIBERATION_RESERVATION', 'RESERVATION_RETRAIT']);
    assert.equal(await detailOperation(pool, { emfId: 'emf-b', masquerNumeros: false }, depotReussi), null);
    assert.equal(await detailOperation(pool, GEST_A, 'pas-un-uuid'), null);
  });

  test('supervision : volumes par EMF, échecs, confirmations suspectes, intégrité', async () => {
    const s = await supervision(pool, NTEMO, aujourdhui, aujourdhui);
    const a = s.parEmf.find((x) => x.emf_id === 'emf-a');
    assert.deepEqual(a, { emf_id: 'emf-a', reussies: 1, echouees: 2, en_attente: 0, volume_depots: 100000, volume_retraits: 0, frais: 1000 });
    assert.equal(s.parJour.length, 1);
    assert.equal(s.parJour[0].volume, 170000);
    assert.deepEqual(s.echecs.map((e) => e.motif).sort(), ['Numéro inactif', 'Solde opérateur insuffisant']);
    assert.deepEqual(s.confirmationsSuspectes.map((c) => c.resultat), ['SIGNATURE_INVALIDE']);
    assert.deepEqual(s.integrite, []);
    assert.deepEqual(s.attentesAnormales, []);
    const b = await supervision(pool, { emfId: 'emf-b', masquerNumeros: false }, aujourdhui, aujourdhui);
    assert.deepEqual(b.parEmf.map((x) => x.emf_id), ['emf-b']);
  });
});
