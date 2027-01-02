// Notifications du client [NOT-01] : ce qu'on lui dit, et quand. Chaque notification est gardée dans
// utilisateurs/{uid}/notifications (lisible par lui seul, écrite par le serveur seulement), puis envoyée
// en notification push sur ses appareils connectés. Les textes ne contiennent aucun montant : ils
// peuvent s'afficher sur l'écran verrouillé du téléphone.

import { prochaineCotisation, type CotisationAPayer } from './tontineClient.ts';
import type { EtatCycle } from './moteurTontine.ts';

export type TypeNotification =
  | 'TONTINE_INVITATION'
  | 'TONTINE_INVITATION_ACCEPTEE'
  | 'TONTINE_DEMANDE'
  | 'TONTINE_DEMANDE_ACCEPTEE'
  | 'TONTINE_DEMANDE_REFUSEE'
  | 'TONTINE_DEMARREE'
  | 'TONTINE_ANNULEE'
  | 'COTISATION_RAPPEL'
  | 'COTISATION_DERNIER_JOUR'
  | 'GARANTIE_MOBILISEE'
  | 'CAGNOTTE_VERSEE'
  | 'COTISATION_PRELEVEMENT_DEMAIN'
  | 'COTISATION_PRELEVEE'
  | 'COTISATION_PRELEVEMENT_ECHEC'
  | 'TONTINE_RETARD_AVERTISSEMENT'
  | 'TONTINE_EXCLUSION_PROPOSEE'
  | 'TONTINE_EXCLU'
  | 'TONTINE_MEMBRE_EXCLU'
  | 'TONTINE_CAS_EMF'
  | 'TONTINE_CAS_EMF_CREATEUR'
  | TypeCollecte
  | TypeSecurite
  | TypeReclamation
  | TypeCoffre
  | 'RELEVE_DISPONIBLE'
  | 'KYC_VALIDE'
  | 'KYC_A_COMPLETER'
  | 'KYC_REFUSE'
  | 'KYC_RAPPEL';

export type TypeCollecte =
  | 'COLLECTE_VALIDATEUR'
  | 'COLLECTE_CONTRIBUTION'
  | 'COLLECTE_RETRAIT_A_APPROUVER'
  | 'COLLECTE_RETRAIT_TRANSMIS'
  | 'COLLECTE_RETRAIT_PAYE'
  | 'COLLECTE_RETRAIT_REFUSE'
  | 'COLLECTE_CLOSE';

export type TypeSecurite =
  | 'SECURITE_NOUVEL_APPAREIL'
  | 'SECURITE_COMPTE_BLOQUE'
  | 'SECURITE_CONNEXION_SUSPENDUE'
  | 'SECURITE_PIN_CHANGE'
  | 'SECURITE_MOT_DE_PASSE_CHANGE'
  | 'SECURITE_DEBLOQUE';

export type TypeReclamation =
  | 'RECLAMATION_ENREGISTREE'
  | 'RECLAMATION_REPONSE'
  | 'RECLAMATION_ATTENTE_CLIENT'
  | 'RECLAMATION_RESOLUE'
  | 'RECLAMATION_REJETEE';

export type TypeCoffre =
  | 'COFFRE_VERSEMENT_DEMAIN'
  | 'COFFRE_VERSEMENT_EFFECTUE'
  | 'COFFRE_VERSEMENT_ECHEC'
  | 'COFFRE_VERSEMENT_SUSPENDU'
  | 'COFFRE_PARTICIPANT_ARRIVE'
  | 'COFFRE_PARTICIPANT_VERSE'
  | 'COFFRE_PARTICIPANT_PARTI'
  | 'COFFRE_PARTAGE_RETIRE'
  | 'COFFRE_PARTAGE_FERME'
  | 'COFFRE_INTERETS_VERSES';

/** Écran que l'application ouvre quand le client touche la notification. */
export interface LienNotification {
  ecran: 'TONTINE' | 'INVITATION' | 'COLLECTE' | 'SECURITE' | 'RECLAMATION' | 'COFFRE' | 'RELEVE' | 'IDENTITE';
  /** Tontine, collecte, réclamation, coffre ou mois du relevé (AAAA-MM) ; vide pour l'écran Sécurité. */
  id: string;
}

export interface Notification {
  type: TypeNotification;
  titre: string;
  corps: string;
  lien: LienNotification;
}

