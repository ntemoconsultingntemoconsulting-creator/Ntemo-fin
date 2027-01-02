import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import '../core/app_icones.dart';
import '../core/app_theme.dart';
import '../core/widgets/hors_ligne_widgets.dart';
import 'actions_rapides.dart';
import 'menu_client.dart';
import '../core/widgets/mouvement.dart';
import '../core/preferences_app.dart';
import '../screens/home/home_screen.dart';
import '../screens/vaults/vaults_screen.dart';
import '../screens/tontines/tontine_screen.dart';
import '../screens/collectes/collectes_screen.dart';
import '../screens/profil/profil_screen.dart';

/// Les onglets du client : Accueil (argent du quotidien), Coffres, Tontines et Collectes dans la
/// barre du bas, avec le bouton « + » des actions rapides au centre ; le Profil (identité,
/// historique, sécurité, textes, déconnexion) s'ouvre par l'avatar et par le menu.
class MainNavigation extends StatefulWidget {
  const MainNavigation({super.key});
  @override
  State<MainNavigation> createState() => _MainNavigationState();
}

class _MainNavigationState extends State<MainNavigation> with SingleTickerProviderStateMixin {
  int selectedIndex = 0;
  final _scaffold = GlobalKey<ScaffoldState>();
  // Un onglet n'est construit qu'à sa première visite (pas d'appel au serveur pour un onglet jamais ouvert).
  final _visites = <int>{0};
  bool _actionsOuvertes = false;

  /// Changement d'onglet : le nouvel onglet apparaît en fondu en glissant légèrement.
  late final _entree = AnimationController(vsync: this, duration: Mouvement.moyen, value: 1);
  late final _fondu = CurvedAnimation(parent: _entree, curve: Mouvement.pose);

  late final pages = [
    HomeScreen(
      ouvrirProfil: () => _choisir(4),
      ouvrirMenu: () => _scaffold.currentState?.openEndDrawer(),
    ),
    VaultsScreen(retour: () => _choisir(0)),
    TontineScreen(retour: () => _choisir(0)),
    CollectesScreen(retour: () => _choisir(0)),
    ProfilScreen(retour: () => _choisir(0)),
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

  void _choisir(int index) {
    if (index == selectedIndex) return;
    setState(() {
      selectedIndex = index;
      _visites.add(index);
    });
    if (Mouvement.reduit(context)) return;
    _entree.forward(from: 0);
  }

  Future<void> _actions() async {
    setState(() => _actionsOuvertes = true);
    await ouvrirActionsRapides(context);
    if (mounted) setState(() => _actionsOuvertes = false);
  }

  void _ouvrirDepuisMenu(Widget page) {
    final navigateur = Navigator.of(context);
    _scaffold.currentState?.closeEndDrawer();
    navigateur.push(MaterialPageRoute(builder: (_) => page));
  }

  @override
  void dispose() {
    _entree.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) => AnnotatedRegion(
    value: Theme.of(context).brightness == Brightness.dark
        ? SystemUiOverlayStyle.light
        : SystemUiOverlayStyle.dark,
    child: PopScope(
      // Retour depuis un autre onglet que l'accueil : on revient à l'accueil plutôt que de quitter
      // l'application.
      canPop: selectedIndex == 0,
      onPopInvokedWithResult: (fait, _) {
        if (!fait) _choisir(0);
      },
      child: Scaffold(
        key: _scaffold,
        // Le menu s'ouvre à droite, du côté de son bouton dans l'en-tête de l'accueil.
        endDrawer: MenuClient(
          onglets: _onglets,
          ongletActif: selectedIndex,
          fermer: () => _scaffold.currentState?.closeEndDrawer(),
          choisirOnglet: (index) {
            _scaffold.currentState?.closeEndDrawer();
            _choisir(index);
          },
          ouvrir: _ouvrirDepuisMenu,
        ),
        body: SafeArea(
          child: Column(children: [
            // Sans réseau : données de la dernière connexion, consultation seulement.
            const BandeauHorsLigne(),
            Expanded(child: FadeTransition(
            opacity: _fondu,
            child: SlideTransition(
              position: Tween(begin: const Offset(0, .025), end: Offset.zero).animate(_fondu),
              child: IndexedStack(
                index: selectedIndex,
                children: [
                  for (final (i, p) in pages.indexed)
                    _visites.contains(i) ? p : const SizedBox.shrink(),
                ],
              ),
            ),
          )),
          ]),
        ),
        bottomNavigationBar: BarreOnglets(
          onglets: _onglets.take(4).toList(),
          actif: selectedIndex,
          choisir: _choisir,
          onPlus: _actions,
          plusOuvert: _actionsOuvertes,
        ),
      ),
    ),
  );
}

/// Barre du bas : deux onglets, le bouton « + » au centre, deux onglets. L'onglet actif a son
/// icône pleine, une pastille bleu clair qui glisse sous l'icône et son libellé en gras.
class BarreOnglets extends StatelessWidget {
  final List<(IconData, IconData, String)> onglets;
  final int actif;
  final ValueChanged<int> choisir;
  final VoidCallback? onPlus;
  final bool plusOuvert;
  const BarreOnglets({
    super.key,
    required this.onglets,
    required this.actif,
    required this.choisir,
    this.onPlus,
    this.plusOuvert = false,
  });

