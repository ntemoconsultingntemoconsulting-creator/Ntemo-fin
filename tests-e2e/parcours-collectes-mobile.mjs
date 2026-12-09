// Parcours « collectes » de l'application mobile, joué contre les émulateurs comme l'application
// [COT-01..06, RG-05, RG-07] :
// - Awa crée une collecte (mariage) et désigne Ben comme validateur (validateur inconnu, non vérifié
//   ou elle-même : refusé) ; un double appui ne crée rien de plus ;
// - Clé voit la collecte avec le code et contribue anonymement depuis son épargne (code PIN exigé) ;
//   Ben et Awa contribuent aussi ; un client étranger à la collecte ne la voit pas ;
// - retraits : demandés par la trésorière seulement, refusés par le validateur, puis payés sur son
//   épargne moins 1 % de commission ; au-delà du seuil de l'EMF, l'EMF approuve (ou refuse) aussi ;
// - clôture : plus de contributions ; le dernier retrait vide la collecte, qui passe « soldée » ;
// - total masqué aux contributeurs si la créatrice le choisit.
// Prérequis : émulateurs démarrés, seeds exécutés, site en mode émulateur (BASE_URL).

import { exigerEmulateurs } from './garde.mjs';
import { clientVerifie, connexionTelephone, echouer, FIRESTORE, json, ok, owner, reference, reussir, solde, suffixe, verifier } from './outils-client.mjs';

await exigerEmulateurs(process.env.BASE_URL ?? 'http://localhost:5173');

const [awa, ben, cle, dan] = [await clientVerifie('061', 'Awa'), await clientVerifie('052', 'Ben'), await clientVerifie('063', 'Clé'), await clientVerifie('054', 'Dan')];
const plus242 = (c) => `+242${c.numero}`;
const attendre = async (condition, message) => {
  for (let i = 0; i < 40; i++) {
    const r = await condition();
    if (r) return r;
    await new Promise((x) => setTimeout(x, 500));
  }
  verifier(false, message);
};
const vue = async (qui, id) => (await reussir(qui, 'clientCollectes')).collectes.find((c) => c.id === id);

// Client inscrit mais pas encore vérifié : il ne peut pas être validateur.
const nouveau = await connexionTelephone(`+24206${suffixe}9`);
await reussir(nouveau, 'clientInscrire', {
  emf_id: 'emf-demo', nom: 'NONVERIFIE', prenoms: 'Eli', date_naissance: '1992-01-10', sexe: 'M', ville: 'Brazzaville',
  acceptations: { CGU: 'demo-cgu-v1', CONFIDENTIALITE: 'demo-confidentialite-v1' },
});

// ---------- Création ----------
const base = { titre: 'Mariage de Grâce et Paul', categorie: 'MARIAGE', description: 'Pour la salle et l’orchestre.', montant_objectif: 200000, afficher_montants: true };
await echouer(awa, 'clientCreerCollecte', { ...base, reference: reference(), validateur_telephone: plus242(awa) }, /autre personne que vous/);
await echouer(awa, 'clientCreerCollecte', { ...base, reference: reference(), validateur_telephone: '+242069999999' }, /Aucun client de votre établissement/);
await echouer(awa, 'clientCreerCollecte', { ...base, reference: reference(), validateur_telephone: `+24206${suffixe}9` }, /vérifier son identité/);
const refCreation = reference();
let c = await reussir(awa, 'clientCreerCollecte', { ...base, reference: refCreation, validateur_telephone: plus242(ben) });
const ID = c.id;
const rejeu = await reussir(awa, 'clientCreerCollecte', { ...base, reference: refCreation, validateur_telephone: plus242(ben) });
verifier(rejeu.id === ID && c.role === 'TRESORIER' && c.statut === 'OUVERTE' && c.validateur === ben.nom && c.taux_commission === 1 && /^[A-Z0-9]{8}$/.test(c.code_invitation), `création : ${JSON.stringify(c)}`);
verifier((await vue(ben, ID))?.role === 'VALIDATEUR', 'Ben voit la collecte comme validateur');
ok(`Awa crée « ${base.titre} » (code ${c.code_invitation}), Ben validateur ; validateur inconnu, non vérifié ou elle-même : refusé ; double appui sans doublon`);

