import 'package:flutter/material.dart';

import '../core/app_icones.dart';
import '../core/app_theme.dart';
import '../core/preferences_app.dart';
import '../screens/argent/historique_screen.dart';
import '../screens/identity/identity_screen.dart';
import '../screens/notifications/notifications_screen.dart';
import '../screens/profil/preferences_screen.dart';
import '../screens/savings/save_screen.dart';
import '../screens/security/security_screen.dart';
import '../screens/vaults/montant_coffre_screen.dart';
import '../screens/withdrawals/withdraw_screen.dart';

class MenuClient extends StatelessWidget {
  final List<(IconData, IconData, String)> onglets;
  final int ongletActif;
  final VoidCallback fermer;
  final ValueChanged<int> choisirOnglet;
  final ValueChanged<Widget> ouvrir;

  const MenuClient({
    super.key,
    required this.onglets,
    required this.ongletActif,
    required this.fermer,
    required this.choisirOnglet,
    required this.ouvrir,
  });

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final palette = theme.colorScheme;
    Widget rubrique(String titre) => Padding(
      padding: const EdgeInsets.fromLTRB(12, 12, 12, 4),
      child: Text(
        titre,
        style: theme.textTheme.labelLarge?.copyWith(
          color: palette.onSurfaceVariant,
        ),
      ),
    );
    Widget entree(
      IconData icone,
      String libelle, {
      required VoidCallback onTap,
      bool active = false,
    }) => ListTile(
      dense: true,
      minTileHeight: 48,
      contentPadding: const EdgeInsets.symmetric(horizontal: 12),
      horizontalTitleGap: 12,
      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12)),
      selected: active,
      selectedTileColor: palette.primaryContainer,
      leading: Icon(
        icone,
        color: active ? palette.primary : palette.onSurfaceVariant,
        size: 22,
      ),
      title: Text(libelle),
      onTap: onTap,
    );
    Widget destination(IconData icone, String libelle, Widget page) =>
        entree(icone, libelle, onTap: () => ouvrir(page));

    return Drawer(
      backgroundColor: palette.surface,
      semanticLabel: context.tr('Menu client', 'Client menu'),
      child: SafeArea(
        child: Column(
          children: [
            Padding(
              padding: const EdgeInsets.fromLTRB(24, 12, 12, 8),
              child: Row(
                children: [
                  Expanded(
                    child: Text(
                      'NTÊMO FIN',
                      style: AppTexte.titreEcran.copyWith(fontSize: 22),
                    ),
                  ),
                  IconButton(
                    tooltip: context.tr('Fermer le menu', 'Close menu'),
                    onPressed: fermer,
                    icon: const Icon(AppIcones.fermer),
                  ),
                ],
              ),
            ),
            const Divider(height: 1),
            Expanded(
              child: ListView(
                padding: const EdgeInsets.fromLTRB(12, 4, 12, 20),
                children: [
                  rubrique(context.tr('Navigation', 'Navigation')),
                  for (final (index, (icone, active, libelle))
                      in onglets.indexed)
                    entree(
                      ongletActif == index ? active : icone,
                      libelle,
                      active: ongletActif == index,
                      onTap: () => choisirOnglet(index),
                    ),
                  rubrique(context.tr('Opérations', 'Transactions')),
                  destination(
                    AppIcones.depot,
                    context.tr('Déposer', 'Deposit'),
                    const SaveScreen(),
                  ),
                  destination(
                    AppIcones.retrait,
                    context.tr('Retirer', 'Withdraw'),
                    const WithdrawScreen(),
                  ),
                  destination(
                    AppIcones.epargner,
                    context.tr('Épargner', 'Save'),
                    const EpargnerScreen(),
                  ),
                  destination(
                    AppIcones.historique,
                    context.tr(
                      'Historique des opérations',
                      'Transaction history',
                    ),
                    const HistoriqueScreen(),
                  ),
                  rubrique(
                    context.tr('Compte et sécurité', 'Account and security'),
                  ),
                  destination(
                    AppIcones.cloche,
                    'Notifications',
                    const NotificationsScreen(),
                  ),
                  destination(
                    AppIcones.identite,
                    context.tr(
                      'Vérification d’identité',
                      'Identity verification',
                    ),
                    const IdentityScreen(),
                  ),
                  destination(
                    AppIcones.securite,
                    context.tr('Sécurité du compte', 'Account security'),
                    const SecurityScreen(),
                  ),
                  if (PreferencesPortee.maybeOf(context) != null) ...[
                    rubrique(context.tr('Préférences', 'Preferences')),
                    destination(
                      theme.brightness == Brightness.dark
                          ? AppIcones.soleil
                          : AppIcones.lune,
                      context.tr('Mode clair ou sombre', 'Light or dark mode'),
                      const PreferencesScreen(
                        section: SectionPreferences.apparence,
                      ),
                    ),
                    destination(
                      AppIcones.langue,
                      context.tr('Changer de langue', 'Change language'),
                      const PreferencesScreen(
                        section: SectionPreferences.langue,
                      ),
                    ),
                  ],
                ],
              ),
            ),
          ],
        ),
      ),
    );
  }
}
