// Aides communes aux parcours « client » : connexion par SMS (émulateur Auth), appels des fonctions
// comme l'application, client vérifié avec 50 000 FCFA d'épargne. Émulateurs seulement.
export const P = 'project-11ec6340-9952-4350-aed';
export const AUTH = 'http://127.0.0.1:9099';
export const FONCTIONS = `http://127.0.0.1:5001/${P}/africa-south1`;
export const FIRESTORE = `http://127.0.0.1:8080/v1/projects/${P}/databases/(default)/documents`;
export const STORAGE = `http://127.0.0.1:9199/v0/b/${P}.firebasestorage.app/o`;
export const owner = { authorization: 'Bearer owner', 'content-type': 'application/json' };

export const ok = (m) => console.log(`✔ ${m}`);
export const verifier = (condition, message) => {
  if (!condition) throw new Error(message);
};
export const json = async (r) => ({ statut: r.status, corps: await r.json().catch(() => ({})) });

export async function connexionTelephone(numero) {
  const envoi = await json(await fetch(`${AUTH}/identitytoolkit.googleapis.com/v1/accounts:sendVerificationCode?key=emulateur`, {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ phoneNumber: numero }),
  }));
  const codes = await json(await fetch(`${AUTH}/emulator/v1/projects/${P}/verificationCodes`));
  const code = codes.corps.verificationCodes.findLast((c) => c.sessionInfo === envoi.corps.sessionInfo)?.code;
  const r = await json(await fetch(`${AUTH}/identitytoolkit.googleapis.com/v1/accounts:signInWithPhoneNumber?key=emulateur`, {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ sessionInfo: envoi.corps.sessionInfo, code }),
  }));
  verifier(r.corps.idToken, `connexion SMS : ${JSON.stringify(r.corps)}`);
  return { uid: r.corps.localId, jeton: r.corps.idToken };
}
/** Fonctions qui font sortir de l'argent : le code PIN et l'appareil y sont exigés [CPT-03]. */
export const PROTEGEES = new Set(['clientRetirer', 'clientRetirerCoffre', 'clientCotiser', 'clientVerserGarantie', 'clientContribuer', 'clientDemanderRetrait', 'clientDeciderRetrait']);
/** Ajoute le PIN du client (voir securiser) aux appels protégés, sauf s'il est déjà donné. */
export const avecPreuve = (qui, nom, data) => (qui.preuve && PROTEGEES.has(nom) ? { ...qui.preuve, ...data } : data);

