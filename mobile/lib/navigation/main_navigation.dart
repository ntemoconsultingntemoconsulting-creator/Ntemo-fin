import 'package:flutter/material.dart';
import '../screens/home/home_screen.dart';
import '../screens/vaults/vaults_screen.dart';
import '../screens/tontines/tontine_screen.dart';
import '../screens/collectes/collectes_screen.dart';
import '../screens/profil/profil_screen.dart';

/// Les cinq onglets du client : Accueil (argent du quotidien), Coffres, Tontines, Collectes et
/// Profil (identité, historique, sécurité, textes, déconnexion).
class MainNavigation extends StatefulWidget {
  const MainNavigation({super.key});
  @override
  State<MainNavigation> createState() => _MainNavigationState();
}

class _MainNavigationState extends State<MainNavigation> {
  int selectedIndex = 0;
  // Un onglet n'est construit qu'à sa première visite (pas d'appel au serveur pour un onglet jamais ouvert).
  final _visites = <int>{0};

  final pages = const [HomeScreen(), VaultsScreen(), TontineScreen(), CollectesScreen(), ProfilScreen()];

  @override
  Widget build(BuildContext context) => Scaffold(
    body: SafeArea(
      child: IndexedStack(
        index: selectedIndex,
        children: [for (final (i, p) in pages.indexed) _visites.contains(i) ? p : const SizedBox.shrink()],
      ),
    ),
    // Une fine ligne plutôt qu'une ombre : la barre se fait oublier.
    bottomNavigationBar: DecoratedBox(
      decoration: const BoxDecoration(
        border: Border(top: BorderSide(color: Color(0xFFEDF0F7))),
      ),
      child: NavigationBar(
        selectedIndex: selectedIndex,
        onDestinationSelected: (value) => setState(() {
          selectedIndex = value;
          _visites.add(value);
        }),
        destinations: const [
          NavigationDestination(icon: Icon(Icons.home_outlined), selectedIcon: Icon(Icons.home_rounded), label: 'Accueil'),
          NavigationDestination(icon: Icon(Icons.savings_outlined), selectedIcon: Icon(Icons.savings_rounded), label: 'Coffres'),
          NavigationDestination(icon: Icon(Icons.groups_outlined), selectedIcon: Icon(Icons.groups_rounded), label: 'Tontines'),
          NavigationDestination(
            icon: Icon(Icons.volunteer_activism_outlined),
            selectedIcon: Icon(Icons.volunteer_activism_rounded),
            label: 'Collectes',
          ),
          NavigationDestination(icon: Icon(Icons.person_outline_rounded), selectedIcon: Icon(Icons.person_rounded), label: 'Profil'),
        ],
      ),
    ),
  );
}
