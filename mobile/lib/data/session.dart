import 'dart:async';

import 'package:firebase_auth/firebase_auth.dart';
import 'package:flutter/material.dart';

import 'models.dart';
import 'repository.dart';

/// État de session partagé par tous les écrans : utilisateur Firebase,
/// profil Firestore (temps réel) et configuration globale.
class Session {
  final User? auth;
  final AppUser? user;
  final AppConfig config;
  final bool loadingUser;
  final Object? error;
  const Session({
    this.auth,
    this.user,
    this.config = AppConfig.defaults,
    this.loadingUser = false,
    this.error,
  });

  static Session of(BuildContext context) {
    final scope = context.dependOnInheritedWidgetOfExactType<_SessionInherited>();
    assert(scope != null, 'SessionScope manquant');
    return scope!.session;
  }

  /// Profil courant. À n'utiliser que sous MainNavigation (profil chargé).
  static AppUser userOf(BuildContext context) => of(context).user!;
  static AppConfig configOf(BuildContext context) => of(context).config;
}

class SessionScope extends StatefulWidget {
  final Widget child;
  const SessionScope({super.key, required this.child});

  @override
  State<SessionScope> createState() => _SessionScopeState();
}

class _SessionScopeState extends State<SessionScope> {
  StreamSubscription<User?>? _authSub;
  StreamSubscription<AppUser?>? _userSub;
  StreamSubscription<AppConfig>? _configSub;
  Session _session = const Session(loadingUser: true);

  @override
  void initState() {
    super.initState();
    _authSub = FirebaseAuth.instance.authStateChanges().listen(_onAuth, onError: (Object e) {
      setState(() => _session = Session(error: e));
    });
  }

  void _onAuth(User? user) {
    _userSub?.cancel();
    _configSub?.cancel();
    _userSub = null;
    _configSub = null;
    if (user == null) {
      setState(() => _session = const Session());
      return;
    }
    setState(() => _session = Session(auth: user, loadingUser: true, config: _session.config));

    final repo = Repo.instance;
    _configSub = repo.watchConfig().listen((config) {
      setState(() => _session = Session(
            auth: _session.auth,
            user: _session.user,
            config: config,
            loadingUser: _session.loadingUser,
          ));
    });
    _userSub = repo.watchUser().listen(
      (profile) => setState(() => _session = Session(
            auth: user,
            user: profile,
            config: _session.config,
            loadingUser: profile == null,
          )),
      onError: (Object e) => setState(() => _session = Session(
            auth: user,
            config: _session.config,
            error: e,
          )),
    );
    // Crée le profil s'il manque, puis journalise la connexion.
    repo
        .ensureProfile()
        .then((_) => repo.recordLogin())
        .catchError((Object e) => debugPrint('Initialisation de session : $e'));
  }

  @override
  void dispose() {
    _authSub?.cancel();
    _userSub?.cancel();
    _configSub?.cancel();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) =>
      _SessionInherited(session: _session, child: widget.child);
}

class _SessionInherited extends InheritedWidget {
  final Session session;
  const _SessionInherited({required this.session, required super.child});

  @override
  bool updateShouldNotify(_SessionInherited old) => old.session != session;
}
