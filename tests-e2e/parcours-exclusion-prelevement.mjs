// Parcours « prélèvement automatique et exclusion après retards » (décision du 24/12/2026), avec les
// appels de l'application Flutter. Quatre clients vérifiés montent une tontine. On vérifie :
// - le prélèvement automatique s'active avec le PIN (et seulement avec), prélève aussitôt la
//   cotisation due, prévient le membre, se coupe sans PIN ;
// - après des retards (calendrier reculé), le créateur seul voit les exclusions proposées, exclut un
//   membre pas encore servi ou en garde un autre ; il ne peut pas s'exclure lui-même ;
// - l'exclu ne cotise plus, son tour disparaît, la cagnotte suivante est recalculée ; l'exclu et les
//   autres membres sont prévenus.
// L'offre Gratuit est remise en état à la fin.
// Prérequis : émulateurs démarrés, seeds exécutés, site en mode émulateur (BASE_URL).
import { exigerEmulateurs } from './garde.mjs';
import { clientVerifie, echouer, FIRESTORE, jour, json, ok, owner, reussir, reference, solde, verifier } from './outils-client.mjs';

const BASE = process.env.BASE_URL ?? 'http://localhost:5173';
await exigerEmulateurs(BASE);
const pause = (ms) => new Promise((r) => setTimeout(r, ms));

const [awa, ben, cle, dan] = [await clientVerifie('061', 'Awa'), await clientVerifie('052', 'Ben'), await clientVerifie('063', 'Clé'), await clientVerifie('054', 'Dan')];
ok('4 clients vérifiés (Awa, Ben, Clé, Dan), 50 000 FCFA d’épargne chacun');

// ---------- Offre Gratuit : droit de créer (remis en état à la fin) ----------
const requete = await json(await fetch(`${FIRESTORE}:runQuery`, {
  method: 'POST', headers: owner,
  body: JSON.stringify({ structuredQuery: { from: [{ collectionId: 'offres' }], where: { fieldFilter: { field: { fieldPath: 'code' }, op: 'EQUAL', value: { stringValue: 'GRATUIT' } } }, limit: 1 } }),
}));
const offreExistante = requete.corps.find?.((x) => x.document)?.document ?? null;
const OFFRE = offreExistante ? `http://127.0.0.1:8080/v1/${offreExistante.name}` : `${FIRESTORE}/offres/test-gratuit-exclusion`;
const droitsAvant = offreExistante?.fields?.droits ?? null;
async function ouvrirOffre() {
  const droits = { ...(droitsAvant?.mapValue?.fields ?? {}), CREER_TONTINE_MAX: { nullValue: null } };
  const r = await fetch(`${OFFRE}?updateMask.fieldPaths=droits&updateMask.fieldPaths=code`, {
    method: 'PATCH', headers: owner, body: JSON.stringify({ fields: { code: { stringValue: 'GRATUIT' }, droits: { mapValue: { fields: droits } } } }),
  });
  verifier(r.ok, `réglage de l’offre : ${r.status}`);
}
async function restaurerOffre() {
  if (!offreExistante) {
    await fetch(OFFRE, { method: 'DELETE', headers: owner });
    return;
  }
  await fetch(`${OFFRE}?updateMask.fieldPaths=droits`, { method: 'PATCH', headers: owner, body: JSON.stringify({ fields: { droits: droitsAvant ?? { mapValue: { fields: {} } } } }) });
}

async function notifications(qui) {
  const r = await json(await fetch(`${FIRESTORE}/utilisateurs/${qui.uid}/notifications?pageSize=200`, { headers: owner }));
  return (r.corps.documents ?? []).map((d) => ({ type: d.fields.type?.stringValue, corps: d.fields.corps?.stringValue }));
}
async function attendre(qui, type, delai = 30000) {
  for (const fin = Date.now() + delai; Date.now() < fin; await pause(500)) {
    const l = (await notifications(qui)).filter((x) => x.type === type);
    if (l.length) return l;
  }
  throw new Error(`${qui.prenom} : notification ${type} attendue`);
}
const sansMontant = (n) => verifier(!/FCFA|\d{3} \d{3}/.test(n.corps), `montant dans « ${n.corps} »`);
const vue = async (qui, id) => (await reussir(qui, 'clientTontines')).tontines.find((x) => x.id === id);

