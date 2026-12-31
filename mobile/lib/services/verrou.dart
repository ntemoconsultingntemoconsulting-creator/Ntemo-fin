import 'dart:async';

import 'package:flutter/widgets.dart';

import '../models/securite.dart';
import 'client_service.dart';
import 'securite_locale.dart';

/// Ce que l'écran de verrouillage doit montrer.
enum EtatVerrou {
  /// Lecture de l'état de sécurité auprès du serveur.
  verification,

  /// Premier passage : le client choisit son code PIN.
  creerPin,

  /// Ouverture ou retour après inactivité : PIN ou empreinte.
  saisirPin,

  /// Compte bloqué (ou PIN oublié) sans connexion récente : il faut se reconnecter (mot de passe ou Google).
  reconnexion,

  /// Connexion récente : vérification d'identité puis nouveau PIN.
  reinitialiser,

  /// Application ouverte.
  ouvert,

  /// Serveur injoignable.
  erreur,
}

/// Verrou de l'application [SEC-01, SEC-02, SEC-05] : PIN (ou empreinte) à l'ouverture et après
/// [delaiInactivite] sans toucher l'écran ou en arrière-plan. Le serveur vérifie tout ; ce verrou
/// ne fait que montrer le bon écran.
class Verrou extends ChangeNotifier {
  Verrou({SecuriteLocale? locale, ClientService? service, this.delaiInactivite = const Duration(minutes: 5)})
      : _localeFixe = locale,
        _serviceFixe = service {
    actif = this;
    // Passer d'un champ à l'autre est une activité, même sans toucher l'écran (touche « Suivant »).
    FocusManager.instance.addListener(activite);
  }

  /// Verrou de la session en cours : les écrans y signalent les sorties voulues (galerie de photos).
  static Verrou? actif;

  /// Durée maximale d'une sortie voulue (galerie, appareil photo du téléphone) : au-delà, code PIN.
  static const sortieMaximale = Duration(minutes: 10);

  /// Délai quand un champ de texte est en cours de saisie : le clavier du téléphone ne touche pas
  /// l'écran de l'application, la frappe ne repousse donc pas le verrouillage. Le client qui remplit
  /// un long formulaire (vérification d'identité) n'est pas interrompu ; au-delà, code PIN.
  static const delaiSaisie = Duration(minutes: 15);

  /// Heure courante (remplacée dans les tests).
  static DateTime Function() horloge = DateTime.now;

  /// Un champ de texte a-t-il le focus ? (remplacé dans les tests)
  static bool Function() saisieEnCours = champDeTexteActif;
  static bool champDeTexteActif() {
    final c = FocusManager.instance.primaryFocus?.context;
    return c != null && c.findAncestorWidgetOfExactType<EditableText>() != null;
  }

  final SecuriteLocale? _localeFixe;
  final ClientService? _serviceFixe;
  SecuriteLocale get locale => _localeFixe ?? SecuriteLocale.instance;
  ClientService get service => _serviceFixe ?? ClientService.instance;
  final Duration delaiInactivite;

  var _etat = EtatVerrou.verification;
  EtatVerrou get etat => _etat;
  EtatSecurite? securite;
  String? appareilId;
  String? erreur;

  /// Empreinte activée sur cet appareil et utilisable maintenant.
  bool biometriePrete = false;

  /// L'empreinte peut être activée sur cet appareil (capteur présent, pas un navigateur).
  bool biometrieMaterielle = false;

  DateTime _derniereActivite = horloge();
  Timer? _minuteur;
  bool _ferme = false;

  bool get ouvert => _etat == EtatVerrou.ouvert;
  int? get longueurPin => securite?.pinLongueur;

  void _changer(EtatVerrou e) {
    if (_ferme) return;
    _etat = e;
    notifyListeners();
  }

