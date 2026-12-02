import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { aUneLettrePres, cribler, elementsDuNom, type EntreeListe } from '../src/criblage.ts';

const entree = (id: string, nom_complet: string, extra: Partial<EntreeListe> = {}): EntreeListe => ({
  id, liste: 'SANCTIONS', nom_complet, alias: [], date_naissance: null, actif: true, ...extra,
});
const personne = (prenoms: string, nom: string, date_naissance: string | null = null) => ({ prenoms, nom, date_naissance });

describe('Criblage des listes de sanctions et PPE', () => {
  test('normalisation : accents, apostrophes, tirets, particules', () => {
    assert.deepEqual(elementsDuNom("Jean-Marie N'Guessan de la Croix"), ['JEAN', 'MARIE', 'NGUESSAN', 'CROIX']);
    assert.deepEqual(elementsDuNom('  ÉLODIE   Mbemba '), ['ELODIE', 'MBEMBA']);
  });

  test('distance d’une lettre', () => {
    assert.ok(aUneLettrePres('MOUKALA', 'MOUKALLA'));
    assert.ok(aUneLettrePres('MOUKALA', 'MOUKOLA'));
    assert.ok(!aUneLettrePres('MOUKALA', 'MAKOLLA'));
  });

  test('correspondance forte quel que soit l’ordre ; alias ; faute de frappe = possible', () => {
    const l = [entree('e1', 'MOUKALA Jean Baptiste'), entree('e2', 'Ali Hassan', { alias: ['Abou Moukala'] })];
    assert.deepEqual(cribler(personne('Jean Baptiste', 'Moukala'), l).map((c) => [c.entree_id, c.niveau]), [['e1', 'FORTE']]);
    assert.deepEqual(cribler(personne('Jean Baptiste', 'Moukalla'), l).map((c) => [c.entree_id, c.niveau]), [['e1', 'POSSIBLE']]);
    assert.deepEqual(cribler(personne('Abou', 'MOUKALA'), l).map((c) => [c.entree_id, c.niveau, c.nom_liste]), [['e2', 'FORTE', 'Abou Moukala']]);
  });

  test('pas de correspondance sur un seul élément commun, ni sur deux fautes', () => {
    const l = [entree('e1', 'Jean Moukala')];
    assert.deepEqual(cribler(personne('Jean', 'Mbemba'), l), []);
    assert.deepEqual(cribler(personne('Jeanne', 'Moukalla'), l), [], 'JEAN fait 4 lettres : pas d’approximation');
    assert.deepEqual(cribler(personne('Jean', 'Mokalla'), l), []);
    assert.deepEqual(cribler(personne('Jean Pierre', 'Mbemba'), [entree('e9', 'Pierre')]), [], 'nom listé d’un seul élément');
  });

  test('le client a un nom plus long que la liste : correspondance si tous les éléments listés y sont', () => {
    assert.equal(cribler(personne('Jean Baptiste Marie', 'Moukala'), [entree('e1', 'Jean Moukala')])[0]?.niveau, 'FORTE');
  });

  test('date de naissance : différente = homonyme écarté ; identique = confirmée', () => {
    const l = [entree('e1', 'Jean Moukala', { date_naissance: '1970-05-01' })];
    assert.deepEqual(cribler(personne('Jean', 'Moukala', '1988-02-02'), l), []);
    assert.equal(cribler(personne('Jean', 'Moukalla', '1970-05-01'), l)[0].niveau, 'FORTE');
    assert.equal(cribler(personne('Jean', 'Moukala', null), l)[0].niveau, 'FORTE');
  });

  test('entrées inactives ignorées ; sanctions avant PPE', () => {
    const l = [
      entree('ppe', 'Jean Moukala', { liste: 'PPE' }),
      entree('sanc', 'Moukala Jean'),
      entree('off', 'Jean Moukala', { actif: false }),
    ];
    assert.deepEqual(cribler(personne('Jean', 'Moukala'), l).map((c) => c.entree_id), ['sanc', 'ppe']);
  });
});