try {
  await ouvrirOffre();
  const t0 = await reussir(awa, 'clientCreerTontine', {
    reference: reference(), nom: 'Tontine du marché', description: null, montant_cotisation: 10000, frequence: 'HEBDOMADAIRE', nb_membres: 4, mode_ordre: 'FIXE',
  });
  const ID = t0.id;
  for (const c of [ben, cle, dan]) {
    await reussir(c, 'clientRejoindreTontine', { code: t0.code_invitation, accepte_reglement: true });
    await reussir(awa, 'clientDeciderMembre', { tontine_id: ID, uid: c.uid, accepter: true });
  }
  for (const c of [awa, ben, cle, dan]) await reussir(c, 'clientVerserGarantie', { tontine_id: ID });
  let v = await reussir(awa, 'clientDemarrerTontine', { tontine_id: ID, date_debut: jour() });
  verifier(v.statut === 'EN_COURS' && v.tours.length === 4 && v.cagnotte === 40000 && v.nb_retards_avant_exclusion === 3, `démarrage : ${JSON.stringify(v)}`);
  ok('« Tontine du marché » : Awa (créatrice), Ben, Clé, Dan ; garanties versées ; 4 tours hebdomadaires de 40 000 à partir d’aujourd’hui ; exclusion possible après 3 retards');

  // ---------- Prélèvement automatique ----------
  await echouer(ben, 'clientPrelevementAuto', { tontine_id: ID, actif: true, pin: null }, /PIN|code/i);
  await echouer(ben, 'clientPrelevementAuto', { tontine_id: ID, actif: true, pin: '0000' }, /PIN|code|incorrect/i);
  verifier((await solde(ben)) === 40000, 'rien de prélevé sans PIN');
  v = await reussir(ben, 'clientPrelevementAuto', { tontine_id: ID, actif: true });
  verifier(v.moi.prelevement_auto === true && v.moi.prochaine_cotisation?.tour === 2, `Ben après activation : ${JSON.stringify(v.moi)}`);
  verifier((await solde(ben)) === 30000, `cotisation du tour 1 prélevée aussitôt : ${await solde(ben)}`);
  const preleve = (await attendre(ben, 'COTISATION_PRELEVEE'))[0];
  sansMontant(preleve);
  verifier(preleve.corps.includes('tour 1'), preleve.corps);
  // Une seconde activation ne prélève rien de plus (même référence que la cotisation).
  await reussir(ben, 'clientPrelevementAuto', { tontine_id: ID, actif: true });
  verifier((await solde(ben)) === 30000, 'pas de double prélèvement');
  v = await reussir(ben, 'clientPrelevementAuto', { tontine_id: ID, actif: false, pin: null });
  verifier(v.moi.prelevement_auto === false, 'coupé sans PIN');
  await reussir(ben, 'clientPrelevementAuto', { tontine_id: ID, actif: true });
  ok('prélèvement automatique : refusé sans PIN ou avec un mauvais PIN ; activé avec le PIN, la cotisation du tour 1 est prélevée aussitôt (notification sans montant), jamais deux fois ; coupé sans PIN, réactivé');

  // ---------- Retards : le calendrier est reculé de 3 jours, Dan n'a pas payé ----------
  await reussir(awa, 'clientCotiser', { tontine_id: ID });
  await reussir(cle, 'clientCotiser', { tontine_id: ID });
  // Seuil ramené à 1 retard pour le test ; tour 1 il y a 3 jours, délai de grâce dépassé hier.
  const r = await fetch(`${FIRESTORE}/tontines/${ID}?updateMask.fieldPaths=date_debut&updateMask.fieldPaths=nb_retards_avant_exclusion`, {
    method: 'PATCH', headers: owner, body: JSON.stringify({ fields: { date_debut: { stringValue: jour(-3) }, nb_retards_avant_exclusion: { integerValue: '1' } } }),
  });
  verifier(r.ok, 'recul du calendrier');
  v = await vue(awa, ID);
  verifier(v.tours[0].statut === 'VERSE', `tour 1 versé (garantie de Dan) : ${JSON.stringify(v.tours[0])}`);
  const proposes = v.exclusions_proposees.map((x) => x.uid);
  verifier(proposes.includes(dan.uid) && !proposes.includes(awa.uid), `exclusions proposées : ${JSON.stringify(v.exclusions_proposees)}`);
  verifier((await vue(ben, ID)).exclusions_proposees.length === 0, 'seule la créatrice voit les exclusions proposées');
  ok('3 jours plus tard : la garantie de Dan a payé le tour 1, versé à Awa ; la créatrice seule voit les exclusions proposées (pas elle-même, déjà servie)');

  // ---------- Décisions de la créatrice ----------
  await echouer(ben, 'clientExclureMembre', { tontine_id: ID, membre_uid: dan.uid }, 'PERMISSION_DENIED');
  await echouer(awa, 'clientExclureMembre', { tontine_id: ID, membre_uid: awa.uid }, /lui-même/);
  v = await reussir(awa, 'clientGarderMembre', { tontine_id: ID, membre_uid: cle.uid });
  verifier(!v.exclusions_proposees.some((x) => x.uid === cle.uid), `Clé gardée : ${JSON.stringify(v.exclusions_proposees)}`);
  v = await reussir(awa, 'clientExclureMembre', { tontine_id: ID, membre_uid: dan.uid });
  verifier(v.tours.length === 3 && v.membres.find((m) => m.exclu)?.nom.startsWith('Dan'), `après exclusion : ${JSON.stringify(v.membres)}`);
  verifier(v.cagnotte === 30000 && v.net_par_tour === 29700, `cagnotte recalculée : ${v.cagnotte} / ${v.net_par_tour}`);
  await echouer(awa, 'clientExclureMembre', { tontine_id: ID, membre_uid: dan.uid }, /plus partie de la rotation/);
  ok('Ben ne peut pas exclure ; Awa ne peut pas s’exclure ; Awa garde Clé (plus proposée) puis exclut Dan : 3 tours au lieu de 4, cagnotte du tour 2 recalculée à 30 000 (29 700 nets)');

  // ---------- Côté de l'exclu et des autres membres ----------
  const vd = await vue(dan, ID);
  verifier(vd.moi.exclu === true && vd.moi.prochaine_cotisation === null && vd.moi.prelevement_auto === false, `Dan : ${JSON.stringify(vd.moi)}`);
  verifier(vd.moi.garantie_a_verser === 0, `Dan n’a plus de garantie à reconstituer : ${vd.moi.garantie_a_verser}`);
  await echouer(dan, 'clientCotiser', { tontine_id: ID }, /exclu/);
  await echouer(dan, 'clientVerserGarantie', { tontine_id: ID }, /exclu/);
  await echouer(dan, 'clientPrelevementAuto', { tontine_id: ID, actif: true }, /ne cotisez plus/);
  sansMontant((await attendre(dan, 'TONTINE_EXCLU'))[0]);
  const autre = (await attendre(ben, 'TONTINE_MEMBRE_EXCLU'))[0];
  verifier(autre.corps.includes('Dan'), autre.corps);
  await attendre(cle, 'TONTINE_MEMBRE_EXCLU');
  verifier(!(await notifications(awa)).some((n) => n.type === 'TONTINE_MEMBRE_EXCLU'), 'la créatrice ne se notifie pas elle-même');
  ok('Dan exclu : plus de cotisation, de garantie à reconstituer ni de prélèvement, il est prévenu ; Ben et Clé sont prévenus (« son tour est retiré »), pas Awa');

  // ---------- Portail : ce que voit l'EMF ----------
  const doc = (await json(await fetch(`${FIRESTORE}/tontines/${ID}`, { headers: owner }))).corps.fields;
  const membreDan = doc.membres.arrayValue.values.map((x) => x.mapValue.fields).find((m) => m.uid.stringValue === dan.uid);
  verifier(membreDan.statut.stringValue === 'EXCLU' && Number(membreDan.exclu_au_tour.integerValue) === 2, `Dan dans Firestore : ${JSON.stringify(membreDan)}`);
  verifier(doc.prelevement_auto_uids.arrayValue.values.map((x) => x.stringValue).join() === ben.uid, 'prélèvement de Ben enregistré');
  ok('Firestore (lu par le portail) : Dan EXCLU à partir du tour 2 ; prélèvement automatique de Ben enregistré');
} finally {
  await restaurerOffre();
}
console.log('\nParcours prélèvement automatique et exclusion : OK');