  /// Après la connexion (fiche chargée) : enregistre l'appareil et choisit l'écran.
  Future<void> demarrer() async {
    erreur = null;
    _changer(EtatVerrou.verification);
    try {
      final id = appareilId = await locale.appareilId();
      final s = securite = await service.enregistrerAppareil(appareilId: id, nom: locale.nomAppareil, plateforme: locale.plateforme);
      if (s.revoque) {
        // Déconnecté à distance et pas de nouvelle connexion depuis : retour à la connexion.
        await service.deconnecter();
        return;
      }
      biometrieMaterielle = await locale.biometrieDisponible();
      biometriePrete = s.biometrie && biometrieMaterielle && await locale.cleBiometrie() != null;
      final oublie = await locale.pinOublie();
      if (!s.pinDefini) {
        _changer(EtatVerrou.creerPin);
      } else if (s.bloque || oublie) {
        _changer(s.connexionRecente ? EtatVerrou.reinitialiser : EtatVerrou.reconnexion);
      } else {
        _changer(EtatVerrou.saisirPin);
      }
    } on ErreurApp catch (e) {
      erreur = e.message;
      _changer(EtatVerrou.erreur);
    } catch (e) {
      erreur = 'Vérification de la sécurité impossible. Vérifiez votre connexion puis réessayez.';
      _changer(EtatVerrou.erreur);
    }
  }

  void _ouvrir() {
    _derniereActivite = horloge();
    _minuteur?.cancel();
    _minuteur = Timer.periodic(const Duration(seconds: 15), (_) => verifierInactivite());
    _changer(EtatVerrou.ouvert);
  }

  /// Toucher l'écran repousse le verrouillage.
  void activite() => _derniereActivite = horloge();

  /// Verrouille si l'application est restée inactive trop longtemps (appelé aussi au retour au premier plan).
  /// Pas pendant une sortie voulue : son retour est jugé par [pendantSortie].
  void verifierInactivite() {
    if (_sortieLe != null) return;
    final delai = saisieEnCours() && delaiSaisie > delaiInactivite ? delaiSaisie : delaiInactivite;
    if (ouvert && horloge().difference(_derniereActivite) >= delai) verrouiller();
  }

  DateTime? _sortieLe;

  /// Le client quitte l'application pour une action qu'il vient de lancer (choisir une photo dans la
  /// galerie…) : ce temps n'est pas de l'inactivité. Au retour avant [sortieMaximale], il reprend sans
  /// code PIN ; au-delà, le code PIN est demandé (téléphone peut-être laissé sans surveillance).
  Future<T> pendantSortie<T>(Future<T> Function() action) async {
    _sortieLe = horloge();
    try {
      return await action();
    } finally {
      final duree = horloge().difference(_sortieLe!);
      _sortieLe = null;
      if (duree <= sortieMaximale) {
        activite();
      } else {
        verrouiller();
      }
    }
  }

  /// [pendantSortie] du verrou actif, ou l'action seule s'il n'y en a pas (tests, avant la connexion).
  static Future<T> sortie<T>(Future<T> Function() action) => actif?.pendantSortie(action) ?? action();

  void verrouiller() {
    _minuteur?.cancel();
    if (ouvert) _changer(EtatVerrou.saisirPin);
  }

  /// Le serveur a bloqué le compte (5e code erroné, ici ou pendant une opération).
  void compteBloque() {
    _minuteur?.cancel();
    securite = EtatSecurite(pinDefini: true, pinLongueur: longueurPin, bloque: true);
    _changer(EtatVerrou.reconnexion);
  }

  Future<void> creerPin(String pin) async {
    securite = await service.definirPin(appareilId: appareilId!, pin: pin);
    _ouvrir();
  }

  /// Renvoie le message d'erreur à montrer, ou null si l'application est ouverte.
  Future<String?> saisirPin(String pin) async {
    try {
      await service.deverrouiller(appareilId: appareilId!, pin: pin);
      _ouvrir();
      return null;
    } on ErreurApp catch (e) {
      if (e.raison == 'PIN_BLOQUE') compteBloque();
      return e.message;
    }
  }

