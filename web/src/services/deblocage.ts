import { httpsCallable } from 'firebase/functions';
import { functions } from '../firebase/config';

/**
 * Déblocage d'un client à l'agence [SEC-04]. Après 5 erreurs de date de naissance ou de numéro de
 * pièce (mot de passe ou code PIN oublié), le client ne peut plus rien réinitialiser seul. À l'agence,
 * le gestionnaire ou la conformité lit le numéro et la date de naissance sur la pièce présentée ; le
 * serveur les compare au dossier, remet les compteurs à zéro et journalise
 * (emfEtatBlocagesClient, emfDebloquerClient). Le client refait ensuite lui-même « Mot de passe
 * oublié » ou « Code PIN oublié » : l'agence ne connaît jamais ses codes.
 */

export interface EtatBlocages {
  echecs_identite: number;
  identite_bloquee: boolean;
  pin_bloque: boolean;
  /** En millisecondes, ou null. */
  mot_de_passe_suspendu_jusqu: number | null;
  maximum: number;
}

export interface DemandeDeblocage {
  uid: string;
  numero_piece: string;
  /** AAAA-MM-JJ, lue sur la pièce. */
  date_naissance: string;
  note: string | null;
}

async function appeler<E, S>(nom: string, donnees: E): Promise<S> {
  if (!functions) throw new Error('Firebase non configuré');
  return (await httpsCallable<E, S>(functions, nom)(donnees)).data;
}

export const lireBlocages = (uid: string) => appeler<{ uid: string }, EtatBlocages>('emfEtatBlocagesClient', { uid });
export const debloquerClient = (d: DemandeDeblocage) => appeler<DemandeDeblocage, EtatBlocages>('emfDebloquerClient', d);

/** Y a-t-il quelque chose à débloquer à l'agence ? (Un code PIN bloqué seul se règle dans l'application.) */
export const aDebloquer = (e: EtatBlocages) => e.echecs_identite > 0 || e.mot_de_passe_suspendu_jusqu !== null;