export async function appeler(qui, nom, data = {}) {
  const r = await json(await fetch(`${FONCTIONS}/${nom}`, {
    method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${qui.jeton}` }, body: JSON.stringify({ data: avecPreuve(qui, nom, data) }),
  }));
  return r.corps.error ? { erreur: r.corps.error } : { resultat: r.corps.result };
}
export const reussir = async (qui, nom, data) => {
  const r = await appeler(qui, nom, data);
  verifier(r.resultat, `${nom} : ${JSON.stringify(r.erreur)}`);
  return r.resultat;
};
export const echouer = async (qui, nom, data, attendu) => {
  const r = await appeler(qui, nom, data);
  verifier(r.erreur && (attendu instanceof RegExp ? attendu.test(r.erreur.message) || attendu.test(r.erreur.status) : r.erreur.status === attendu), `${nom} aurait dû échouer (${attendu}) : ${JSON.stringify(r)}`);
  return r.erreur;
};
/** Identifiant d'appareil tiré au hasard (comme l'application). */
export const nouvelAppareil = () => `e2e${Date.now().toString(36)}${Math.random().toString(36).slice(2, 12)}`.padEnd(20, 'x');

/**
 * Enregistre un appareil et choisit le code PIN, comme l'application au premier passage ; le client
 * présentera ensuite ce PIN à chaque opération protégée.
 */
export async function securiser(qui, pin = '2580') {
  const appareil_id = nouvelAppareil();
  await reussir(qui, 'clientEnregistrerAppareil', { appareil_id, nom: 'Script e2e', plateforme: 'e2e' });
  await reussir(qui, 'clientDefinirPin', { appareil_id, pin });
  qui.preuve = { pin, appareil_id };
  return qui;
}
export const reference = () => `t${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`;
export const solde = async (qui) => (await reussir(qui, 'clientCompte')).solde;
/** Date de Brazzaville (UTC+1), décalée de quelques jours. */
export const jour = (decalage = 0) => new Date(Date.now() + 3_600_000 + decalage * 86_400_000).toISOString().slice(0, 10);

// ---------- Préparation : trois clients vérifiés, 50 000 FCFA chacun ----------
export const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
export const suffixe = String(Date.now()).slice(-6);
export const lettres = (s) => s.replace(/\d/g, (c) => 'ABCDEFGHIJ'[c]);

export async function clientVerifie(prefixe, prenom) {
  // prefixe : opérateur (06 MTN, 05 Airtel) puis un chiffre propre au client.
  const numero = `${prefixe.slice(0, 2)}${suffixe}${prefixe.slice(2)}`;
  const c = await connexionTelephone(`+242${numero}`);
  const nom = `TONT${lettres(suffixe)}`;
  await reussir(c, 'clientInscrire', {
    emf_id: 'emf-demo', nom, prenoms: prenom, date_naissance: '1990-06-15', sexe: 'F', ville: 'Brazzaville',
    acceptations: { CGU: 'demo-cgu-v1', CONFIDENTIALITE: 'demo-confidentialite-v1' },
  });
  const dossierId = `dossier-tontine-${prefixe}-${suffixe}`;
  const documents = [];
  for (const type of ['PIECE_RECTO', 'PIECE_VERSO', 'SELFIE']) {
    const chemin = `kyc/emf-demo/${c.uid}/${dossierId}/${type.toLowerCase()}.png`;
    const r = await fetch(`${STORAGE}?uploadType=media&name=${encodeURIComponent(chemin)}`, {
      method: 'POST', headers: { 'content-type': 'image/png', authorization: `Firebase ${c.jeton}` }, body: PNG,
    });
    verifier(r.status === 200, `photo ${type} : ${r.status}`);
    documents.push({ type, chemin });
  }
  await reussir(c, 'clientSoumettreKyc', { dossier_id: dossierId, niveau_demande: 2, type_piece: 'CNI', numero_piece: `CG-${prefixe}${suffixe}`, date_expiration: '2033-01-01', documents });
  // Décision de l'EMF, écrite comme le portail (parcours-kyc.mjs teste le portail lui-même).
  const fiche = await fetch(`${FIRESTORE}/utilisateurs/${c.uid}?updateMask.fieldPaths=niveau_kyc&updateMask.fieldPaths=statut&updateMask.fieldPaths=compte_epargne`, {
    method: 'PATCH', headers: owner,
    body: JSON.stringify({ fields: { niveau_kyc: { integerValue: '2' }, statut: { stringValue: 'ACTIF' }, compte_epargne: { mapValue: { fields: { numero: { stringValue: `EMFD-T${prefixe}${suffixe}` } } } } } }),
  });
  verifier(fiche.ok, `fiche ${prenom} : ${fiche.status}`);
  const dossier = await fetch(`${FIRESTORE}/dossiers_kyc/${dossierId}?updateMask.fieldPaths=statut`, {
    method: 'PATCH', headers: owner, body: JSON.stringify({ fields: { statut: { stringValue: 'VALIDE' } } }),
  });
  verifier(dossier.ok, `dossier ${prenom} : ${dossier.status}`);
  let compte;
  for (let i = 0; i < 40 && !compte?.ouvert; i++) {
    compte = await reussir(c, 'clientCompte');
    if (!compte.ouvert) await new Promise((r) => setTimeout(r, 500));
  }
  verifier(compte.ouvert, `compte de ${prenom} : ${JSON.stringify(compte)}`);
  const depot = await reussir(c, 'clientDeposer', { reference: reference(), montant: 50000 });
  await reussir(c, 'simulateurOperateur', { operation_id: depot.operation_id, succes: true });
  verifier((await solde(c)) === 50000, `dépôt de ${prenom}`);
  await securiser(c);
  return Object.assign(c, { prenom, numero, nom: `${prenom} ${nom}` });
}