export interface DonneesTontine {
  tontineId: string;
  tontine: string;
  /** Personne à l'origine de l'événement (créateur, demandeur…). */
  qui?: string;
  tour?: number;
  /** Date AAAA-MM-JJ (premier tour, cotisation). */
  date?: string;
}

/** « 2026-12-24 » → « 24/12/2026 ». */
export const dateLisible = (d: string) => `${d.slice(8, 10)}/${d.slice(5, 7)}/${d.slice(0, 4)}`;

/** Texte de chaque notification de tontine. */
export type TypeTontine = Exclude<TypeNotification, TypeCollecte | TypeSecurite | TypeReclamation | TypeCoffre | 'RELEVE_DISPONIBLE' | 'KYC_VALIDE' | 'KYC_A_COMPLETER' | 'KYC_REFUSE' | 'KYC_RAPPEL'>;

export function notificationTontine(type: TypeTontine, d: DonneesTontine): Notification {
  const t = `« ${d.tontine} »`;
  const lien: LienNotification = { ecran: type === 'TONTINE_INVITATION' ? 'INVITATION' : 'TONTINE', id: d.tontineId };
  const [titre, corps] = ((): [string, string] => {
    switch (type) {
      case 'TONTINE_INVITATION':
        return ['Invitation à une tontine', `${d.qui} vous invite à rejoindre ${t}. Lisez le règlement avant de répondre.`];
      case 'TONTINE_INVITATION_ACCEPTEE':
        return ['Invitation acceptée', `${d.qui} a rejoint ${t}.`];
      case 'TONTINE_DEMANDE':
        return ['Nouvelle demande', `${d.qui} demande à rejoindre ${t}.`];
      case 'TONTINE_DEMANDE_ACCEPTEE':
        return ['Demande acceptée', `Vous faites partie de ${t}. Versez votre garantie pour que la tontine puisse démarrer.`];
      case 'TONTINE_DEMANDE_REFUSEE':
        return ['Demande refusée', `Votre demande pour rejoindre ${t} n’a pas été acceptée.`];
      case 'TONTINE_DEMARREE':
        return ['La tontine démarre', `${t} a démarré : premier tour le ${dateLisible(d.date!)}.`];
      case 'TONTINE_ANNULEE':
        return ['Tontine annulée', `${d.qui} a annulé ${t}. Votre garantie revient sur votre épargne.`];
      case 'COTISATION_RAPPEL':
        return ['Cotisation demain', `Votre cotisation du tour ${d.tour} de ${t} est attendue demain.`];
      case 'COTISATION_DERNIER_JOUR':
        return ['Dernier jour pour cotiser', `Cotisez aujourd’hui pour le tour ${d.tour} de ${t} : demain, votre garantie paiera à votre place.`];
      case 'GARANTIE_MOBILISEE':
        return ['Garantie utilisée', `Votre garantie a payé votre cotisation du tour ${d.tour} de ${t}. Pensez à la reconstituer.`];
      case 'CAGNOTTE_VERSEE':
        return ['Cagnotte reçue', `La cagnotte du tour ${d.tour} de ${t} est sur votre épargne.`];
      case 'COTISATION_PRELEVEMENT_DEMAIN':
        return ['Prélèvement demain', `Votre cotisation du tour ${d.tour} de ${t} sera prélevée demain sur votre épargne. Vérifiez votre solde.`];
      case 'COTISATION_PRELEVEE':
        return ['Cotisation prélevée', `Votre cotisation du tour ${d.tour} de ${t} a été prélevée sur votre épargne.`];
      case 'COTISATION_PRELEVEMENT_ECHEC':
        return ['Prélèvement impossible', `Votre épargne ne suffit pas pour la cotisation du tour ${d.tour} de ${t}. Déposez de l’argent : nous réessaierons demain.`];
      case 'TONTINE_RETARD_AVERTISSEMENT':
        return ['Attention aux retards', `Encore un retard dans ${t} et le créateur pourra vous exclure du cycle.`];
      case 'TONTINE_EXCLUSION_PROPOSEE':
        return ['Retards répétés', `${d.qui} cumule les retards dans ${t}. Décidez de l’exclure ou de le garder.`];
      case 'TONTINE_EXCLU':
        return ['Exclu de la tontine', `Après plusieurs retards, vous êtes exclu de ${t}. Vous ne cotisez plus ; votre garantie vous reviendra en fin de cycle.`];
      case 'TONTINE_MEMBRE_EXCLU':
        return ['Un membre est exclu', `${d.qui} est exclu de ${t} : son tour est retiré et les cagnottes suivantes sont recalculées.`];
      case 'TONTINE_CAS_EMF':
        return ['Retards transmis à votre établissement', `Vos retards répétés dans ${t} ont été signalés à votre établissement. Régularisez vos cotisations.`];
      case 'TONTINE_CAS_EMF_CREATEUR':
        return ['Retards signalés à l’établissement', `${d.qui} cumule les retards dans ${t} après avoir reçu sa cagnotte : son cas est transmis à l’établissement.`];
    }
  })();
  return { type, titre, corps, lien };
}

