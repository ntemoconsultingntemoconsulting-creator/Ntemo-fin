import 'package:flutter/widgets.dart';

import '../core/app_icones.dart';
import '../core/app_theme.dart';
import 'reclamation.dart';

/// Article du centre d'aide : ce qu'il faut faire, pas à pas, et ce qu'il faut savoir.
/// Les textes décrivent les règles de l'application : à tenir à jour avec elles.
class ArticleAide {
  final String id;
  final String titre;
  /// Une phrase, affichée sous le titre dans les listes.
  final String resume;
  final List<String> etapes;
  final String? bonASavoir;
  /// Sujet proposé si le client écrit au support depuis l'article.
  final String categorie;
  const ArticleAide({required this.id, required this.titre, required this.resume, this.etapes = const [], this.bonASavoir, this.categorie = 'AUTRE'});

  bool correspond(String terme) {
    if (terme.isEmpty) return true;
    final t = sansAccents(terme.toLowerCase());
    return [titre, resume, ...etapes, ?bonASavoir].any((x) => sansAccents(x.toLowerCase()).contains(t));
  }
}

class ThemeAide {
  final String code;
  final String titre;
  final IconData icone;
  final Color couleur;
  final List<ArticleAide> articles;
  const ThemeAide({required this.code, required this.titre, required this.icone, required this.couleur, required this.articles});
}

/// Pour chercher « retrait » dans « Retraits », « epargne » dans « épargne ».
String sansAccents(String s) {
  const de = 'àâäáãçéèêëíìîïñóòôöõúùûüýÿœ';
  const vers = 'aaaaaceeeeiiiinooooouuuuyyœ';
  final b = StringBuffer();
  for (final r in s.runes) {
    final c = String.fromCharCode(r);
    final i = de.indexOf(c);
    b.write(i < 0 ? c : vers[i]);
  }
  return b.toString().replaceAll('œ', 'oe').replaceAll('’', "'");
}

/// Tous les articles, avec leur thème, qui contiennent le terme.
List<(ThemeAide, ArticleAide)> chercherAide(String terme) => [
      for (final t in themesAide)
        for (final a in t.articles)
          if (a.correspond(terme.trim())) (t, a),
    ];

