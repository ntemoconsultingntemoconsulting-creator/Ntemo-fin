import 'package:flutter/material.dart';
import 'core/app_theme.dart';
import 'core/widgets/app_widgets.dart';
import 'data/session.dart';
import 'navigation/main_navigation.dart';
import 'screens/auth/login_screen.dart';

class NtemoApp extends StatelessWidget {
  const NtemoApp({super.key});

  @override
  Widget build(BuildContext context) => SessionScope(
        child: MaterialApp(
          debugShowCheckedModeBanner: false,
          title: 'Ntemo',
          theme: AppTheme.light,
          home: const AuthGate(),
        ),
      );
}

/// Affiche la connexion, un chargement, ou l'application selon la session.
class AuthGate extends StatelessWidget {
  const AuthGate({super.key});

  @override
  Widget build(BuildContext context) {
    final session = Session.of(context);
    if (session.auth == null) {
      return session.loadingUser
          ? const Scaffold(body: LoadingView())
          : const LoginScreen();
    }
    if (session.user == null) {
      return Scaffold(
        body: session.error != null ? ErrorView(error: session.error) : const LoadingView(),
      );
    }
    // La clé recrée la navigation (et ses flux) à chaque changement de compte.
    return MainNavigation(key: ValueKey(session.auth!.uid));
  }
}

// Alias pour compatibilité
typedef MobileMockupsApp = NtemoApp;
