import 'dart:async';

import 'package:firebase_auth/firebase_auth.dart';
import 'package:flutter/material.dart';

import '../core/cles.dart';
import '../models/client.dart';
import '../models/notification.dart';
import '../screens/notifications/notifications_screen.dart';
import '../screens/security/ecran_verrou.dart';
import 'argent_client.dart';
import 'client_service.dart';
import 'hors_ligne.dart';
import 'notifications.dart';
import 'tontines_suivi.dart';
import 'verrou.dart';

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

  static SessionClient? maybeOf(BuildContext context) => context.dependOnInheritedWidgetOfExactType<SessionClient>();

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

class _SessionPorteeState extends State<SessionPortee> with WidgetsBindingObserver {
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
  // Code PIN, empreinte, inactivité : un verrou par client connecté.
  Verrou _verrou = Verrou();
  // Notifications : la liste en direct, un suivi par client connecté.
  NotificationsSuivi _notifications = NotificationsSuivi();

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addObserver(this);
    _verrou.addListener(_verrouChange);
    ClientService.instance.surCompteBloque = () => _verrou.compteBloque();
    _auth = FirebaseAuth.instance.authStateChanges().listen(_changementUtilisateur);
    Push.instance.lienEnAttente.addListener(_ouvrirLienEnAttente);
    HorsLigne.instance.addListener(_horsLigneChange);
  }

  /// Sans réseau, le solde est relu toutes les 30 secondes ; dès que le serveur répond, tout est
  /// relu (solde, tontines) et l'appareil est revérifié.
  Timer? _reprise;
  bool _etaitHorsLigne = false;
  void _horsLigneChange() {
    final actif = HorsLigne.instance.actif;
    if (actif && _reprise == null) {
      _reprise = Timer.periodic(Verrou.delaiReprise, (_) => _argent.rafraichir());
    } else if (!actif) {
      _reprise?.cancel();
      _reprise = null;
      if (_etaitHorsLigne && _utilisateur != null) {
        _argent.rafraichir();
        if ((_ficheClient?.niveauKyc ?? 0) >= 2) _tontines.rafraichir();
        _verrou.reprendre();
      }
    }
    _etaitHorsLigne = actif;
  }

  void _verrouChange() {
    setState(() {});
    if (!_verrou.ouvert) return;
    // Application déverrouillée : notifications push branchées, puis l'écran d'une notification touchée.
    final id = _verrou.appareilId;
    if (id != null) Push.instance.brancher(id);
    _ouvrirLienEnAttente();
  }

  void _ouvrirLienEnAttente() {
    final lien = Push.instance.lienEnAttente.value;
    if (lien == null || !_verrou.ouvert) return;
    Push.instance.lienEnAttente.value = null;
    WidgetsBinding.instance.addPostFrameCallback((_) {
      final nav = navigateurNtemo.currentState;
      if (nav != null) ouvrirLien(nav, lien, _tontines);
    });
  }

  /// Notification arrivée pendant que l'application est ouverte : listes relues, message en bas d'écran.
  void _nouvelleNotification(NotificationClient n) {
    if (n.tontine) _tontines.rafraichir();
    if (n.collecte) changementsCollectes.value++;
    if (!_verrou.ouvert) return;
    final lien = n.lien;
    messagerNtemo.currentState
      ?..hideCurrentSnackBar()
      ..showSnackBar(SnackBar(
        content: Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.start, children: [
          Text(n.titre, style: const TextStyle(fontWeight: FontWeight.w800)),
          Text(n.corps, maxLines: 2, overflow: TextOverflow.ellipsis, style: const TextStyle(fontSize: 12, color: Colors.white70)),
        ]),
        behavior: SnackBarBehavior.floating,
        duration: const Duration(seconds: 6),
        action: lien == null
            ? null
            : SnackBarAction(
                label: 'Voir',
                onPressed: () {
                  _notifications.marquerLues([n.id]);
                  final nav = navigateurNtemo.currentState;
                  if (nav != null) ouvrirLien(nav, lien, _tontines);
                },
              ),
      ));
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState etat) {
    // Retour au premier plan après plus de 5 minutes : code PIN.
    if (etat == AppLifecycleState.resumed) _verrou.verifierInactivite();
  }

  void _changementUtilisateur(User? u) {
    _fiche?.cancel();
    _dossiers?.cancel();
    _argent.dispose();
    _argent = u == null ? ArgentClient(source: () async => throw StateError('non connecté')) : ArgentClient();
    _tontines.dispose();
    _tontines = u == null ? TontinesSuivi(source: () async => throw StateError('non connecté')) : TontinesSuivi();
    _notifications.dispose();
    _notifications = u == null
        ? NotificationsSuivi()
        : NotificationsSuivi(source: ClientService.instance.notifications(u.uid), surNouvelle: _nouvelleNotification);
    _verrou.removeListener(_verrouChange);
    _verrou.dispose();
    _verrou = Verrou(uid: u?.uid)..addListener(_verrouChange);
    setState(() {
      _utilisateur = u;
      _ficheClient = null;
      _listeDossiers = const [];
      _erreur = null;
      _etat = u == null ? EtatSession.deconnecte : EtatSession.chargement;
    });
    if (u == null) {
      Push.instance.oublier();
      return;
    }
    final service = ClientService.instance;
    _fiche = service.fiche(u.uid).listen(
      (f) {
        final avant = _ficheClient;
        setState(() {
          _ficheClient = f;
          _etat = f == null ? EtatSession.sansFiche : EtatSession.pret;
        });
        // Premier chargement, ou compte ouvert par l'EMF (niveau 2, numéro de compte) : relire le solde.
        if (f != null && avant == null) _verrou.demarrer();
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
    WidgetsBinding.instance.removeObserver(this);
    ClientService.instance.surCompteBloque = null;
    Push.instance.lienEnAttente.removeListener(_ouvrirLienEnAttente);
    HorsLigne.instance.removeListener(_horsLigneChange);
    _reprise?.cancel();
    _notifications.dispose();
    _verrou.dispose();
    _auth?.cancel();
    _fiche?.cancel();
    _dossiers?.cancel();
    _argent.dispose();
    _tontines.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    // Client inscrit mais application verrouillée : l'écran du code PIN recouvre l'application.
    final verrouille = _etat == EtatSession.pret && !_verrou.ouvert;
    return SessionClient(
      etat: _etat,
      utilisateur: _utilisateur,
      fiche: _ficheClient,
      dossiers: _listeDossiers,
      erreur: _erreur,
      child: VerrouPortee(
        verrou: _verrou,
        child: ArgentPortee(
          argent: _argent,
          child: TontinesPortee(
            suivi: _tontines,
            child: NotificationsPortee(
              suivi: _notifications,
              child: CoucheVerrou(verrou: _verrou, verrouille: verrouille, child: widget.child),
            ),
          ),
        ),
      ),
    );
  }
}