export interface DonneesCollecte {
  collecteId: string;
  collecte: string;
  /** Personne à l'origine de l'événement ; absente pour une contribution anonyme ou l'établissement. */
  qui?: string;
}

/** Texte de chaque notification de collecte (sans montant). */
export function notificationCollecte(type: TypeCollecte, d: DonneesCollecte): Notification {
  const c = `« ${d.collecte} »`;
  const [titre, corps] = ((): [string, string] => {
    switch (type) {
      case 'COLLECTE_VALIDATEUR':
        return ['Vous êtes validateur', `${d.qui} vous a choisi comme validateur de la collecte ${c}. Chaque retrait attendra votre accord.`];
      case 'COLLECTE_CONTRIBUTION':
        return ['Nouvelle contribution', d.qui ? `${d.qui} a contribué à ${c}.` : `Une contribution anonyme est arrivée sur ${c}.`];
      case 'COLLECTE_RETRAIT_A_APPROUVER':
        return ['Retrait à approuver', `${d.qui} demande un retrait sur ${c} : approuvez-le ou refusez-le.`];
      case 'COLLECTE_RETRAIT_TRANSMIS':
        return ['Retrait approuvé', `${d.qui} a approuvé votre retrait sur ${c}. Votre établissement doit encore le valider.`];
      case 'COLLECTE_RETRAIT_PAYE':
        return ['Retrait versé', `Le retrait demandé sur ${c} est sur votre épargne.`];
      case 'COLLECTE_RETRAIT_REFUSE':
        return ['Retrait refusé', `Votre retrait sur ${c} a été refusé par ${d.qui ?? 'votre établissement'}. Le motif est indiqué dans la collecte.`];
      case 'COLLECTE_CLOSE':
        return ['Collecte close', `${d.qui} a clos la collecte ${c}. Merci pour votre participation.`];
    }
  })();
  return { type, titre, corps, lien: { ecran: 'COLLECTE', id: d.collecteId } };
}

/**
 * Alertes de sécurité. Elles partent sur tous les appareils connectés du client : si quelqu'un d'autre
 * agit sur son compte, le vrai client est prévenu là où il est.
 */
export function notificationSecurite(type: TypeSecurite, d: { appareil?: string | null } = {}): Notification {
  const appareil = d.appareil ? `« ${d.appareil} »` : 'un appareil';
  const pasVous = 'Si ce n’est pas vous, prévenez tout de suite votre agence.';
  const [titre, corps] = ((): [string, string] => {
    switch (type) {
      case 'SECURITE_NOUVEL_APPAREIL':
        return ['Nouvel appareil connecté', `${appareil[0].toUpperCase()}${appareil.slice(1)} vient de se connecter à votre compte. Si ce n’est pas vous, déconnectez-le dans Profil, Sécurité, et prévenez votre agence.`];
      case 'SECURITE_COMPTE_BLOQUE':
        return ['Compte bloqué', `Cinq codes PIN erronés ont été saisis sur ${appareil}. Reconnectez-vous pour choisir un nouveau code. ${pasVous}`];
      case 'SECURITE_CONNEXION_SUSPENDUE':
        return ['Tentatives de connexion', `Plusieurs mots de passe erronés ont été saisis pour votre compte : les connexions sont suspendues quelques minutes. ${pasVous}`];
      case 'SECURITE_PIN_CHANGE':
        return ['Code PIN modifié', `Le code PIN de votre compte vient d’être modifié. ${pasVous}`];
      case 'SECURITE_MOT_DE_PASSE_CHANGE':
        return ['Mot de passe modifié', `Le mot de passe de votre compte vient d’être modifié. ${pasVous}`];
      case 'SECURITE_DEBLOQUE':
        return ['Compte débloqué', 'Votre agence a débloqué votre compte : vous pouvez de nouveau réinitialiser votre mot de passe ou votre code PIN.'];
    }
  })();
  return { type, titre, corps, lien: { ecran: 'SECURITE', id: '' } };
}

