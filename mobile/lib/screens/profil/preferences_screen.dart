import 'package:flutter/material.dart';

import '../../core/app_theme.dart';
import '../../core/app_icones.dart';
import '../../core/preferences_app.dart';
import '../../core/widgets/app_widgets.dart';

enum SectionPreferences { apparence, langue }

class PreferencesScreen extends StatelessWidget {
  final SectionPreferences? section;
  const PreferencesScreen({super.key, this.section});

  Future<void> _modifier(BuildContext context, Future<void> operation) async {
    try {
      await operation;
    } on Exception {
      if (!context.mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(
          content: Text(
            context.tr(
              'La préférence n’a pas pu être enregistrée sur cet appareil.',
              'The preference could not be saved on this device.',
            ),
          ),
        ),
      );
    }
  }

  @override
  Widget build(BuildContext context) {
    final preferences = PreferencesPortee.maybeOf(context)!;
    final apparence = context.tr('Apparence', 'Appearance');
    final langue = context.tr('Langue de l’application', 'App language');
    return AppScrollPage(
      title: switch (section) {
        SectionPreferences.apparence => apparence,
        SectionPreferences.langue => langue,
        null => context.tr('Préférences', 'Preferences'),
      },
      children: [
        if (section != SectionPreferences.langue) ...[
          if (section == null) sectionTitle(apparence),
          appCard(
            RadioGroup<ThemeMode>(
              groupValue: preferences.theme,
              onChanged: (valeur) {
                if (valeur != null) {
                  _modifier(context, preferences.choisirTheme(valeur));
                }
              },
              child: Column(
                children: [
                  RadioListTile(
                    value: ThemeMode.system,
                    secondary: const Icon(AppIcones.appareils),
                    title: Text(
                      context.tr('Comme l’appareil', 'System default'),
                    ),
                  ),
                  RadioListTile(
                    value: ThemeMode.light,
                    secondary: const Icon(AppIcones.soleil),
                    title: Text(context.tr('Clair', 'Light')),
                  ),
                  RadioListTile(
                    value: ThemeMode.dark,
                    secondary: const Icon(AppIcones.lune),
                    title: Text(context.tr('Sombre', 'Dark')),
                  ),
                ],
              ),
            ),
            padding: EdgeInsets.zero,
          ),
        ],
        if (section == null) vGap(AppSpace.l),
        if (section != SectionPreferences.apparence) ...[
          if (section == null) sectionTitle(langue),
          appCard(
            RadioGroup<Locale>(
              groupValue: preferences.langue,
              onChanged: (valeur) {
                if (valeur != null) {
                  _modifier(context, preferences.choisirLangue(valeur));
                }
              },
              child: const Column(
                children: [
                  RadioListTile(
                    value: Locale('fr'),
                    secondary: Icon(AppIcones.langue),
                    title: Text('Français'),
                  ),
                  RadioListTile(
                    value: Locale('en'),
                    secondary: Icon(AppIcones.langue),
                    title: Text('English'),
                  ),
                ],
              ),
            ),
            padding: EdgeInsets.zero,
          ),
        ],
      ],
    );
  }
}