// ---------- Contributions ----------
const apercu = await reussir(cle, 'clientApercuCollecte', { code: c.code_invitation.toLowerCase() });
verifier(apercu.id === ID && apercu.ouverte && apercu.total === 0 && !apercu.deja_membre && apercu.tresorier === awa.nom, `aperçu : ${JSON.stringify(apercu)}`);
await echouer(cle, 'clientContribuer', { code: c.code_invitation, reference: reference(), montant: 40000, pin: '0000' }, /Code PIN incorrect/);
await echouer(cle, 'clientContribuer', { code: c.code_invitation, reference: reference(), montant: 60000 }, /insuffisant/i);
const refCle = reference();
c = await reussir(cle, 'clientContribuer', { code: c.code_invitation, reference: refCle, montant: 40000, anonyme: true });
await reussir(cle, 'clientContribuer', { code: c.code_invitation, reference: refCle, montant: 40000, anonyme: true });
verifier(c.role === 'CONTRIBUTEUR' && c.mes_contributions === 40000 && c.total === 40000 && c.solde === null, `vue de Clé : ${JSON.stringify(c)}`);
verifier((await solde(cle)) === 10000, 'épargne de Clé débitée une seule fois');
await reussir(ben, 'clientContribuer', { collecte_id: ID, reference: reference(), montant: 30000, anonyme: false });
c = await reussir(awa, 'clientContribuer', { collecte_id: ID, reference: reference(), montant: 40000, anonyme: false });
verifier(c.total === 110000 && c.solde === 110000 && c.nb_contributeurs === 3 && c.progression === 55, `après 3 contributions : ${JSON.stringify(c)}`);
const noms = c.contributions.map((x) => x.nom);
verifier(noms.includes('Anonyme') && noms.includes(ben.nom) && !noms.includes(cle.nom), `noms vus par Awa : ${noms}`);
verifier((await vue(cle, ID)).contributions.find((x) => x.moi)?.nom === cle.nom, 'Clé voit son propre nom');
await echouer(dan, 'clientContribuer', { collecte_id: ID, reference: reference(), montant: 1000 }, 'NOT_FOUND');
verifier(!(await reussir(dan, 'clientCollectes')).collectes.some((x) => x.id === ID), 'Dan ne voit pas la collecte');
ok('Clé contribue 40 000 anonymement avec le code (PIN exigé, rejeu sans doublon), Ben 30 000, Awa 40 000 : 110 000 collectés (55 %) ; le nom de Clé est caché aux autres ; Dan ne voit rien');

// ---------- Retraits : trésorière + validateur ----------
await echouer(cle, 'clientDemanderRetrait', { collecte_id: ID, reference: reference(), montant: 10000, motif: 'Salle' }, /Seul le trésorier/);
await echouer(awa, 'clientDemanderRetrait', { collecte_id: ID, reference: reference(), montant: 109000, motif: 'Salle' }, /avec la commission de 1 %/);
c = await reussir(awa, 'clientDemanderRetrait', { collecte_id: ID, reference: reference(), montant: 10000, motif: 'Acompte de la salle' });
let r = c.retraits[0];
verifier(r.statut === 'VALIDE_TRESORIER' && r.commission === 100 && !c.peut_retirer, `demande : ${JSON.stringify(c.retraits)}`);
await echouer(awa, 'clientDemanderRetrait', { collecte_id: ID, reference: reference(), montant: 1000, motif: 'Autre' }, /attend déjà/);
await echouer(awa, 'clientDeciderRetrait', { collecte_id: ID, retrait_id: r.id, approuver: true }, /Seul le validateur/);
await echouer(ben, 'clientDeciderRetrait', { collecte_id: ID, retrait_id: r.id, approuver: false, motif: '' }, /pourquoi/);
c = await reussir(ben, 'clientDeciderRetrait', { collecte_id: ID, retrait_id: r.id, approuver: false, motif: 'Devis pas encore reçu' });
verifier(c.retraits[0].statut === 'REJETE' && /Devis pas encore reçu/.test(c.retraits[0].motif_rejet) && c.solde === 110000, `refus : ${JSON.stringify(c.retraits[0])}`);
ok('retrait demandé par Awa seule (Clé refusée, montant au-delà du solde avec la commission refusé) ; Awa ne peut pas l’approuver elle-même ; Ben le refuse avec un motif');