/**
 * Réclamations [SUP-02..05] : le client est prévenu de ce que le support lui écrit dans le fil public.
 * `evenement` : celui du message (null pour une simple réponse). null si rien n'est à signaler
 * (message du client lui-même, note interne, clôture).
 */
export function typeNotificationReclamation(m: { auteur_type?: unknown; visibilite?: unknown; evenement?: unknown }): TypeReclamation | null {
  if (m.visibilite !== 'PUBLIC' || m.auteur_type === 'CLIENT') return null;
  switch (m.evenement ?? null) {
    case 'CREATION':
      return 'RECLAMATION_ENREGISTREE';
    case 'ATTENTE_CLIENT':
      return 'RECLAMATION_ATTENTE_CLIENT';
    case 'RESOUDRE':
      return 'RECLAMATION_RESOLUE';
    case 'REJETER':
      return 'RECLAMATION_REJETEE';
    case null:
    case 'PRENDRE_EN_CHARGE':
    case 'REPRENDRE':
    case 'ROUVRIR':
      return 'RECLAMATION_REPONSE';
    default:
      return null;
  }
}

export function notificationReclamation(type: TypeReclamation, d: { reclamationId: string; numero: string }): Notification {
  const [titre, corps] = ((): [string, string] => {
    switch (type) {
      case 'RECLAMATION_ENREGISTREE':
        return ['Réclamation enregistrée', `Votre réclamation ${d.numero} est enregistrée. Vous suivrez son traitement dans l’application.`];
      case 'RECLAMATION_REPONSE':
        return ['Nouvelle réponse du support', `Le support NTÊMO a répondu à votre réclamation ${d.numero}.`];
      case 'RECLAMATION_ATTENTE_CLIENT':
        return ['Le support attend votre réponse', `Pour traiter votre réclamation ${d.numero}, le support a besoin d’informations. Répondez dans l’application.`];
      case 'RECLAMATION_RESOLUE':
        return ['Réclamation résolue', `Votre réclamation ${d.numero} est résolue. Consultez la réponse dans l’application.`];
      case 'RECLAMATION_REJETEE':
        return ['Réclamation non retenue', `Votre réclamation ${d.numero} n’a pas été retenue. Le motif est indiqué dans l’application.`];
    }
  })();
  return { type, titre, corps, lien: { ecran: 'RECLAMATION', id: d.reclamationId } };
}

/** Versement programmé vers un coffre [COF-02] (sans montant). */
/**
 * Texte des notifications des coffres : versements programmés [COF-02], coffres partagés [COF-05]
 * et intérêts [COF-06]. Aucun montant : la notification peut s'afficher sur l'écran verrouillé.
 * `qui` : la personne à l'origine de l'événement (participant, propriétaire).
 */
