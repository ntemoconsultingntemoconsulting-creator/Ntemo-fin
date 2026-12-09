import 'package:flutter/material.dart';
import '../core/app_theme.dart';
import '../screens/home/home_screen.dart';
import '../screens/vaults/vaults_screen.dart';
import '../screens/tontines/tontine_screen.dart';
import '../screens/collectes/collectes_screen.dart';
import '../screens/savings/save_screen.dart';
import '../screens/withdrawals/withdraw_screen.dart';
import '../screens/identity/identity_screen.dart';
import '../screens/security/security_screen.dart';
import '../screens/agent/agent_screen.dart';
import '../screens/argent/historique_screen.dart';
import '../services/client_service.dart';

class MainNavigation extends StatefulWidget {
  const MainNavigation({super.key});
  @override
  State<MainNavigation> createState() => _MainNavigationState();
}

class _MainNavigationState extends State<MainNavigation> {
  int selectedIndex = 0;
  // Un onglet n'est construit qu'à sa première visite (pas d'appel au serveur pour un onglet jamais ouvert).
  final _visites = <int>{0};

  final pages = const [
    HomeScreen(),
    VaultsScreen(),
    TontineScreen(),
    CollectesScreen(),
  ];

  void _open(Widget page) {
    Navigator.of(context).push(MaterialPageRoute(builder: (_) => page));
  }

  void _showMore() {
    showModalBottomSheet(
      context: context,
      showDragHandle: true,
      builder: (sheetContext) => SafeArea(
        child: Wrap(children: [
          _menuItem(sheetContext, Icons.south_west, 'Déposer', const SaveScreen()),
          _menuItem(sheetContext, Icons.north_east, 'Retirer', const WithdrawScreen()),
          _menuItem(sheetContext, Icons.receipt_long_outlined, 'Historique', const HistoriqueScreen()),
          _menuItem(sheetContext, Icons.verified_user_outlined, 'Vérification d’identité', const IdentityScreen()),
          _menuItem(sheetContext, Icons.security_outlined, 'Sécurité du compte', const SecurityScreen()),
          _menuItem(sheetContext, Icons.point_of_sale_outlined, 'Espace agent', const AgentScreen()),
          const Divider(),
          ListTile(
            leading: const Icon(Icons.logout, color: AppColors.navy),
            title: const Text('Se déconnecter'),
            onTap: () async {
              Navigator.pop(sheetContext);
              final ok = await showDialog<bool>(
                context: context,
                builder: (c) => AlertDialog(
                  title: const Text('Se déconnecter ?'),
                  content: const Text('Il faudra votre mot de passe (ou Google) pour revenir.'),
                  actions: [
                    TextButton(onPressed: () => Navigator.pop(c, false), child: const Text('Annuler')),
                    FilledButton(onPressed: () => Navigator.pop(c, true), child: const Text('Se déconnecter')),
                  ],
                ),
              );
              if (ok == true) await ClientService.instance.deconnecter();
            },
          ),
        ]),
      ),
    );
  }

  Widget _menuItem(BuildContext sheetContext, IconData icon, String label, Widget page) =>
    ListTile(
      leading: Icon(icon, color: AppColors.navy),
      title: Text(label),
      onTap: () {
        Navigator.pop(sheetContext);
        _open(page);
      },
    );

  @override
  Widget build(BuildContext context) => Scaffold(
    body: SafeArea(
      child: IndexedStack(
        index: selectedIndex,
        children: [for (final (i, p) in pages.indexed) _visites.contains(i) ? p : const SizedBox.shrink()],
      ),
    ),
    bottomNavigationBar: NavigationBar(
      selectedIndex: selectedIndex,
      onDestinationSelected: (value) => setState(() {
        selectedIndex = value;
        _visites.add(value);
      }),
      backgroundColor: Colors.white,
      indicatorColor: const Color(0xFFE5F5EC),
      destinations: const [
        NavigationDestination(icon: Icon(Icons.home_outlined), selectedIcon: Icon(Icons.home), label: 'Accueil'),
        NavigationDestination(icon: Icon(Icons.account_balance_wallet_outlined), label: 'Coffres'),
        NavigationDestination(icon: Icon(Icons.groups_outlined), label: 'Tontines'),
        NavigationDestination(icon: Icon(Icons.volunteer_activism_outlined), label: 'Collectes'),
      ],
    ),
    floatingActionButton: FloatingActionButton.small(
      backgroundColor: AppColors.navy,
      foregroundColor: Colors.white,
      onPressed: _showMore,
      tooltip: 'Plus d’options',
      child: const Icon(Icons.more_horiz),
    ),
  );
}
