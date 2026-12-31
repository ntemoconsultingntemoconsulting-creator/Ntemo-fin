import 'package:flutter/material.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';

/// Préférences de cet appareil, indépendantes de la session du client.
class PreferencesApp extends ChangeNotifier {
  PreferencesApp({FlutterSecureStorage? stockage}) : _stockage = stockage;

  static const _cleTheme = 'interface.theme';
  static const _cleLangue = 'interface.langue';
  static const langues = [Locale('fr'), Locale('en')];

  final FlutterSecureStorage? _stockage;
  ThemeMode _theme = ThemeMode.system;
  Locale _langue = langues.first;
  Future<void> _ecritures = Future.value();

  ThemeMode get theme => _theme;
  Locale get langue => _langue;

  static Future<PreferencesApp> charger() async {
    const stockage = FlutterSecureStorage();
    final preferences = PreferencesApp(stockage: stockage);
    try {
      final valeurs = await Future.wait([
        stockage.read(key: _cleTheme),
        stockage.read(key: _cleLangue),
      ]);
      preferences._theme = ThemeMode.values.firstWhere(
        (mode) => mode.name == valeurs[0],
        orElse: () => ThemeMode.system,
      );
      preferences._langue = langues.firstWhere(
        (locale) => locale.languageCode == valeurs[1],
        orElse: () => langues.first,
      );
    } on Exception {
      // Une indisponibilité du stockage local ne doit pas empêcher l’ouverture de l’application.
    }
    return preferences;
  }

  Future<void> choisirTheme(ThemeMode valeur) {
    _theme = valeur;
    notifyListeners();
    return _enregistrer(_cleTheme, valeur.name);
  }

  Future<void> choisirLangue(Locale valeur) {
    if (!langues.contains(valeur)) return Future.value();
    _langue = valeur;
    notifyListeners();
    return _enregistrer(_cleLangue, valeur.languageCode);
  }

  Future<void> _enregistrer(String cle, String valeur) {
    final stockage = _stockage;
    if (stockage == null) return Future.value();
    final ecriture = _ecritures.then(
      (_) => stockage.write(key: cle, value: valeur),
    );
    _ecritures = ecriture.then<void>(
      (_) {},
      onError: (Object _, StackTrace _) {},
    );
    return ecriture;
  }
}

class PreferencesPortee extends InheritedNotifier<PreferencesApp> {
  const PreferencesPortee({
    super.key,
    required PreferencesApp preferences,
    required super.child,
  }) : super(notifier: preferences);

  static PreferencesApp? maybeOf(BuildContext context) =>
      context.dependOnInheritedWidgetOfExactType<PreferencesPortee>()?.notifier;
}

extension LangueInterface on BuildContext {
  String tr(String fr, String en) =>
      PreferencesPortee.maybeOf(this)?.langue.languageCode == 'en' ? en : fr;
}
