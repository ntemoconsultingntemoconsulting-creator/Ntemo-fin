import 'package:flutter/material.dart';
import '../core/app_icones.dart';
import '../core/app_theme.dart';
import '../core/widgets/mouvement.dart';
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

  static const _onglets = [
    (AppIcones.accueil, AppIcones.accueilPlein, 'Accueil'),
    (AppIcones.coffre, AppIcones.coffrePlein, 'Coffres'),
    (AppIcones.tontine, AppIcones.tontinePlein, 'Tontines'),
    (AppIcones.collecte, AppIcones.collectePlein, 'Collectes'),
    (AppIcones.profil, AppIcones.profilPlein, 'Profil'),
  ];

  @override
  Widget build(BuildContext context) => Scaffold(
    body: SafeArea(
      child: IndexedStack(
        index: selectedIndex,
        children: [for (final (i, p) in pages.indexed) _visites.contains(i) ? p : const SizedBox.shrink()],
      ),
    ),
    bottomNavigationBar: BarreOnglets(
      onglets: _onglets,
      actif: selectedIndex,
      choisir: (value) => setState(() {
        selectedIndex = value;
        _visites.add(value);
      }),
    ),
  );
}

/// Barre de navigation flottante : une carte blanche arrondie, détachée des bords. L'onglet actif
/// a un fond bleu clair, une icône pleine et un libellé bleu ; le changement est animé.
class BarreOnglets extends StatelessWidget {
  final List<(IconData, IconData, String)> onglets;
  final int actif;
  final ValueChanged<int> choisir;
  const BarreOnglets({super.key, required this.onglets, required this.actif, required this.choisir});

  @override
  Widget build(BuildContext context) => SafeArea(
    top: false,
    minimum: const EdgeInsets.only(bottom: 12),
    child: Padding(
      padding: const EdgeInsets.fromLTRB(14, 4, 14, 0),
      child: DecoratedBox(
        decoration: BoxDecoration(color: Colors.white, borderRadius: BorderRadius.circular(26), boxShadow: AppOmbres.flottante),
        child: Padding(
          padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 8),
          child: Row(
            children: [
              for (final (i, (icone, iconePleine, libelle)) in onglets.indexed)
                Expanded(
                  child: _Onglet(icone: icone, iconePleine: iconePleine, libelle: libelle, actif: i == actif, toucher: () => choisir(i)),
                ),
            ],
          ),
        ),
      ),
    ),
  );
}

class _Onglet extends StatelessWidget {
  final IconData icone;
  final IconData iconePleine;
  final String libelle;
  final bool actif;
  final VoidCallback toucher;
  const _Onglet({required this.icone, required this.iconePleine, required this.libelle, required this.actif, required this.toucher});

  @override
  Widget build(BuildContext context) {
    final duree = Mouvement.reduit(context) ? Duration.zero : Mouvement.court;
    final couleur = actif ? AppColors.blue : AppColors.muted;
    return Semantics(
      button: true,
      selected: actif,
      label: libelle,
      excludeSemantics: true,
      // L'action doit être portée ici : les enfants (et leur InkWell) sont exclus de l'accessibilité.
      onTap: toucher,
      child: Pression(
        onTap: toucher,
        child: InkWell(
          onTap: toucher,
          borderRadius: BorderRadius.circular(18),
          child: AnimatedContainer(
            duration: duree,
            curve: Mouvement.pose,
            margin: const EdgeInsets.symmetric(horizontal: 2),
            padding: const EdgeInsets.symmetric(vertical: 7),
            decoration: BoxDecoration(color: actif ? AppColors.bleuClair : Colors.transparent, borderRadius: BorderRadius.circular(18)),
            child: Column(
              mainAxisSize: MainAxisSize.min,
              children: [
                AnimatedSwitcher(
                  duration: duree,
                  transitionBuilder: (enfant, anim) => ScaleTransition(scale: Tween(begin: .8, end: 1.0).animate(anim), child: enfant),
                  child: Icon(actif ? iconePleine : icone, key: ValueKey(actif), size: 24, color: couleur),
                ),
                const SizedBox(height: 3),
                Text(
                  libelle,
                  maxLines: 1,
                  overflow: TextOverflow.fade,
                  softWrap: false,
                  style: TextStyle(fontSize: 11, fontWeight: actif ? FontWeight.w700 : FontWeight.w500, color: couleur),
                ),
              ],
            ),
          ),
        ),
      ),
    );
  }
}