const avantAwa = await solde(awa);
c = await reussir(awa, 'clientDemanderRetrait', { collecte_id: ID, reference: reference(), montant: 10000, motif: 'Acompte de la salle' });
r = c.retraits.find((x) => x.statut === 'VALIDE_TRESORIER');
await echouer(ben, 'clientDeciderRetrait', { collecte_id: ID, retrait_id: r.id, approuver: true, pin: '0000' }, /Code PIN incorrect/);
c = await reussir(ben, 'clientDeciderRetrait', { collecte_id: ID, retrait_id: r.id, approuver: true });
await echouer(ben, 'clientDeciderRetrait', { collecte_id: ID, retrait_id: r.id, approuver: true }, /déjà été traité/);
verifier(c.retraits.find((x) => x.id === r.id).statut === 'EXECUTE' && c.solde === 99900, `retrait payé : ${JSON.stringify(c)}`);
verifier((await solde(awa)) === avantAwa + 10000, 'épargne d’Awa créditée du montant net');
const lignes = (await reussir(awa, 'clientCompte')).operations.filter((o) => o.type === 'RETRAIT_COLLECTE');
verifier(lignes.length === 1 && lignes[0].libelle === 'Retrait d’une collecte' && Number(lignes[0].effet) === 10000, `historique d’Awa : ${JSON.stringify(lignes)}`);
ok('Ben approuve avec son code PIN : 10 000 sur l’épargne d’Awa, 100 de commission pour l’EMF (10 100 prélevés) ; « Retrait d’une collecte » dans son historique');

// ---------- Au-delà du seuil de l'EMF ----------
const EMF = `${FIRESTORE}/emf/emf-demo`;
const seuil = async (v) => {
  const x = await fetch(`${EMF}?updateMask.fieldPaths=parametres.seuil_retrait_double_validation`, {
    method: 'PATCH', headers: owner, body: JSON.stringify({ fields: { parametres: { mapValue: { fields: { seuil_retrait_double_validation: { integerValue: String(v) } } } } } }),
  });
  verifier(x.ok, `seuil : ${x.status}`);
};
const validation = async (id, champs) => {
  const masque = Object.keys(champs).map((k) => `updateMask.fieldPaths=${k}`).join('&');
  const fields = Object.fromEntries(Object.entries(champs).map(([k, v]) => [k, { stringValue: v }]));
  const x = await fetch(`${FIRESTORE}/validations/${id}?${masque}`, { method: 'PATCH', headers: owner, body: JSON.stringify({ fields }) });
  verifier(x.ok, `validation ${id} : ${x.status}`);
};
await seuil(5000);
try {
  c = await reussir(awa, 'clientDemanderRetrait', { collecte_id: ID, reference: reference(), montant: 6000, motif: 'Orchestre' });
  r = c.retraits.find((x) => x.statut === 'VALIDE_TRESORIER');
  c = await reussir(ben, 'clientDeciderRetrait', { collecte_id: ID, retrait_id: r.id, approuver: true });
  verifier(c.retraits.find((x) => x.id === r.id).statut === 'VALIDE' && c.solde === 99900, `transmis à l’EMF : ${JSON.stringify(c.retraits[0])}`);
  const demande = await json(await fetch(`${FIRESTORE}/validations/colret-${r.id}`, { headers: owner }));
  const f = demande.corps.fields;
  verifier(f.type.stringValue === 'RETRAIT_COLLECTE' && f.statut.stringValue === 'EN_ATTENTE' && Number(f.montant.integerValue) === 6060 && f.objet.mapValue.fields.beneficiaire_uid.stringValue === awa.uid, `demande à l’EMF : ${JSON.stringify(f)}`);
  const avant = await solde(awa);
  await validation(`colret-${r.id}`, { statut: 'APPROUVEE' });
  c = await attendre(async () => {
    const v = await vue(awa, ID);
    return v.retraits.find((x) => x.id === r.id).statut === 'EXECUTE' ? v : null;
  }, 'le retrait approuvé par l’EMF devait être payé');
  verifier(c.solde === 93840 && (await solde(awa)) === avant + 6000, `après l’EMF : solde ${c.solde}`);
  ok('au-delà du seuil de l’EMF (5 000 pour le test) : après Ben, la demande part dans « Validations » du portail (6 060) ; approuvée, 6 000 arrivent chez Awa');

  c = await reussir(awa, 'clientDemanderRetrait', { collecte_id: ID, reference: reference(), montant: 8000, motif: 'Traiteur' });
  r = c.retraits.find((x) => x.statut === 'VALIDE_TRESORIER');
  await reussir(ben, 'clientDeciderRetrait', { collecte_id: ID, retrait_id: r.id, approuver: true });
  await validation(`colret-${r.id}`, { statut: 'REJETEE', motif_rejet: 'Facture du traiteur manquante' });
  c = await vue(awa, ID);
  const rejete = c.retraits.find((x) => x.id === r.id);
  verifier(rejete.statut === 'REJETE' && /établissement : Facture du traiteur manquante/.test(rejete.motif_rejet) && c.solde === 93840 && c.peut_retirer, `refus de l’EMF : ${JSON.stringify(rejete)}`);
  ok('l’EMF refuse un autre retrait : « Refusé par l’établissement : Facture du traiteur manquante », rien ne sort, un nouveau retrait est possible');
} finally {
  await seuil(100000);
}

