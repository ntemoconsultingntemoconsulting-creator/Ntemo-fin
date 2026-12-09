// Parcours « tontines dans l'application mobile » (lot mobile 4) : trois clients vérifiés montent une
// tontine avec les appels de l'application Flutter. On vérifie : droit de création selon l'offre,
// invitation par code et règlement, validation des membres par le créateur seul, garanties, démarrage,
// cotisations, versement automatique de chaque tour (commission de l'EMF), puis, en avançant le
// calendrier, retards couverts par la garantie, fin de cycle, pénalités retenues sur la garantie et
// restitutions. L'argent est compté de bout en bout : rien ne se perd. L'offre est remise en état.
// Prérequis : émulateurs démarrés, seeds exécutés, site en mode émulateur (BASE_URL), migration 007.
import { exigerEmulateurs } from './garde.mjs';
import { clientVerifie, echouer, FIRESTORE, jour, ok, owner, reference, reussir, solde, verifier, json } from './outils-client.mjs';

const BASE = process.env.BASE_URL ?? 'http://localhost:5173';
await exigerEmulateurs(BASE);

const awa = await clientVerifie('061', 'Awa');
const ben = await clientVerifie('052', 'Ben');
const cle = await clientVerifie('063', 'Clé');
const dan = await clientVerifie('054', 'Dan');
ok('4 clients vérifiés (Awa, Ben, Clé, Dan), 50 000 FCFA d’épargne chacun');

