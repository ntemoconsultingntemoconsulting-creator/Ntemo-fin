import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import '../core/app_icones.dart';
import '../core/app_theme.dart';
import 'menu_client.dart';
import '../core/preferences_app.dart';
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
  final _scaffold = GlobalKey<ScaffoldState>();
  // Un onglet n'est construit qu'à sa première visite (pas d'appel au serveur pour un onglet jamais ouvert).
  final _visites = <int>{0};

  late final pages = [
    HomeScreen(
      ouvrirProfil: () => _choisir(4),
      ouvrirMenu: () => _scaffold.currentState?.openDrawer(),
    ),
    const VaultsScreen(),
    const TontineScreen(),
    const CollectesScreen(),
    const ProfilScreen(),
  ];

  List<(IconData, IconData, String)> get _onglets => [
    (AppIcones.accueil, AppIcones.accueilPlein, context.tr('Accueil', 'Home')),
    (AppIcones.coffre, AppIcones.coffrePlein, context.tr('Coffres', 'Vaults')),
    (AppIcones.tontine, AppIcones.tontinePlein, 'Tontines'),
    (
      AppIcones.collecte,
      AppIcones.collectePlein,
      context.tr('Collectes', 'Funds'),
    ),
    (AppIcones.profil, AppIcones.profilPlein, context.tr('Profil', 'Profile')),
  ];

  void _choisir(int index) => setState(() {
    selectedIndex = index;
    _visites.add(index);
  });

  void _ouvrirDepuisMenu(Widget page) {
    final navigateur = Navigator.of(context);
    _scaffold.currentState?.closeDrawer();
    navigateur.push(MaterialPageRoute(builder: (_) => page));
  }

  @override
  Widget build(BuildContext context) => AnnotatedRegion(
    value: Theme.of(context).brightness == Brightness.dark
        ? SystemUiOverlayStyle.light
        : SystemUiOverlayStyle.dark,
    child: Scaffold(
      key: _scaffold,
      drawer: MenuClient(
        onglets: _onglets,
        ongletActif: selectedIndex,
        fermer: () => _scaffold.currentState?.closeDrawer(),
        choisirOnglet: (index) {
          _scaffold.currentState?.closeDrawer();
          _choisir(index);
        },
        ouvrir: _ouvrirDepuisMenu,
      ),
      body: SafeArea(
        child: IndexedStack(
          index: selectedIndex,
          children: [
            for (final (i, p) in pages.indexed)
              _visites.contains(i) ? p : const SizedBox.shrink(),
          ],
        ),
      ),
      bottomNavigationBar: BarreOnglets(
        onglets: _onglets,
        actif: selectedIndex,
        choisir: _choisir,
      ),
    ),
  );
}

/// Les destinations principales et leur état sélectionné.
class BarreOnglets extends StatelessWidget {
  final List<(IconData, IconData, String)> onglets;
  final int actif;
  final ValueChanged<int> choisir;
  const BarreOnglets({
    super.key,
    required this.onglets,
    required this.actif,
    required this.choisir,
  });

  @override
  Widget build(BuildContext context) {
    final palette = Theme.of(context).colorScheme;
    return Padding(
      padding: const EdgeInsets.fromLTRB(
        AppSpace.s,
        AppSpace.xs,
        AppSpace.s,
        0,
      ),
      child: Material(
        color: palette.surface,
        clipBehavior: Clip.antiAlias,
        shape: RoundedRectangleBorder(
          borderRadius: const BorderRadius.vertical(top: Radius.circular(24)),
          side: BorderSide(color: palette.outlineVariant),
        ),
        child: NavigationBar(
          selectedIndex: actif,
          onDestinationSelected: choisir,
          indicatorShape: RoundedRectangleBorder(
            borderRadius: BorderRadius.circular(12),
          ),
          labelBehavior: NavigationDestinationLabelBehavior.alwaysShow,
          destinations: [
            for (final (icone, selectionnee, libelle) in onglets)
              NavigationDestination(
                icon: Icon(icone),
                selectedIcon: Icon(selectionnee),
                label: libelle,
              ),
          ],
        ),
      ),
    );
  }
}
