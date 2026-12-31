import 'package:flutter/material.dart';
import 'package:flutter_localizations/flutter_localizations.dart';
import 'core/app_theme.dart';
import 'core/preferences_app.dart';
import 'core/cles.dart';
import 'core/widgets/marque.dart';
import 'screens/auth/porte_entree.dart';
import 'services/session.dart';

class NtemoApp extends StatefulWidget {
  final Widget home;
  final PreferencesApp? preferences;

  /// Ce qui entoure le navigateur : la session en direct, ou une session figée dans les tests.
  final Widget Function(Widget navigateur) portee;

  const NtemoApp({
    super.key,
    this.home = const Lancement(child: PorteEntree()),
    this.portee = _sessionEnDirect,
    this.preferences,
  });

  static Widget _sessionEnDirect(Widget navigateur) =>
      SessionPortee(child: navigateur);

  @override
  State<NtemoApp> createState() => _NtemoAppState();
}

class _NtemoAppState extends State<NtemoApp> {
  final _preferencesLocales = PreferencesApp();

  @override
  void dispose() {
    _preferencesLocales.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final preferences = widget.preferences ?? _preferencesLocales;
    return PreferencesPortee(
      preferences: preferences,
      child: ListenableBuilder(
        listenable: preferences,
        builder: (context, _) => MaterialApp(
          debugShowCheckedModeBanner: false,
          navigatorKey: navigateurNtemo,
          scaffoldMessengerKey: messagerNtemo,
          title: 'NTÊMO Fin',
          theme: AppTheme.light,
          darkTheme: AppTheme.dark,
          themeMode: preferences.theme,
          locale: preferences.langue,
          supportedLocales: PreferencesApp.langues,
          localizationsDelegates: GlobalMaterialLocalizations.delegates,
          home: widget.home,
          builder: (context, navigateur) => widget.portee(navigateur!),
        ),
      ),
    );
  }
}

typedef MobileMockupsApp = NtemoApp;