const themesAide = <ThemeAide>[
  ThemeAide(code: 'DEBUT', titre: 'Premiers pas', icone: AppIcones.demarrer, couleur: AppColors.blue, articles: [
    ArticleAide(
      id: 'creer-compte',
      titre: 'Créer mon compte',
      resume: 'Avec votre numéro de téléphone et un mot de passe, ou avec Google.',
      etapes: [
        'Depuis l’écran de connexion, choisissez de créer votre compte.',
        'Saisissez votre numéro MTN ou Airtel et choisissez un mot de passe, ou continuez avec Google.',
        'À votre première connexion, choisissez votre code PIN (4 ou 6 chiffres) : il protège l’application et chaque sortie d’argent.',
      ],
      bonASavoir: 'Votre numéro est confirmé par votre établissement au moment où il vérifie votre identité.',
      categorie: 'COMPTE_KYC',
    ),
    ArticleAide(
      id: 'verifier-identite',
      titre: 'Vérifier mon identité',
      resume: 'Indispensable pour ouvrir votre compte d’épargne.',
      etapes: [
        'Ouvrez Profil, puis « Vérification d’identité ».',
        'Choisissez votre établissement de microfinance.',
        'Complétez votre identité et les références de votre pièce.',
        'Photographiez votre pièce et prenez un selfie, puis envoyez le dossier.',
      ],
      bonASavoir: 'Votre établissement examine le dossier. Vous suivez son avancement sur la même page ; s’il manque quelque chose, il vous le dit : vous recevez une notification avec le motif, puis un rappel 3 jours et 7 jours plus tard si vous n’avez pas encore renvoyé de pièce.',
      categorie: 'COMPTE_KYC',
    ),
    ArticleAide(
      id: 'qui-detient',
      titre: 'Qui détient mon argent ?',
      resume: 'Votre établissement de microfinance agréé.',
      etapes: [
        'Votre compte d’épargne et vos coffres sont ouverts dans l’établissement que vous avez choisi.',
        'NTÊMO Fin est l’application qui vous relie à lui : elle affiche vos soldes et transmet vos opérations.',
      ],
      categorie: 'COMPTE_KYC',
    ),
  ]),
  ThemeAide(code: 'ARGENT', titre: 'Dépôts et retraits', icone: AppIcones.echange, couleur: Color(0xFF1F6FB2), articles: [
    ArticleAide(
      id: 'deposer',
      titre: 'Déposer de l’argent',
      resume: 'Par mobile money, ou en espèces à votre agence.',
      etapes: [
        'Touchez « Déposer » et saisissez le montant.',
        'Vérifiez les frais annoncés et ce qui arrivera sur votre épargne, puis confirmez.',
        'Validez le paiement sur votre téléphone, comme le demande votre opérateur.',
      ],
      bonASavoir: 'Les frais sont ceux de votre établissement ; ils sont toujours affichés avant que vous confirmiez. '
          'Tant que le mobile money n’est pas ouvert, vous pouvez déposer en espèces à votre agence.',
      categorie: 'OPERATION',
    ),
    ArticleAide(
      id: 'retirer',
      titre: 'Retirer de l’argent',
      resume: 'Vers votre numéro mobile money, avec votre code PIN.',
      etapes: [
        'Touchez « Retirer » et saisissez le montant.',
        'Vérifiez les frais et le montant débité de votre épargne.',
        'Confirmez avec votre code PIN.',
      ],
      bonASavoir: 'Au-delà d’un seuil fixé par votre établissement, le retrait est d’abord validé par deux personnes de l’établissement. '
          'Si l’opérateur refuse le retrait, le montant réservé revient sur votre épargne.',
      categorie: 'OPERATION',
    ),
    ArticleAide(
      id: 'operation-absente',
      titre: 'Mon opération n’apparaît pas',
      resume: 'Une opération en cours se met à jour toute seule.',
      etapes: [
        'Ouvrez « Historique des opérations » et tirez la liste vers le bas pour l’actualiser.',
        'Touchez l’opération pour voir son reçu et son état.',
        'Si le problème continue, touchez « Signaler un problème » sur le reçu : l’opération est jointe à votre réclamation.',
      ],
      categorie: 'OPERATION',
    ),
    ArticleAide(
      id: 'releve',
      titre: 'Télécharger mon relevé de compte',
      resume: 'Un relevé par mois, en PDF, pour les 12 derniers mois.',
      etapes: [
        'Ouvrez l’historique, puis « Relevés de compte ».',
        'Choisissez le mois : le relevé s’affiche avec le solde de début, les mouvements, le solde de fin et vos coffres (versements, retraits, intérêts).',
        'Touchez « Télécharger le PDF » pour l’enregistrer ou le partager.',
      ],
      bonASavoir: 'Le relevé téléchargeable dépend de votre offre. Au début de chaque mois, une notification vous prévient que le relevé du mois écoulé est prêt. '
          'Un mois terminé est gardé tel qu’il a été établi : vous le retrouvez à l’identique.',
      categorie: 'ABONNEMENT',
    ),
  ]),
  ThemeAide(code: 'COFFRES', titre: 'Coffres', icone: AppIcones.coffre, couleur: Color(0xFF0E8A6A), articles: [
    ArticleAide(
      id: 'creer-coffre',
      titre: 'Créer un coffre',
      resume: 'Mettre de côté l’argent d’un projet.',
      etapes: [
        'Ouvrez l’onglet Coffres, puis « Nouveau coffre ».',
        'Donnez-lui un nom et une catégorie ; un objectif et une date sont facultatifs.',
        'Choisissez s’il est libre ou bloqué jusqu’à sa date.',
      ],
      bonASavoir: 'Le nombre de coffres dépend de votre offre. L’argent d’un coffre reste détenu par votre établissement.',
      categorie: 'AUTRE',
    ),
    ArticleAide(
      id: 'versement-programme',
      titre: 'Programmer un versement vers un coffre',
      resume: 'Épargner chaque semaine ou chaque mois, sans y penser.',
      etapes: [
        'Ouvrez le coffre, puis « Programmer un versement ».',
        'Saisissez le montant, choisissez chaque semaine ou chaque mois, puis le jour.',
        'Vérifiez la date du premier versement et confirmez avec votre code PIN.',
      ],
      bonASavoir: 'Le versement passe de votre épargne au coffre, sans frais. La veille, une notification vous prévient si votre épargne ne suffit pas. '
          'Sans argent, il est retenté à l’échéance suivante ; '
          'après trois échecs de suite, il est suspendu et vous pouvez le réactiver. Vous l’arrêtez quand vous voulez, depuis le coffre.',
      categorie: 'AUTRE',
    ),
    ArticleAide(
      id: 'retirer-coffre',
      titre: 'Retirer l’argent d’un coffre',
      resume: 'Libre : tout de suite et sans frais. Bloqué : déblocage anticipé.',
      etapes: [
        'Ouvrez le coffre et touchez « Retirer ».',
        'Saisissez le montant et confirmez avec votre code PIN.',
        'Coffre libre, ou date de déblocage passée : l’argent revient tout de suite sur votre épargne.',
      ],
      bonASavoir: 'Avant sa date, un coffre bloqué ne se vide que par un déblocage anticipé : le délai et les frais de votre établissement sont annoncés avant de confirmer. '
          'Pendant le délai, vous pouvez annuler gratuitement.',
      categorie: 'AUTRE',
    ),
    ArticleAide(
      id: 'cloturer-coffre',
      titre: 'Clôturer un coffre',
      resume: 'Possible une fois le coffre vide.',
      etapes: [
        'Retirez d’abord tout l’argent du coffre.',
        'En bas de la page du coffre, touchez « Clôturer ce coffre ».',
      ],
      bonASavoir: 'Un coffre clôturé ne reçoit plus de versement programmé. S’il était partagé, ses participants en sont retirés.',
      categorie: 'AUTRE',
    ),
    ArticleAide(
      id: 'coffre-partage',
      titre: 'Épargner à plusieurs dans un coffre',
      resume: 'Partager son coffre avec ses proches, ou rejoindre le leur.',
      etapes: [
        'Pour partager : ouvrez le coffre, puis « Partager ce coffre ». Donnez le code à vos proches, par SMS ou sur WhatsApp.',
        'Pour rejoindre : onglet Coffres, « Rejoindre un coffre partagé », puis saisissez le code reçu.',
        'Chaque participant verse depuis sa propre épargne, quand il veut, ou programme un versement chaque semaine ou chaque mois.',
      ],
      bonASavoir: 'L’argent versé appartient au propriétaire du coffre : lui seul peut le retirer ou clôturer le coffre. '
          'Les participants voient le montant total et leurs propres versements. Chacun peut quitter le coffre, et le propriétaire peut retirer un participant ou changer de code ; '
          'ce qui a été versé reste dans le coffre. Il faut être client du même établissement.',
      categorie: 'AUTRE',
    ),
    ArticleAide(
      id: 'coffre-remunere',
      titre: 'Les intérêts d’un coffre bloqué',
      resume: 'Un coffre bloqué peut rapporter des intérêts, selon votre établissement.',
      etapes: [
        'À la création, choisissez « Bloquer jusqu’à la date » : le taux annuel de votre établissement s’affiche, s’il en propose un.',
        'Les intérêts se calculent chaque jour sur le montant du coffre, jusqu’à sa date de déblocage.',
        'Ils sont versés dans le coffre au début de chaque mois, et à la date de déblocage. La page du coffre montre ce qui est déjà versé et ce qui est acquis.',
      ],
      bonASavoir: 'Le taux est fixé à la création du coffre, pour toute sa durée. Un coffre libre ne rapporte pas d’intérêts. '
          'Les intérêts versés restent bloqués avec le coffre jusqu’à sa date.',
      categorie: 'AUTRE',
    ),
  ]),
  ThemeAide(code: 'TONTINES', titre: 'Tontines', icone: AppIcones.tontine, couleur: Color(0xFF6A3FD0), articles: [
    ArticleAide(
      id: 'rejoindre-tontine',
      titre: 'Rejoindre une tontine',
      resume: 'Avec le code à 8 caractères de l’organisateur.',
      etapes: [
        'Dans l’onglet Tontines, touchez « Rejoindre avec un code » et saisissez le code reçu par SMS ou WhatsApp.',
        'Lisez le règlement : cotisation, fréquence, garantie, pénalités et commission.',
        'Acceptez : le créateur doit ensuite accepter votre demande.',
      ],
      bonASavoir: 'Une fois la tontine démarrée, vous ne pouvez plus la quitter avant la fin du cycle.',
      categorie: 'TONTINE_LITIGE',
    ),
    ArticleAide(
      id: 'fonctionnement-tontine',
      titre: 'Comment fonctionne une tontine ?',
      resume: 'Garantie, cotisations à chaque tour, cagnotte au bénéficiaire.',
      etapes: [
        'Chaque membre verse une garantie avant le démarrage.',
        'À chaque tour, chacun cotise depuis son épargne ; la cagnotte part toute seule vers le bénéficiaire du tour.',
        'En fin de cycle, la garantie est rendue, moins les éventuelles pénalités de retard.',
      ],
      bonASavoir: 'Votre établissement prélève une commission sur chaque cagnotte versée ; son taux figure dans le règlement.',
      categorie: 'TONTINE_LITIGE',
    ),
    ArticleAide(
      id: 'prelevement-tontine',
      titre: 'Payer mes cotisations automatiquement',
      resume: 'Le prélèvement automatique, activé avec votre code PIN.',
      etapes: [
        'Ouvrez la tontine et activez le prélèvement automatique.',
        'Confirmez avec votre code PIN : vos cotisations seront payées à chaque tour depuis votre épargne.',
      ],
      bonASavoir: 'Vous pouvez couper le prélèvement à tout moment ; pensez alors à cotiser vous-même.',
      categorie: 'TONTINE_LITIGE',
    ),
    ArticleAide(
      id: 'retards-tontine',
      titre: 'Que se passe-t-il en cas de retard ?',
      resume: 'Pénalité, garantie mobilisée, exclusion possible.',
      etapes: [
        'Chaque retard coûte la pénalité prévue au règlement, retenue sur la garantie en fin de cycle.',
        'Une cotisation non payée après le délai de grâce est couverte par la garantie.',
        'Après plusieurs retards, le créateur peut décider de vous exclure : rien n’est automatique.',
      ],
      categorie: 'TONTINE_LITIGE',
    ),
  ]),
  ThemeAide(code: 'COLLECTES', titre: 'Collectes', icone: AppIcones.collecte, couleur: Color(0xFFB26A00), articles: [
    ArticleAide(
      id: 'contribuer-collecte',
      titre: 'Contribuer à une collecte',
      resume: 'Depuis votre épargne, avec votre code PIN.',
      etapes: [
        'Dans Collectes, touchez « Contribuer avec un code » et saisissez le code reçu par SMS ou WhatsApp.',
        'Choisissez le montant, et si vous le souhaitez, de rester anonyme pour les autres membres.',
        'Confirmez avec votre code PIN.',
      ],
      bonASavoir: 'Même anonyme, votre établissement voit votre nom.',
      categorie: 'COLLECTE',
    ),
    ArticleAide(
      id: 'organiser-collecte',
      titre: 'Organiser une collecte',
      resume: 'Vous êtes trésorier, un proche de confiance valide chaque retrait.',
      etapes: [
        'Dans Collectes, créez la collecte : but, objectif et date facultatifs.',
        'Choisissez un validateur : un proche, client vérifié de votre établissement.',
        'Partagez le code de la collecte.',
      ],
      bonASavoir: 'Les contributions arrivent sur un compte propre à la collecte. Chaque retrait va sur votre épargne après l’accord du validateur '
          '(et de l’établissement pour les gros montants) ; l’établissement prélève une commission sur chaque retrait.',
      categorie: 'COLLECTE',
    ),
  ]),
  ThemeAide(code: 'SECURITE', titre: 'Sécurité', icone: AppIcones.securite, couleur: AppColors.rouge, articles: [
    ArticleAide(
      id: 'hors-ligne',
      titre: 'Utiliser l’application sans connexion',
      resume: 'Consultez votre solde et votre historique même sans réseau.',
      etapes: [
        'Sans réseau, ouvrez NTÊMO Fin comme d’habitude : votre code PIN ou votre empreinte est vérifié sur le téléphone.',
        'Un bandeau « Hors ligne » indique la date des données affichées : ce sont celles de votre dernière connexion.',
        'Vous consultez votre solde, votre historique, vos coffres, vos tontines, vos notifications et les relevés déjà ouverts.',
        'Dès que le réseau revient, tout est mis à jour automatiquement.',
      ],
      bonASavoir: 'Sans réseau, aucune opération d’argent n’est possible (dépôt, retrait, transfert, cotisation) : elles demandent toujours le serveur. Pour ouvrir l’application hors ligne, il faut avoir saisi son code PIN au moins une fois avec une connexion sur ce téléphone. Les données gardées sont chiffrées et effacées à la déconnexion, ou après 5 codes PIN erronés sans réseau.',
      categorie: 'SECURITE_FRAUDE',
    ),
    ArticleAide(
      id: 'pin-oublie',
      titre: 'J’ai oublié mon code PIN',
      resume: 'Confirmez votre identité et choisissez un nouveau code.',
      etapes: [
        'Sur l’écran du code, touchez « Code PIN oublié ? ».',
        'Confirmez votre identité : date de naissance et, si votre identité est vérifiée, numéro de votre pièce.',
        'Choisissez un nouveau code.',
      ],
      categorie: 'SECURITE_FRAUDE',
    ),
    ArticleAide(
      id: 'compte-bloque',
      titre: 'Mon compte est bloqué',
      resume: 'Après 5 codes PIN erronés, pour protéger votre argent.',
      etapes: [
        'Reconnectez-vous avec votre numéro et votre mot de passe.',
        'Confirmez votre identité, puis choisissez un nouveau code PIN.',
      ],
      bonASavoir: 'Après 5 erreurs d’identité, seule votre agence peut débloquer le compte.',
      categorie: 'SECURITE_FRAUDE',
    ),
    ArticleAide(
      id: 'appareil-inconnu',
      titre: 'Un appareil inconnu est connecté',
      resume: 'Déconnectez-le et changez votre code PIN.',
      etapes: [
        'Ouvrez Profil, puis « Sécurité du compte ».',
        'Touchez « Déconnecter » à côté de l’appareil inconnu.',
        'Changez votre code PIN et votre mot de passe, puis prévenez votre agence.',
      ],
      bonASavoir: 'Chaque nouvel appareil connecté à votre compte vous est signalé par une alerte de sécurité.',
      categorie: 'SECURITE_FRAUDE',
    ),
    ArticleAide(
      id: 'proteger-compte',
      titre: 'Protéger mon compte',
      resume: 'Votre code PIN et votre mot de passe ne se partagent pas.',
      etapes: [
        'Le code est demandé à l’ouverture, après 5 minutes d’inactivité et avant chaque retrait ou paiement.',
        'Activez l’empreinte dans « Sécurité du compte » pour ouvrir l’application sans montrer votre code.',
        'Ne communiquez jamais votre code PIN ni votre mot de passe, même à quelqu’un qui se présente comme un agent.',
      ],
      bonASavoir: 'Le support NTÊMO ne vous demandera jamais votre code PIN ni votre mot de passe.',
      categorie: 'SECURITE_FRAUDE',
    ),
  ]),
  ThemeAide(code: 'COMPTE', titre: 'Mon compte', icone: AppIcones.profil, couleur: Color(0xFF5B6B7F), articles: [
    ArticleAide(
      id: 'reclamation',
      titre: 'Suivre une réclamation',
      resume: 'Le support vous répond dans l’application.',
      etapes: [
        'Ouvrez « Aide et support », puis « Nouvelle réclamation ».',
        'Choisissez le sujet, décrivez le problème et joignez jusqu’à $piecesMax photos ou PDF si besoin.',
        'Vous êtes prévenu à chaque réponse ; vous répondez au support depuis la réclamation.',
      ],
      bonASavoir: 'Notre objectif est de traiter chaque réclamation en $delaiCibleHeures heures.',
      categorie: 'AUTRE',
    ),
    ArticleAide(
      id: 'preferences',
      titre: 'Changer la langue ou l’apparence',
      resume: 'Français ou anglais, mode clair ou sombre.',
      etapes: [
        'Ouvrez le menu, puis « Préférences ».',
        'Choisissez la langue et le mode clair ou sombre.',
      ],
      bonASavoir: 'Ces préférences sont enregistrées sur cet appareil.',
      categorie: 'AUTRE',
    ),
    ArticleAide(
      id: 'supprimer-compte',
      titre: 'Supprimer mon compte',
      resume: 'Possible une fois votre argent retiré et vos engagements terminés.',
      etapes: [
        'Retirez l’argent de votre épargne, videz et clôturez vos coffres.',
        'Quittez vos tontines (ou attendez leur fin) et soldez les collectes dont vous êtes responsable.',
        'Dans Profil, touchez « Supprimer mon compte » et confirmez.',
      ],
      bonASavoir: 'Votre établissement garde votre fiche, vos pièces et l’historique de vos opérations le temps que la loi l’exige.',
      categorie: 'COMPTE_KYC',
    ),
  ]),
];

/// Les articles les plus demandés, montrés sur la page « Aide et support ».
List<(ThemeAide, ArticleAide)> get articlesFrequents => [
      for (final id in const ['operation-absente', 'pin-oublie', 'compte-bloque', 'versement-programme'])
        for (final t in themesAide)
          for (final a in t.articles)
            if (a.id == id) (t, a),
    ];