  @override
  Widget build(BuildContext context) {
    final palette = Theme.of(context).colorScheme;
    final moitie = (onglets.length / 2).ceil();
    Widget onglet(int i) => Expanded(
          child: _Onglet(
            icone: onglets[i].$1,
            iconeActive: onglets[i].$2,
            libelle: onglets[i].$3,
            actif: i == actif,
            onTap: () => choisir(i),
          ),
        );
    return SafeArea(
      top: false,
      child: SizedBox(
        height: 84,
        child: Stack(
          clipBehavior: Clip.none,
          alignment: Alignment.bottomCenter,
          children: [
            Container(
              height: 70,
              margin: const EdgeInsets.fromLTRB(AppSpace.m, 0, AppSpace.m, AppSpace.s),
              decoration: BoxDecoration(
                color: palette.surface,
                borderRadius: BorderRadius.circular(26),
                boxShadow: AppOmbres.flottante,
                border: Theme.of(context).brightness == Brightness.dark ? Border.all(color: palette.outlineVariant) : null,
              ),
              child: Row(children: [
                for (var i = 0; i < moitie; i++) onglet(i),
                if (onPlus != null) const SizedBox(width: 76),
                for (var i = moitie; i < onglets.length; i++) onglet(i),
              ]),
            ),
            if (onPlus != null)
              Positioned(
                top: 0,
                child: _BoutonPlus(ouvert: plusOuvert, onTap: onPlus!),
              ),
          ],
        ),
      ),
    );
  }
}

class _Onglet extends StatelessWidget {
  final IconData icone;
  final IconData iconeActive;
  final String libelle;
  final bool actif;
  final VoidCallback onTap;
  const _Onglet({required this.icone, required this.iconeActive, required this.libelle, required this.actif, required this.onTap});

  @override
  Widget build(BuildContext context) {
    final palette = Theme.of(context).colorScheme;
    final couleur = actif ? palette.primary : palette.onSurfaceVariant;
    return Semantics(
      button: true,
      selected: actif,
      label: libelle,
      excludeSemantics: true,
      onTap: onTap,
      child: InkResponse(
        onTap: onTap,
        radius: 36,
        child: Column(
          mainAxisAlignment: MainAxisAlignment.center,
          children: [
            AnimatedContainer(
              duration: Mouvement.moyen,
              curve: Mouvement.pose,
              width: actif ? 48 : 32,
              height: 30,
              decoration: BoxDecoration(
                color: actif ? palette.primaryContainer : Colors.transparent,
                borderRadius: BorderRadius.circular(15),
              ),
              child: AnimatedScale(
                scale: actif ? 1.08 : 1,
                duration: Mouvement.moyen,
                curve: Curves.easeOutBack,
                child: Icon(actif ? iconeActive : icone, size: 22, color: couleur),
              ),
            ),
            const SizedBox(height: 3),
            AnimatedDefaultTextStyle(
              duration: Mouvement.court,
              style: TextStyle(fontFamily: AppTheme.police, fontSize: 11.5, fontWeight: actif ? FontWeight.w800 : FontWeight.w500, color: couleur),
              child: Text(libelle, maxLines: 1, overflow: TextOverflow.fade, softWrap: false),
            ),
          ],
        ),
      ),
    );
  }
}

/// Bouton rond central : ouvre les actions rapides ; le « + » pivote en croix pendant qu'elles sont ouvertes.
class _BoutonPlus extends StatelessWidget {
  final bool ouvert;
  final VoidCallback onTap;
  const _BoutonPlus({required this.ouvert, required this.onTap});

  @override
  Widget build(BuildContext context) => Semantics(
        button: true,
        label: context.tr('Actions rapides', 'Quick actions'),
        excludeSemantics: true,
        onTap: onTap,
        child: Pression(
          onTap: onTap,
          child: Material(
            shape: const CircleBorder(),
            clipBehavior: Clip.antiAlias,
            elevation: 0,
            color: Colors.transparent,
            child: Ink(
              width: 62,
              height: 62,
              decoration: BoxDecoration(
                shape: BoxShape.circle,
                gradient: const LinearGradient(begin: Alignment.topLeft, end: Alignment.bottomRight, colors: [AppColors.blue, AppColors.navy]),
                border: Border.all(color: Theme.of(context).colorScheme.surface, width: 4),
                boxShadow: AppOmbres.flottante,
              ),
              child: InkWell(
                customBorder: const CircleBorder(),
                onTap: onTap,
                child: AnimatedRotation(
                  turns: ouvert ? .125 : 0,
                  duration: Mouvement.moyen,
                  curve: Mouvement.pose,
                  child: const Icon(AppIcones.ajouter, color: Colors.white, size: 28),
                ),
              ),
            ),
          ),
        ),
      );
}
