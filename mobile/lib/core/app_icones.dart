import 'package:flutter/widgets.dart';

/// Toutes les icônes de l'application, au même endroit : uniquement Phosphor (trait « Regular »,
/// « Fill » pour un état actif). Codes repris du paquet phosphor_flutter 2.1.0 (nom Phosphor en
/// commentaire) ; ses polices sont embarquées dans assets/polices. Un écran n'utilise jamais une
/// icône directement : il passe par ce fichier, pour garder un même dessin partout et pouvoir
/// changer une icône en une ligne.
abstract final class AppIcones {
  static const menu = IconData(0xe2f0, fontFamily: 'PhosphorRegular'); // list
  static const soleil = IconData(0xe472, fontFamily: 'PhosphorRegular'); // sun
  static const lune = IconData(0xe330, fontFamily: 'PhosphorRegular'); // moon
  static const langue = IconData(0xe288, fontFamily: 'PhosphorRegular'); // globe
  /// Onglet Accueil.
  static const IconData accueil = IconData(0xe2c2, fontFamily: 'PhosphorRegular'); // house
  /// Onglet Accueil actif.
  static const IconData accueilPlein = IconData(0xe2c2, fontFamily: 'PhosphorFill'); // house
  /// Coffres.
  static const IconData coffre = IconData(0xe76e, fontFamily: 'PhosphorRegular'); // vault
  /// Onglet Coffres actif.
  static const IconData coffrePlein = IconData(0xe76e, fontFamily: 'PhosphorFill'); // vault
  /// Tontines, membres.
  static const IconData tontine = IconData(0xe4d6, fontFamily: 'PhosphorRegular'); // users
  /// Onglet Tontines actif.
  static const IconData tontinePlein = IconData(0xe4d6, fontFamily: 'PhosphorFill'); // users
  /// Collectes.
  static const IconData collecte = IconData(0xe810, fontFamily: 'PhosphorRegular'); // handHeart
  /// Onglet Collectes actif.
  static const IconData collectePlein = IconData(0xe810, fontFamily: 'PhosphorFill'); // handHeart
  /// Profil, personne.
  static const IconData profil = IconData(0xe4c2, fontFamily: 'PhosphorRegular'); // user
  /// Onglet Profil actif.
  static const IconData profilPlein = IconData(0xe4c2, fontFamily: 'PhosphorFill'); // user
  /// Mettre de côté dans un coffre.
  static const IconData epargner = IconData(0xea04, fontFamily: 'PhosphorRegular'); // piggyBank
  /// Historique des opérations.
  static const IconData historique = IconData(0xe1a0, fontFamily: 'PhosphorRegular'); // clockCounterClockwise
  /// Relevé, reçu.
  static const IconData releve = IconData(0xe3ec, fontFamily: 'PhosphorRegular'); // receipt
  /// Argent qui entre.
  static const IconData depot = IconData(0xe040, fontFamily: 'PhosphorRegular'); // arrowDownLeft
  /// Argent qui sort.
  static const IconData retrait = IconData(0xe092, fontFamily: 'PhosphorRegular'); // arrowUpRight
  /// Mouvement interne.
  static const IconData echange = IconData(0xe0a0, fontFamily: 'PhosphorRegular'); // arrowsLeftRight
  /// Épargne disponible.
  static const IconData portefeuille = IconData(0xe68a, fontFamily: 'PhosphorRegular'); // wallet
  /// Ajouter de l’argent.
  static const IconData ajouterArgent = IconData(0xe3d6, fontFamily: 'PhosphorRegular'); // plusCircle
  /// Carte.
  static const IconData carte = IconData(0xe1d2, fontFamily: 'PhosphorRegular'); // creditCard
  /// Établissement.
  static const IconData etablissement = IconData(0xe0b4, fontFamily: 'PhosphorRegular'); // bank
  /// Agence.
  static const IconData agence = IconData(0xe470, fontFamily: 'PhosphorRegular'); // storefront
  /// Vérification d’identité.
  static const IconData identite = IconData(0xe40c, fontFamily: 'PhosphorRegular'); // shieldCheck
  /// Identité vérifiée.
  static const IconData identitePlein = IconData(0xe40c, fontFamily: 'PhosphorFill'); // shieldCheck
  /// Vérifié.
  static const IconData verifie = IconData(0xe606, fontFamily: 'PhosphorRegular'); // sealCheck
  /// Pièce d’identité.
  static const IconData pieceIdentite = IconData(0xe2c8, fontFamily: 'PhosphorRegular'); // identificationCard
  /// Selfie.
  static const IconData selfie = IconData(0xe6fc, fontFamily: 'PhosphorRegular'); // userFocus
  /// Appareil photo.
  static const IconData camera = IconData(0xe10e, fontFamily: 'PhosphorRegular'); // camera
  /// Galerie.
  static const IconData galerie = IconData(0xe836, fontFamily: 'PhosphorRegular'); // images
  /// Sécurité.
  static const IconData securite = IconData(0xe40a, fontFamily: 'PhosphorRegular'); // shield
  /// Garantie.
  static const IconData garantie = IconData(0xe706, fontFamily: 'PhosphorRegular'); // shieldPlus
  /// Alerte de sécurité.
  static const IconData alerteSecurite = IconData(0xe412, fontFamily: 'PhosphorRegular'); // shieldWarning
  /// Verrouillé.
  static const IconData cadenas = IconData(0xe2fa, fontFamily: 'PhosphorRegular'); // lock
  /// Verrouillé (plein).
  static const IconData cadenasPlein = IconData(0xe2fa, fontFamily: 'PhosphorFill'); // lock
  /// Débloqué.
  static const IconData debloque = IconData(0xe306, fontFamily: 'PhosphorRegular'); // lockOpen
  /// Bloqué jusqu’à une date.
  static const IconData bloqueJusqua = IconData(0xed2c, fontFamily: 'PhosphorRegular'); // clockCountdown
  /// Verrouillage de l’application.
  static const IconData verrou = IconData(0xe2fe, fontFamily: 'PhosphorRegular'); // lockKey
  /// Confidentialité.
  static const IconData confidentialite = IconData(0xe308, fontFamily: 'PhosphorRegular'); // lockSimple
  /// Code, clé.
  static const IconData cle = IconData(0xe2d6, fontFamily: 'PhosphorRegular'); // key
  /// Code PIN.
  static const IconData pin = IconData(0xe752, fontFamily: 'PhosphorRegular'); // password
  /// Empreinte digitale.
  static const IconData empreinte = IconData(0xe23e, fontFamily: 'PhosphorRegular'); // fingerprint
  /// Téléphone.
  static const IconData telephone = IconData(0xe1e0, fontFamily: 'PhosphorRegular'); // deviceMobile
  /// Appareils connectés.
  static const IconData appareils = IconData(0xeba4, fontFamily: 'PhosphorRegular'); // devices
  /// Ordinateur.
  static const IconData ordinateur = IconData(0xe586, fontFamily: 'PhosphorRegular'); // laptop
  /// Réussi.
  static const IconData succes = IconData(0xe184, fontFamily: 'PhosphorRegular'); // checkCircle
  /// Réussi (plein).
  static const IconData succesPlein = IconData(0xe184, fontFamily: 'PhosphorFill'); // checkCircle
  /// Coche.
  static const IconData coche = IconData(0xe182, fontFamily: 'PhosphorRegular'); // check
  /// Attention.
  static const IconData attention = IconData(0xe4e0, fontFamily: 'PhosphorRegular'); // warning
  /// Erreur.
  static const IconData erreur = IconData(0xe4e2, fontFamily: 'PhosphorRegular'); // warningCircle
  /// Information.
  static const IconData info = IconData(0xe2ce, fontFamily: 'PhosphorRegular'); // info
  /// Conseil.
  static const IconData conseil = IconData(0xe2dc, fontFamily: 'PhosphorRegular'); // lightbulb
  /// En attente.
  static const IconData enAttente = IconData(0xe2b2, fontFamily: 'PhosphorRegular'); // hourglass
  /// Heure, délai.
  static const IconData horloge = IconData(0xe19a, fontFamily: 'PhosphorRegular'); // clock
  /// À valider.
  static const IconData aValider = IconData(0xe198, fontFamily: 'PhosphorRegular'); // clipboardText
  /// Annulé, refusé.
  static const IconData annule = IconData(0xe4f8, fontFamily: 'PhosphorRegular'); // xCircle
  /// Interdit, bloqué.
  static const IconData bloque = IconData(0xe3de, fontFamily: 'PhosphorRegular'); // prohibit
  /// Date.
  static const IconData calendrier = IconData(0xe10a, fontFamily: 'PhosphorRegular'); // calendarBlank
  /// Date confirmée.
  static const IconData calendrierOk = IconData(0xe712, fontFamily: 'PhosphorRegular'); // calendarCheck
  /// Notifications.
  static const IconData cloche = IconData(0xe0ce, fontFamily: 'PhosphorRegular'); // bell
  /// Invitation.
  static const IconData invitation = IconData(0xe218, fontFamily: 'PhosphorRegular'); // envelopeSimple
  /// Inscription.
  static const IconData inscription = IconData(0xeafa, fontFamily: 'PhosphorRegular'); // userCheck
  /// Ajouter un membre.
  static const IconData ajouterMembre = IconData(0xe4d0, fontFamily: 'PhosphorRegular'); // userPlus
  /// Retirer, exclure un membre.
  static const IconData retirerMembre = IconData(0xe4ce, fontFamily: 'PhosphorRegular'); // userMinus
  /// Compte.
  static const IconData compte = IconData(0xe4c4, fontFamily: 'PhosphorRegular'); // userCircle
  /// Communauté.
  static const IconData communaute = IconData(0xe68e, fontFamily: 'PhosphorRegular'); // usersThree
  /// Aller plus loin.
  static const IconData suivant = IconData(0xe13a, fontFamily: 'PhosphorRegular'); // caretRight
  /// Continuer.
  static const IconData continuer = IconData(0xe06c, fontFamily: 'PhosphorRegular'); // arrowRight
  /// Retour.
  static const IconData retour = IconData(0xe058, fontFamily: 'PhosphorRegular'); // arrowLeft
  /// Fermer.
  static const IconData fermer = IconData(0xe4f6, fontFamily: 'PhosphorRegular'); // x
  /// Ajouter.
  static const IconData ajouter = IconData(0xe3d4, fontFamily: 'PhosphorRegular'); // plus
  /// Retirer.
  static const IconData retirer = IconData(0xe32c, fontFamily: 'PhosphorRegular'); // minusCircle
  /// Réessayer.
  static const IconData actualiser = IconData(0xe036, fontFamily: 'PhosphorRegular'); // arrowClockwise
  /// Automatique.
  static const IconData automatique = IconData(0xe094, fontFamily: 'PhosphorRegular'); // arrowsClockwise
  /// Démarrer.
  static const IconData demarrer = IconData(0xe3d2, fontFamily: 'PhosphorRegular'); // playCircle
  /// Lancer.
  static const IconData lancer = IconData(0xe3fe, fontFamily: 'PhosphorRegular'); // rocketLaunch
  /// Sortie d’argent d’une collecte.
  static const IconData sortie = IconData(0xe5de, fontFamily: 'PhosphorRegular'); // arrowSquareOut
  /// Connexion.
  static const IconData connexion = IconData(0xe428, fontFamily: 'PhosphorRegular'); // signIn
  /// Déconnexion.
  static const IconData deconnexion = IconData(0xe42a, fontFamily: 'PhosphorRegular'); // signOut
  /// Rechercher.
  static const IconData recherche = IconData(0xe30c, fontFamily: 'PhosphorRegular'); // magnifyingGlass
  /// Déplier (question fréquente).
  static const IconData deplier = IconData(0xe136, fontFamily: 'PhosphorRegular'); // caretDown
  /// Afficher.
  static const IconData voir = IconData(0xe220, fontFamily: 'PhosphorRegular'); // eye
  /// Masquer.
  static const IconData masquer = IconData(0xe224, fontFamily: 'PhosphorRegular'); // eyeSlash
  /// Copier.
  static const IconData copier = IconData(0xe1ca, fontFamily: 'PhosphorRegular'); // copy
  /// Modifier.
  static const IconData modifier = IconData(0xe34c, fontFamily: 'PhosphorRegular'); // notePencil
  /// Supprimer.
  static const IconData supprimer = IconData(0xe4a6, fontFamily: 'PhosphorRegular'); // trash
  /// Effacer un chiffre.
  static const IconData effacer = IconData(0xe0ae, fontFamily: 'PhosphorRegular'); // backspace
  /// Document.
  static const IconData document = IconData(0xe23a, fontFamily: 'PhosphorRegular'); // fileText
  /// Hors ligne.
  static const IconData horsLigne = IconData(0xe1b6, fontFamily: 'PhosphorRegular'); // cloudSlash
  /// Voyage.
  static const IconData voyage = IconData(0xe5d6, fontFamily: 'PhosphorRegular'); // airplaneTilt
  /// Études.
  static const IconData etudes = IconData(0xe62c, fontFamily: 'PhosphorRegular'); // graduationCap
  /// Voiture.
  static const IconData voiture = IconData(0xe112, fontFamily: 'PhosphorRegular'); // car
  /// Maison.
  static const IconData maison = IconData(0xe2c2, fontFamily: 'PhosphorRegular'); // house
  /// Cadeau.
  static const IconData cadeau = IconData(0xe276, fontFamily: 'PhosphorRegular'); // gift
  /// Anniversaire.
  static const IconData anniversaire = IconData(0xe780, fontFamily: 'PhosphorRegular'); // cake
  /// Fête, mariage.
  static const IconData fete = IconData(0xe81a, fontFamily: 'PhosphorRegular'); // confetti
  /// Deuil.
  static const IconData deuil = IconData(0xe75e, fontFamily: 'PhosphorRegular'); // flower
  /// Religion.
  static const IconData religion = IconData(0xecea, fontFamily: 'PhosphorRegular'); // church
  /// Soutien.
  static const IconData coeur = IconData(0xe2a8, fontFamily: 'PhosphorRegular'); // heart
}
