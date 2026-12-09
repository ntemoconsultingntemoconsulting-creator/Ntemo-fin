import 'dart:async';

import 'package:firebase_auth/firebase_auth.dart';
import 'package:flutter/widgets.dart';

import '../models/client.dart';
import 'argent_client.dart';
import 'client_service.dart';
import 'tontines_suivi.dart';

/// Fiche et dossiers du client connecté, lus par les écrans sans nouvel appel au serveur.
/// Placé AU-DESSUS du navigateur (MaterialApp.builder) : les écrans ouverts par-dessus
/// l'accueil y ont accès eux aussi.
class SessionClient extends InheritedWidget {
  /// État de la connexion, pour la porte d'entrée.
  final EtatSession etat;
  final User? utilisateur;
  final FicheClient? _fiche;
  final List<DossierKyc> dossiers;
  final Object? erreur;

  const SessionClient({
    super.key,
    this.etat = EtatSession.pret,
    this.utilisateur,
    FicheClient? fiche,
    this.dossiers = const [],
    this.erreur,
    required super.child,
  }) : _fiche = fiche;

  static SessionClient of(BuildContext context) {
    final s = context.dependOnInheritedWidgetOfExactType<SessionClient>();
    assert(s != null, 'SessionClient absent : il doit entourer le navigateur (MaterialApp.builder).');
    return s!;
  }

  /// Fiche du client ; n'existe que lorsque l'état est « prêt ».
  FicheClient get fiche => _fiche!;
  DossierKyc? get dernierDossier => dossiers.isEmpty ? null : dossiers.first;
  bool get dossierEnExamen => dossiers.any((d) => d.enExamen);

  @override
  bool updateShouldNotify(SessionClient old) =>
      old.etat != etat || old.utilisateur?.uid != utilisateur?.uid || old._fiche != _fiche || old.dossiers != dossiers || old.erreur != erreur;
}

enum EtatSession { chargement, deconnecte, sansFiche, pret, erreur }

/// Suit en direct la connexion, la fiche et les dossiers du client : une décision de l'EMF
/// prise dans le portail apparaît aussitôt dans l'application.
class SessionPortee extends StatefulWidget {
  final Widget child;
  const SessionPortee({super.key, required this.child});
  @override
  State<SessionPortee> createState() => _SessionPorteeState();
}

class _SessionPorteeState extends State<SessionPortee> {
  StreamSubscription<User?>? _auth;
  StreamSubscription<FicheClient?>? _fiche;
  StreamSubscription<List<DossierKyc>>? _dossiers;
  var _etat = EtatSession.chargement;
  User? _utilisateur;
  FicheClient? _ficheClient;
  List<DossierKyc> _listeDossiers = const [];
  Object? _erreur;
  // Solde et historique : un suivi par client connecté.
  ArgentClient _argent = ArgentClient(source: () async => throw StateError('non connecté'));
  TontinesSuivi _tontines = TontinesSuivi(source: () async => throw StateError('non connecté'));

  @override
  void initState() {
    super.initState();
    _auth = FirebaseAuth.instance.authStateChanges().listen(_changementUtilisateur);
  }

  void _changementUtilisateur(User? u) {
    _fiche?.cancel();
    _dossiers?.cancel();
    _argent.dispose();
    _argent = u == null ? ArgentClient(source: () async => throw StateError('non connecté')) : ArgentClient();
    _tontines.dispose();
    _tontines = u == null ? TontinesSuivi(source: () async => throw StateError('non connecté')) : TontinesSuivi();
    setState(() {
      _utilisateur = u;
      _ficheClient = null;
      _listeDossiers = const [];
      _erreur = null;
      _etat = u == null ? EtatSession.deconnecte : EtatSession.chargement;
    });
    if (u == null) return;
    final service = ClientService.instance;
    _fiche = service.fiche(u.uid).listen(
      (f) {
        final avant = _ficheClient;
        setState(() {
          _ficheClient = f;
          _etat = f == null ? EtatSession.sansFiche : EtatSession.pret;
        });
        // Premier chargement, ou compte ouvert par l'EMF (niveau 2, numéro de compte) : relire le solde.
        if (f != null && (avant == null || avant.niveauKyc != f.niveauKyc || avant.numeroCompte != f.numeroCompte)) {
          _argent.rafraichir();
          if (f.niveauKyc >= 2) _tontines.rafraichir();
        }
      },
      onError: (Object e) => setState(() {
        _erreur = e;
        _etat = EtatSession.erreur;
      }),
    );
    _dossiers = service.dossiers(u.uid).listen(
      (l) => setState(() => _listeDossiers = l),
      // Lecture des dossiers impossible : l'écran d'identité reste utilisable sans l'historique.
      onError: (Object e) => debugPrint('Dossiers KYC illisibles : $e'),
    );
  }

  @override
  void dispose() {
    _auth?.cancel();
    _fiche?.cancel();
    _dossiers?.cancel();
    _argent.dispose();
    _tontines.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) => SessionClient(
        etat: _etat,
        utilisateur: _utilisateur,
        fiche: _ficheClient,
        dossiers: _listeDossiers,
        erreur: _erreur,
        child: ArgentPortee(argent: _argent, child: TontinesPortee(suivi: _tontines, child: widget.child)),
      );
}