// ---------- Offre Gratuit : droit de créer une tontine (remis en état à la fin) ----------
const requete = await json(await fetch(`${FIRESTORE}:runQuery`, {
  method: 'POST', headers: owner,
  body: JSON.stringify({ structuredQuery: { from: [{ collectionId: 'offres' }], where: { fieldFilter: { field: { fieldPath: 'code' }, op: 'EQUAL', value: { stringValue: 'GRATUIT' } } }, limit: 1 } }),
}));
const offreExistante = requete.corps.find?.((x) => x.document)?.document ?? null;
const OFFRE = offreExistante ? `http://127.0.0.1:8080/v1/${offreExistante.name}` : `${FIRESTORE}/offres/test-gratuit-tontines`;
const droitsAvant = offreExistante?.fields?.droits ?? null;
async function reglerOffre(max) {
  const droits = { ...(droitsAvant?.mapValue?.fields ?? {}), CREER_TONTINE_MAX: max === null ? { nullValue: null } : { integerValue: String(max) } };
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
const lireTontine = async (id) => (await json(await fetch(`${FIRESTORE}/tontines/${id}`, { headers: owner }))).corps.fields;
const paiementsFirestore = async (id) =>
  ((await json(await fetch(`${FIRESTORE}/tontines/${id}/paiements?pageSize=300`, { headers: owner }))).corps.documents ?? []).map((d) => ({
    type: d.fields.type.stringValue, montant: Number(d.fields.montant.integerValue ?? d.fields.montant.doubleValue), membre: d.fields.membre_uid.stringValue,
  }));

try {
  await reglerOffre(0);
  const vide = await reussir(awa, 'clientTontines');
  verifier(vide.peut_creer === false && vide.creer_max === 0 && vide.tontines.length === 0, `sans droit : ${JSON.stringify(vide)}`);
  const nouvelle = { nom: 'Tontine des voisines', description: 'Pour la rentrée', montant_cotisation: 10000, frequence: 'HEBDOMADAIRE', nb_membres: 4, mode_ordre: 'FIXE' };
  await echouer(awa, 'clientCreerTontine', { ...nouvelle, reference: reference() }, /ne permet pas encore de créer/);
  ok('offre Gratuit sans droit de création : la création est refusée, rejoindre reste possible');

  await reglerOffre(1);
  await echouer(awa, 'clientCreerTontine', { ...nouvelle, nom: 'X', reference: reference() }, /3 à 60/);
  await echouer(awa, 'clientCreerTontine', { ...nouvelle, montant_cotisation: 100, reference: reference() }, /entre 500/);
  const refT = reference();
  const t0 = await reussir(awa, 'clientCreerTontine', { ...nouvelle, reference: refT });
  const t0bis = await reussir(awa, 'clientCreerTontine', { ...nouvelle, reference: refT });
  verifier(t0bis.id === t0.id && t0.statut === 'RECRUTEMENT' && t0.est_createur && t0.membres.length === 1, `création : ${JSON.stringify(t0)}`);
  verifier(t0.montant_garantie === 10000 && t0.taux_commission === 1 && t0.penalite_retard === 500 && t0.delai_grace_jours === 2, `règles : ${JSON.stringify(t0)}`);
  verifier(/^[A-HJ-NP-Z2-9]{8}$/.test(t0.code_invitation), `code : ${t0.code_invitation}`);
  await echouer(awa, 'clientCreerTontine', { ...nouvelle, nom: 'Une autre', reference: reference() }, /permet 1 tontine/);
  const ID = t0.id;
  const CODE = t0.code_invitation;
  ok(`offre à 1 tontine : « ${t0.nom} » créée (code ${CODE}, garantie 10 000, commission 1 %, pénalité 500, grâce 2 jours) ; double appui sans doublon ; une 2e est refusée`);

  // ---------- Invitations ----------
  const apercu = await reussir(ben, 'clientApercuTontine', { code: CODE.toLowerCase().replace(/(....)/, '$1-') });
  verifier(apercu.id === ID && apercu.nb_inscrits === 1 && apercu.createur_nom.startsWith('Awa') && !apercu.deja_membre, `aperçu : ${JSON.stringify(apercu)}`);
  await echouer(ben, 'clientApercuTontine', { code: 'ZZZZ2222' }, /Aucune tontine/);
  await echouer(ben, 'clientRejoindreTontine', { code: CODE }, /règlement/);
  const vueBen = await reussir(ben, 'clientRejoindreTontine', { code: CODE, accepte_reglement: true });
  verifier(vueBen.demande_en_attente && !vueBen.est_membre && vueBen.code_invitation === null && vueBen.demandes.length === 0, `demande de Ben : ${JSON.stringify(vueBen)}`);
  await reussir(cle, 'clientRejoindreTontine', { code: CODE, accepte_reglement: true });
  await reussir(dan, 'clientRejoindreTontine', { code: CODE, accepte_reglement: true });
  ok('Ben, Clé et Dan voient la tontine avec le code (tirets et minuscules acceptés), lisent et acceptent le règlement : demandes envoyées ; sans acceptation, refus');

  await echouer(ben, 'clientDeciderMembre', { tontine_id: ID, uid: cle.uid, accepter: true }, 'PERMISSION_DENIED');
  let vueAwa = (await reussir(awa, 'clientTontines')).tontines.find((x) => x.id === ID);
  verifier(vueAwa.demandes.length === 3 && vueAwa.demandes.some((d) => d.telephone.includes(' ')), `demandes vues par Awa : ${JSON.stringify(vueAwa.demandes)}`);
  await reussir(awa, 'clientDeciderMembre', { tontine_id: ID, uid: ben.uid, accepter: true });
  await reussir(awa, 'clientDeciderMembre', { tontine_id: ID, uid: cle.uid, accepter: true });
  vueAwa = await reussir(awa, 'clientDeciderMembre', { tontine_id: ID, uid: dan.uid, accepter: false });
  verifier(vueAwa.membres.map((m) => m.rang).join() === '1,2,3' && vueAwa.demandes.length === 0, `membres : ${JSON.stringify(vueAwa.membres)}`);
  verifier((await reussir(dan, 'clientTontines')).tontines.length === 0, 'Dan refusé ne voit plus la tontine');
  await echouer(dan, 'clientVerserGarantie', { tontine_id: ID }, 'NOT_FOUND');
  ok('seul le créateur décide : Ben et Clé acceptés (rangs 2 et 3), Dan refusé ne voit plus la tontine ; Ben ne peut pas accepter à la place d’Awa');

  // ---------- Garanties et démarrage ----------
  await echouer(awa, 'clientDemarrerTontine', { tontine_id: ID, date_debut: jour() }, /Garantie pas encore versée/);
  await echouer(ben, 'clientDemarrerTontine', { tontine_id: ID, date_debut: jour() }, 'PERMISSION_DENIED');
  for (const c of [awa, ben, cle]) await reussir(c, 'clientVerserGarantie', { tontine_id: ID });
  await echouer(ben, 'clientVerserGarantie', { tontine_id: ID }, /déjà versée/);
  verifier((await solde(ben)) === 40000, 'garantie prise sur l’épargne');
  const histoBen = await reussir(ben, 'clientCompte');
  verifier(histoBen.operations[0].libelle === 'Garantie de tontine' && histoBen.operations[0].effet === -10000, `historique : ${JSON.stringify(histoBen.operations[0])}`);
  await echouer(awa, 'clientDemarrerTontine', { tontine_id: ID, date_debut: jour(-1) }, /60 jours/);
  await echouer(awa, 'clientDemarrerTontine', { tontine_id: ID, date_debut: jour(61) }, /60 jours/);
  const demarree = await reussir(awa, 'clientDemarrerTontine', { tontine_id: ID, date_debut: jour() });
  verifier(demarree.statut === 'EN_COURS' && demarree.nb_membres === 3 && demarree.tours.length === 3 && demarree.date_debut === jour(), `démarrage : ${JSON.stringify(demarree)}`);
  verifier(demarree.cagnotte === 30000 && demarree.net_par_tour === 29700, `cagnotte : ${demarree.cagnotte} / ${demarree.net_par_tour}`);
  await echouer(ben, 'clientQuitterTontine', { tontine_id: ID }, /ne se quitte pas/);
  ok('garanties versées (10 000 chacun, « Garantie de tontine » dans l’historique) ; démarrage par Awa aujourd’hui : 3 tours hebdomadaires de 30 000, 29 700 nets après 1 % ; plus de départ possible');

  // ---------- Tour 1 : chacun cotise, la cagnotte part toute seule ----------
  await reussir(ben, 'clientCotiser', { tontine_id: ID });
  await reussir(cle, 'clientCotiser', { tontine_id: ID });
  let v = await reussir(awa, 'clientCotiser', { tontine_id: ID });
  verifier(v.tours[0].statut === 'VERSE' && v.tour_courant === 2, `tour 1 : ${JSON.stringify(v.tours[0])}`);
  verifier((await solde(awa)) === 50000 - 10000 - 10000 + 29700, `Awa après le tour 1 : ${await solde(awa)}`);
  const histoAwa = await reussir(awa, 'clientCompte');
  verifier(histoAwa.operations[0].libelle === 'Tour de tontine reçu' && histoAwa.operations[0].effet === 29700, `historique Awa : ${JSON.stringify(histoAwa.operations[0])}`);
  // Tour 2 (dans 7 jours) : payable dès maintenant ; tour 3 (dans 14 jours) : pas encore.
  v = await reussir(ben, 'clientCotiser', { tontine_id: ID });
  verifier(v.moi.prochaine_cotisation?.tour === 3 && v.moi.prochaine_cotisation.payable === false, `Ben après le tour 2 : ${JSON.stringify(v.moi)}`);
  await echouer(ben, 'clientCotiser', { tontine_id: ID }, /7 jours avant/);
  ok('tour 1 : les 3 cotisations réunies, 29 700 versés aussitôt à Awa (« Tour de tontine reçu ») ; Ben paie d’avance le tour 2, pas encore le tour 3');

  // ---------- Retards et fin de cycle : 2e tontine, au tirage au sort, sans paiement avant le saut ----------
  // Le calendrier est avancé en reculant la date de début : on ne paie rien avant, sinon les
  // paiements faits « à l'heure » paraîtraient en retard dans le calendrier reculé.
  await reglerOffre(null);
  const t2 = await reussir(ben, 'clientCreerTontine', { ...nouvelle, nom: 'Tontine du quartier', nb_membres: 3, mode_ordre: 'TIRAGE', reference: reference() });
  const ID2 = t2.id;
  for (const c of [awa, cle]) {
    await reussir(c, 'clientRejoindreTontine', { code: t2.code_invitation, accepte_reglement: true });
    await reussir(ben, 'clientDeciderMembre', { tontine_id: ID2, uid: c.uid, accepter: true });
  }
  await echouer(dan, 'clientRejoindreTontine', { code: t2.code_invitation, accepte_reglement: true }, /complète/);
  const depart = {};
  for (const c of [awa, ben, cle]) {
    const d = await reussir(c, 'clientDeposer', { reference: reference(), montant: 50000 });
    await reussir(c, 'simulateurOperateur', { operation_id: d.operation_id, succes: true });
    depart[c.uid] = await solde(c);
    await reussir(c, 'clientVerserGarantie', { tontine_id: ID2 });
  }
  v = await reussir(ben, 'clientDemarrerTontine', { tontine_id: ID2, date_debut: jour() });
  verifier(/^[0-9a-f]{16}$/.test(v.graine_tirage) && v.membres.map((m) => m.rang).sort().join() === '1,2,3', `tirage : ${JSON.stringify(v)}`);
  ok(`2e tontine « Tontine du quartier » (Ben, Awa, Clé ; complète, Dan refusé d’office), ordre tiré au sort (tirage n° ${v.graine_tirage}) : ${v.membres.map((m) => `${m.rang}. ${m.nom.split(' ')[0]}`).join(', ')}`);

  const reculer = async (jours) => {
    const r = await fetch(`${FIRESTORE}/tontines/${ID2}?updateMask.fieldPaths=date_debut`, {
      method: 'PATCH', headers: owner, body: JSON.stringify({ fields: { date_debut: { stringValue: jour(-jours) } } }),
    });
    verifier(r.ok, 'recul du calendrier');
  };
  // 10 jours plus tard : tour 1 (il y a 10 jours) et tour 2 (il y a 3 jours) impayés, grâce dépassée.
  await reculer(10);
  v = (await reussir(cle, 'clientTontines')).tontines.find((x) => x.id === ID2);
  verifier(v.tours[0].statut === 'VERSE' && v.tours[1].statut === 'EN_DEFAUT' && v.tours[2].statut === 'A_VENIR', `après 10 jours : ${JSON.stringify(v.tours)}`);
  verifier(v.moi.garantie === 0 && v.moi.garantie_a_verser === 10000 && v.moi.prochaine_cotisation?.tour === 2 && v.moi.prochaine_cotisation.statut === 'EN_RETARD', `Clé : ${JSON.stringify(v.moi)}`);
  ok('10 jours plus tard, rien payé : les 3 garanties ont payé le tour 1 (versé), le tour 2 est en défaut, chacun voit sa cotisation en retard et sa garantie à reconstituer');

  // Chacun paie le tour 2 en retard ; seule Clé reconstitue sa garantie ; tous paient le tour 3 à temps.
  for (const c of [awa, ben, cle]) await reussir(c, 'clientCotiser', { tontine_id: ID2 });
  await reussir(cle, 'clientVerserGarantie', { tontine_id: ID2 });
  for (const c of [awa, ben, cle]) await reussir(c, 'clientCotiser', { tontine_id: ID2 });
  v = (await reussir(awa, 'clientTontines')).tontines.find((x) => x.id === ID2);
  verifier(v.tours[1].statut === 'VERSE' && v.tours[2].statut === 'COMPLET' && v.statut === 'EN_COURS', `avant le tour 3 : ${JSON.stringify(v.tours)}`);
  // Jour du tour 3 : la cagnotte part, le cycle se termine.
  await reculer(14);
  v = (await reussir(ben, 'clientTontines')).tontines.find((x) => x.id === ID2);
  verifier(v.statut === 'TERMINEE' && v.tours.every((x) => x.statut === 'VERSE'), `fin : ${JSON.stringify(v)}`);
  verifier((await lireTontine(ID2)).statut.stringValue === 'TERMINEE', 'statut TERMINEE dans Firestore');
  await echouer(awa, 'clientCotiser', { tontine_id: ID2 }, /pas en cours/);
  ok('tour 2 payé en retard par tous et versé ; Clé reconstitue sa garantie ; tour 3 payé à temps, versé le jour venu : cycle terminé');

  // ---------- Les comptes : rien ne se perd ----------
  const p = await paiementsFirestore(ID2);
  const somme = (type, uid) => p.filter((x) => x.type === type && (!uid || x.membre === uid)).reduce((s, x) => s + x.montant, 0);
  for (const c of [awa, ben, cle]) {
    const reste = somme('GARANTIE_DEPOT', c.uid) - somme('GARANTIE_MOBILISEE', c.uid) - somme('RESTITUTION_GARANTIE', c.uid) - somme('PENALITE', c.uid);
    verifier(reste === 0, `garantie de ${c.prenom} non soldée : ${reste}`);
  }
  verifier(somme('VERSEMENT_TOUR') === 3 * 29700, `versements nets : ${somme('VERSEMENT_TOUR')}`);
  // 2 retards chacun (tour 1 couvert par la garantie, tour 2 payé en retard) = 1 000 de pénalités.
  verifier(somme('PENALITE', cle.uid) === 1000 && somme('RESTITUTION_GARANTIE', cle.uid) === 9000, `Clé : ${JSON.stringify(p.filter((x) => x.membre === cle.uid))}`);
  for (const c of [awa, ben]) verifier(somme('PENALITE', c.uid) === 0 && somme('RESTITUTION_GARANTIE', c.uid) === 0, `${c.prenom} : garantie déjà utilisée, rien à retenir ni à rendre`);
  for (const c of [awa, ben, cle]) {
    // Garantie 10 000 + tours 2 et 3 (20 000) payés, 29 700 reçus ; Clé : 10 000 de plus reconstitués, 9 000 rendus.
    const attendu = depart[c.uid] - 30000 + 29700 + (c === cle ? -10000 + 9000 : 0);
    verifier((await solde(c)) === attendu, `${c.prenom} : ${await solde(c)} au lieu de ${attendu}`);
  }
  const histoCle = await reussir(cle, 'clientCompte');
  verifier(histoCle.operations.some((o) => o.libelle === 'Garantie restituée' && o.effet === 9000), `historique Clé : ${JSON.stringify(histoCle.operations.slice(0, 4))}`);
  ok('comptes justes : 3 × 29 700 versés, 900 de commission ; Clé, qui avait reconstitué sa garantie, se voit retenir 1 000 de pénalités et récupère 9 000 (« Garantie restituée ») ; Awa et Ben n’ont plus de garantie, rien à retenir ; chaque garantie est soldée');

  // ---------- Annulation avant démarrage : garanties rendues ----------
  const t3 = await reussir(ben, 'clientCreerTontine', { ...nouvelle, nom: 'Tontine annulée', reference: reference() });
  await reussir(dan, 'clientRejoindreTontine', { code: t3.code_invitation, accepte_reglement: true });
  await reussir(ben, 'clientDeciderMembre', { tontine_id: t3.id, uid: dan.uid, accepter: true });
  await reussir(dan, 'clientVerserGarantie', { tontine_id: t3.id });
  await reussir(ben, 'clientVerserGarantie', { tontine_id: t3.id });
  verifier((await solde(dan)) === 40000, 'garantie de Dan versée');
  await echouer(ben, 'clientDemarrerTontine', { tontine_id: t3.id, date_debut: jour() }, /au moins 3 membres/);
  await reussir(dan, 'clientQuitterTontine', { tontine_id: t3.id });
  verifier((await solde(dan)) === 50000, 'garantie de Dan rendue à son départ');
  const soldeBen = await solde(ben);
  await reussir(ben, 'clientQuitterTontine', { tontine_id: t3.id });
  verifier((await solde(ben)) === soldeBen + 10000 && (await lireTontine(t3.id)).statut.stringValue === 'ANNULEE', 'annulation par le créateur');
  ok('offre illimitée : Ben crée une 3e tontine ; Dan la rejoint, verse puis quitte → garantie rendue ; démarrage refusé à moins de 3 ; Ben annule → sa garantie revient');
} finally {
  await restaurerOffre();
}
console.log('\nParcours tontines mobile : tout est conforme.');
