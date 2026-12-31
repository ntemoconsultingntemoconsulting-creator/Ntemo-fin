import 'package:flutter/material.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:ntemo_mobile/app.dart';
import 'package:ntemo_mobile/core/preferences_app.dart';
import 'package:ntemo_mobile/screens/profil/preferences_screen.dart';

void main() {
  test(
    'les préférences sont relues après la recréation de l’application',
    () async {
      FlutterSecureStorage.setMockInitialValues({});
      final preferences = await PreferencesApp.charger();
      await Future.wait([
        preferences.choisirTheme(ThemeMode.dark),
        preferences.choisirLangue(const Locale('en')),
        preferences.choisirTheme(ThemeMode.light),
      ]);
      preferences.dispose();

      final relues = await PreferencesApp.charger();
      addTearDown(relues.dispose);
      expect(relues.theme, ThemeMode.light);
      expect(relues.langue, const Locale('en'));
    },
  );

  testWidgets(
    'les choix de thème et de langue s’appliquent pendant la navigation',
    (tester) async {
      final preferences = PreferencesApp();
      addTearDown(preferences.dispose);
      await tester.pumpWidget(
        NtemoApp(
          preferences: preferences,
          home: const PreferencesScreen(),
          portee: (nav) => nav,
        ),
      );

      await tester.tap(find.text('Sombre'));
      await tester.pumpAndSettle();
      expect(
        Theme.of(tester.element(find.byType(PreferencesScreen))).brightness,
        Brightness.dark,
      );

      await tester.tap(find.text('English'));
      await tester.pumpAndSettle();
      expect(find.text('App language'), findsOneWidget);
      expect(
        Localizations.localeOf(tester.element(find.byType(PreferencesScreen))),
        const Locale('en'),
      );

      await tester.tap(find.text('Light'));
      await tester.pumpAndSettle();
      expect(
        Theme.of(tester.element(find.byType(PreferencesScreen))).brightness,
        Brightness.light,
      );
    },
  );
}