export function notificationCoffre(type: TypeCoffre, d: { coffreId: string; coffre: string; soldeInsuffisant?: boolean; qui?: string }): Notification {
  const c = `« ${d.coffre} »`;
  const raison = d.soldeInsuffisant ? 'Votre épargne ne suffisait pas' : 'Votre compte ne permettait pas l’opération';
  const [titre, corps] = ((): [string, string] => {
    switch (type) {
      case 'COFFRE_VERSEMENT_DEMAIN':
        return ['Versement programmé demain', `Votre épargne ne suffit pas pour le versement programmé de demain vers le coffre ${c}. Faites un dépôt avant, sinon il ne partira pas.`];
      case 'COFFRE_VERSEMENT_EFFECTUE':
        return ['Versement programmé effectué', `Votre versement programmé est arrivé dans le coffre ${c}.`];
      case 'COFFRE_VERSEMENT_ECHEC':
        return ['Versement programmé non effectué', `${raison} pour le versement vers le coffre ${c}. Il sera retenté à la prochaine échéance.`];
      case 'COFFRE_VERSEMENT_SUSPENDU':
        return ['Versement programmé suspendu', `${raison} pour le versement vers le coffre ${c}, pour la troisième fois de suite : il est suspendu. Vous pouvez le réactiver depuis le coffre.`];
      case 'COFFRE_PARTICIPANT_ARRIVE':
        return ['Nouveau participant', `${d.qui} a rejoint votre coffre ${c}.`];
      case 'COFFRE_PARTICIPANT_VERSE':
        return ['Versement reçu', `${d.qui} a versé de l’argent dans votre coffre ${c}.`];
      case 'COFFRE_PARTICIPANT_PARTI':
        return ['Un participant est parti', `${d.qui} ne participe plus à votre coffre ${c}.`];
      case 'COFFRE_PARTAGE_RETIRE':
        return ['Coffre partagé', `${d.qui} vous a retiré du coffre ${c}. Ce que vous y avez versé y reste.`];
      case 'COFFRE_PARTAGE_FERME':
        return ['Coffre partagé fermé', `${d.qui} a fermé le partage du coffre ${c}. Ce que vous y avez versé y reste.`];
      case 'COFFRE_INTERETS_VERSES':
        return ['Intérêts versés', `Les intérêts de votre coffre ${c} y ont été versés.`];
    }
  })();
  return { type, titre, corps, lien: { ecran: 'COFFRE', id: d.coffreId } };
}

const MOIS = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];

/** « de décembre 2026 », « d'avril 2027 » (élision devant une voyelle). */
export function moisLisible(periode: string): string {
  const [a, m] = periode.split('-').map(Number);
  const nom = MOIS[m - 1] ?? periode;
  return `${/^[aeiouy]/.test(nom) ? 'd’' : 'de '}${nom} ${a}`;
}

/** Le relevé d'un mois terminé est prêt dans l'application (sans montant). */
export function notificationReleve(periode: string): Notification {
  return {
    type: 'RELEVE_DISPONIBLE',
    titre: 'Relevé de compte disponible',
    corps: `Votre relevé ${moisLisible(periode)} est prêt. Ouvrez-le dans « Relevés de compte ».`,
    lien: { ecran: 'RELEVE', id: periode },
  };
}

/**
 * Identifiant stable d'une notification qui ne doit partir qu'une fois (rappels de la nuit,
 * mouvements automatiques) : relancer la tâche ne l'envoie pas deux fois.
 */
export const cleNotification = (type: TypeNotification, objetId: string, tour: number | null, uid: string) =>
  `${type}-${objetId}-${tour ?? 0}-${uid}`.slice(0, 200);

/** Ajoute n jours à une date AAAA-MM-JJ. */
function jourPlus(jour: string, n: number): string {
  const d = new Date(`${jour}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

/**
 * Rappels de cotisation du jour, pour chaque membre :
 * - la veille de la date du tour, s'il n'a pas encore cotisé ;
 * - le dernier jour du délai de grâce, s'il n'a toujours pas cotisé (la nuit suivante, la garantie paie).
 */
export function rappelsCotisation(
  etat: EtatCycle,
  uids: readonly string[],
  aujourdhui: string,
  /** Membres en prélèvement automatique : la veille, on leur dit de vérifier leur solde. */
  prelevement: readonly string[] = [],
): { uid: string; type: TypeTontine; cotisation: CotisationAPayer }[] {
  const demain = jourPlus(aujourdhui, 1);
  const rappels: { uid: string; type: TypeTontine; cotisation: CotisationAPayer }[] = [];
  for (const uid of uids) {
    const c = prochaineCotisation(etat, uid, aujourdhui);
    if (!c) continue;
    if (c.statut === 'A_VENIR' && c.date === demain) {
      rappels.push({ uid, type: prelevement.includes(uid) ? 'COTISATION_PRELEVEMENT_DEMAIN' : 'COTISATION_RAPPEL', cotisation: c });
    }
    // Délai de grâce : A_PAYER jusqu'à date_limite incluse, puis la garantie paie dans la nuit.
    else if (c.statut === 'A_PAYER' && c.date_limite === aujourdhui) rappels.push({ uid, type: 'COTISATION_DERNIER_JOUR', cotisation: c });
  }
  return rappels;
}

/** Numéros nouvellement invités entre deux versions d'une tontine. */
export const nouveauxInvites = (avant: readonly string[] | undefined, apres: readonly string[] | undefined) =>
  (apres ?? []).filter((n) => !(avant ?? []).includes(n));
