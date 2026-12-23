import 'package:flutter/material.dart';
import 'package:flutter_localizations/flutter_localizations.dart';
import 'core/app_theme.dart';
import 'core/cles.dart';
import 'core/widgets/marque.dart';
import 'screens/auth/porte_entree.dart';
import 'services/session.dart';

class NtemoApp extends StatelessWidget {
  final Widget home;

  /// Ce qui entoure le navigateur : la session en direct, ou une session figée dans les tests.
  final Widget Function(Widget navigateur) portee;

  const NtemoApp({super.key, this.home = const Lancement(child: PorteEntree()), this.portee = _sessionEnDirect});

  static Widget _sessionEnDirect(Widget navigateur) => SessionPortee(child: navigateur);

  @override
  Widget build(BuildContext context) {
    return MaterialApp(
      debugShowCheckedModeBanner: false,
      navigatorKey: navigateurNtemo,
      scaffoldMessengerKey: messagerNtemo,
      title: 'NTÊMO Fin',
      theme: AppTheme.light,
      locale: const Locale('fr'),
      supportedLocales: const [Locale('fr')],
      localizationsDelegates: GlobalMaterialLocalizations.delegates,
      home: home,
      builder: (context, navigateur) => portee(navigateur!),
    );
  }
}

// Alias pour compatibilité
typedef MobileMockupsApp = NtemoApp;