  /// Empreinte ou visage : null si ouvert, sinon le message à montrer (vide si le client a annulé).
  Future<String?> ouvrirParBiometrie() async {
    if (!biometriePrete) return '';
    if (!await locale.authentifier('Ouvrir NTÊMO Fin')) return '';
    final cle = await locale.cleBiometrie();
    if (cle == null) {
      biometriePrete = false;
      notifyListeners();
      return 'Empreinte indisponible : saisissez votre code PIN.';
    }
    try {
      await service.deverrouiller(appareilId: appareilId!, cleBiometrie: cle);
      _ouvrir();
      return null;
    } on ErreurApp catch (e) {
      if (e.raison == 'PIN_BLOQUE') {
        compteBloque();
      } else {
        // Clé refusée (désactivée ailleurs…) : on l'oublie, le PIN reste possible.
        await locale.garderCleBiometrie(null);
        biometriePrete = false;
        notifyListeners();
      }
      return e.message;
    }
  }

  /// « Code PIN oublié » : vérification d'identité tout de suite si la connexion est récente,
  /// sinon nouvelle connexion d'abord (le drapeau survit à la déconnexion).
  Future<void> pinOublie() async {
    await locale.marquerPinOublie(true);
    if (securite?.connexionRecente == true) {
      _changer(EtatVerrou.reinitialiser);
    } else {
      await service.deconnecter();
    }
  }

  /// Bouton de l'écran de blocage : nouvelle connexion (mot de passe ou Google).
  Future<void> reconnecter() async {
    await locale.marquerPinOublie(true);
    await service.deconnecter();
  }

  Future<void> reinitialiser({required String nouveau, required DateTime naissance, String? numeroPiece}) async {
    securite = await service.reinitialiserPin(appareilId: appareilId!, nouveau: nouveau, naissance: naissance, numeroPiece: numeroPiece);
    await locale.marquerPinOublie(false);
    _ouvrir();
  }

  /// Abandon de la réinitialisation : retour à la saisie du PIN (s'il n'est pas bloqué).
  Future<void> annulerReinitialisation() async {
    await locale.marquerPinOublie(false);
    _changer(securite?.bloque == true ? EtatVerrou.reconnexion : EtatVerrou.saisirPin);
  }

  Future<void> activerBiometrie(String pin) async {
    if (!await locale.authentifier('Activer l’empreinte pour NTÊMO Fin')) throw const ErreurApp('Empreinte non confirmée.');
    final cle = await service.activerBiometrie(appareilId: appareilId!, pin: pin);
    await locale.garderCleBiometrie(cle);
    biometriePrete = true;
    notifyListeners();
  }

  Future<void> desactiverBiometrie() async {
    await service.desactiverBiometrie(appareilId!);
    await locale.garderCleBiometrie(null);
    biometriePrete = false;
    notifyListeners();
  }

  Future<void> changerPin({required String ancien, required String nouveau}) async {
    try {
      securite = await service.changerPin(appareilId: appareilId!, ancien: ancien, nouveau: nouveau);
      notifyListeners();
    } on ErreurApp catch (e) {
      if (e.raison == 'PIN_BLOQUE') compteBloque();
      rethrow;
    }
  }

  @override
  void dispose() {
    _ferme = true;
    _minuteur?.cancel();
    FocusManager.instance.removeListener(activite);
    if (identical(actif, this)) actif = null;
    super.dispose();
  }
}

/// Donne le verrou aux écrans (sécurité du compte, demande du PIN avant une opération).
class VerrouPortee extends InheritedNotifier<Verrou> {
  const VerrouPortee({super.key, required Verrou verrou, required super.child}) : super(notifier: verrou);

  static Verrou? maybeOf(BuildContext context) => context.dependOnInheritedWidgetOfExactType<VerrouPortee>()?.notifier;
  static Verrou of(BuildContext context) => maybeOf(context)!;
}