// ---------- Clôture ----------
await echouer(cle, 'clientCloturerCollecte', { collecte_id: ID }, /Seul le trésorier/);
c = await reussir(awa, 'clientCloturerCollecte', { collecte_id: ID });
verifier(c.statut === 'CLOTUREE' && !c.ouverte && c.peut_retirer, `clôture : ${JSON.stringify(c)}`);
await echouer(cle, 'clientContribuer', { collecte_id: ID, reference: reference(), montant: 1000 }, /ne reçoit plus/);
// 92 911 nets + 929 de commission = 93 840 : la collecte est vidée.
c = await reussir(awa, 'clientDemanderRetrait', { collecte_id: ID, reference: reference(), montant: 92911, motif: 'Solde pour la fête' });
r = c.retraits.find((x) => x.statut === 'VALIDE_TRESORIER');
verifier(r.commission === 929, `commission : ${r.commission}`);
c = await reussir(ben, 'clientDeciderRetrait', { collecte_id: ID, retrait_id: r.id, approuver: true });
verifier(c.statut === 'SOLDEE' && c.solde === 0 && !c.peut_retirer, `après le dernier retrait : ${JSON.stringify(c)}`);
ok('Awa clôt la collecte (plus de contributions) ; le dernier retrait (92 911 + 929 de commission) la vide : « Soldée »');

// ---------- Total masqué aux contributeurs ----------
const discrete = await reussir(awa, 'clientCreerCollecte', { titre: 'Deuil de Maman Louise', categorie: 'DEUIL', afficher_montants: false, reference: reference(), validateur_telephone: plus242(ben) });
const ap = await reussir(dan, 'clientApercuCollecte', { code: discrete.code_invitation });
verifier(ap.total === null && ap.progression === null, `aperçu masqué : ${JSON.stringify(ap)}`);
await reussir(dan, 'clientContribuer', { code: discrete.code_invitation, reference: reference(), montant: 5000 });
await reussir(ben, 'clientContribuer', { collecte_id: discrete.id, reference: reference(), montant: 7000 });
const vueDan = await vue(dan, discrete.id);
verifier(vueDan.total === null && vueDan.mes_contributions === 5000 && vueDan.contributions.length === 1 && vueDan.contributions[0].moi, `vue de Dan : ${JSON.stringify(vueDan)}`);
verifier((await vue(ben, discrete.id)).total === 12000, 'le validateur voit le total');
ok('collecte au total masqué : Dan ne voit que ses 5 000 ; Awa et Ben voient 12 000');

// ---------- Journal ----------
const journal = await json(await fetch(`${FIRESTORE}:runQuery`, {
  method: 'POST', headers: owner,
  body: JSON.stringify({ structuredQuery: { from: [{ collectionId: 'journal_audit' }], where: { fieldFilter: { field: { fieldPath: 'emf_id' }, op: 'EQUAL', value: { stringValue: 'emf-demo' } } } } }),
}));
const actions = new Set(journal.corps.filter((x) => x.document).map((x) => x.document.fields.action.stringValue));
for (const a of ['CLIENT_COLLECTE_CREEE', 'CLIENT_COLLECTE_CONTRIBUTION', 'CLIENT_COLLECTE_RETRAIT_DEMANDE', 'CLIENT_COLLECTE_RETRAIT_REFUSE', 'CLIENT_COLLECTE_RETRAIT_PAYE', 'CLIENT_COLLECTE_RETRAIT_A_VALIDER', 'CLIENT_COLLECTE_CLOSE']) {
  verifier(actions.has(a), `journal d'audit sans ${a}`);
}
ok('journal d’audit : création, contributions, demandes, refus, paiements, transmission à l’EMF, clôture');

console.log('\nParcours collectes mobile : tout est conforme.');