describe('Alertes de listes dans le moteur anti-blanchiment', () => {
  /** Faux Firestore en mémoire : juste ce qu'utilise criblerClients. */
  function fauxFirestore(donnees: Record<string, Record<string, Record<string, unknown>>>) {
    const snapDoc = (col: string, id: string) => ({ id, exists: !!donnees[col]?.[id], data: () => donnees[col]?.[id] });
    const requete = (col: string, filtres: [string, unknown][]) => ({
      where: (champ: string, _op: string, v: unknown) => requete(col, [...filtres, [champ, v]]),
      get: async () => {
        const docs = Object.keys(donnees[col] ?? {})
          .filter((id) => filtres.every(([c, v]) => donnees[col][id][c] === v))
          .map((id) => snapDoc(col, id));
        return { empty: docs.length === 0, docs };
      },
    });
    return {
      collection: (col: string) => ({
        ...requete(col, []),
        add: async (x: Record<string, unknown>) => {
          donnees[col] ??= {};
          donnees[col][`auto-${Object.keys(donnees[col]).length + 1}`] = x;
        },
      }),
      doc: (chemin: string) => {
        const [col, id] = chemin.split('/');
        return { get: async () => snapDoc(col, id) };
      },
    };
  }

  test('une alerte par correspondance, gravité selon la liste, jamais deux fois ; autre EMF non concerné', async () => {
    const { criblerClients } = await import('../src/lbc.ts');
    const donnees: Record<string, Record<string, Record<string, unknown>>> = {
      listes_surveillance: {
        s1: { liste: 'SANCTIONS', nom_complet: 'Moukala Jean', alias: [], date_naissance: null, actif: true, source: 'ONU', reference: 'QDi.001' },
        p1: { liste: 'PPE', nom_complet: 'Grace Nkouka', alias: [], date_naissance: null, actif: true, source: 'PPE nationale', reference: null, fonction: 'Député' },
        off: { liste: 'SANCTIONS', nom_complet: 'Sarah Loemba', alias: [], date_naissance: null, actif: false, source: 'UE', reference: null },
      },
      utilisateurs: {
        'client-jean': { emf_id: 'emf-a', prenoms: 'Jean', nom: 'MOUKALA', date_naissance: '1988-04-12' },
        'client-grace': { emf_id: 'emf-a', prenoms: 'Grâce', nom: 'NKOUKA', date_naissance: null },
        'client-sarah': { emf_id: 'emf-a', prenoms: 'Sarah', nom: 'LOEMBA' },
        'client-autre': { emf_id: 'emf-b', prenoms: 'Jean', nom: 'Moukala' },
      },
      alertes_lbc: {},
    };
    const db = fauxFirestore(donnees) as unknown as Parameters<typeof criblerClients>[0];
    const r1 = await criblerClients(db, 'emf-a');
    assert.deepEqual(r1, { nouvellesAlertes: 2, clientsCribles: 3 });
    const alertes = Object.values(donnees.alertes_lbc);
    const jean = alertes.find((a) => a.client_uid === 'client-jean')!;
    assert.equal(jean.regle, 'LISTE_SANCTIONS');
    assert.equal(jean.gravite, 'ELEVEE');
    assert.equal(jean.cle, 'LISTE:s1:client-jean');
    assert.match(String(jean.description), /forte.*Moukala Jean.*sanctions.*ONU.*QDi\.001/);
    const grace = alertes.find((a) => a.client_uid === 'client-grace')!;
    assert.equal(grace.regle, 'PPE');
    assert.equal((grace.correspondance as { fonction: string }).fonction, 'Député');
    // Relancer ne recrée rien ; cibler un client précis fonctionne aussi.
    assert.equal((await criblerClients(db, 'emf-a')).nouvellesAlertes, 0);
    assert.equal((await criblerClients(db, 'emf-b', ['client-autre'])).nouvellesAlertes, 1);
    assert.equal((await criblerClients(db, 'emf-b', ['client-jean'])).clientsCribles, 0, 'un client d’un autre EMF est ignoré');
  });
});
