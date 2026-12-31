import 'package:flutter/material.dart';

import '../../core/widgets/marque.dart';
import '../../core/app_theme.dart';
import '../../core/preferences_app.dart';
import '../profil/preferences_screen.dart';
import 'connexion_screen.dart';
import 'inscription_screen.dart';
import 'mot_de_passe_oublie_screen.dart';
import '../../core/app_icones.dart';

/// Ce que voit un visiteur non connecté : la présentation, puis la création du compte, la
/// connexion ou le mot de passe oublié.
class AccueilVisiteur extends StatefulWidget {
  const AccueilVisiteur({super.key});
  @override
  State<AccueilVisiteur> createState() => _AccueilVisiteurState();
}

class _AccueilVisiteurState extends State<AccueilVisiteur> {
  var _vue = _Vue.presentation;

  void _aller(_Vue v) => setState(() => _vue = v);

  @override
  Widget build(BuildContext context) {
    if (_vue == _Vue.presentation) {
      return PresentationScreen(onCommencer: () => _aller(_Vue.inscription));
    }
    if (_vue == _Vue.inscription) {
      return InscriptionScreen(
        onRetour: () => _aller(_Vue.presentation),
        onConnexion: () => _aller(_Vue.connexion),
      );
    }
    final retour = _vue == _Vue.motDePasseOublie
        ? _Vue.connexion
        : _Vue.presentation;
    // Le bouton retour d'Android revient en arrière au lieu de fermer l'application.
    return PopScope(
      canPop: false,
      onPopInvokedWithResult: (aFerme, _) {
        if (!aFerme) _aller(retour);
      },
      child: switch (_vue) {
        _Vue.motDePasseOublie => MotDePasseOublieScreen(
          onRetour: () => _aller(_Vue.connexion),
        ),
        _ => ConnexionScreen(
          onRetour: () => _aller(_Vue.presentation),
          onCreerCompte: () => _aller(_Vue.inscription),
          onMotDePasseOublie: () => _aller(_Vue.motDePasseOublie),
        ),
      },
    );
  }
}

enum _Vue { presentation, inscription, connexion, motDePasseOublie }

/// Les trois pages d'accueil (maquettes du 09/12/2026) : épargne, groupes, opérations.
/// Elles défilent seules, en boucle ; le visiteur peut aussi les faire glisser. Un seul bouton,
/// « Commencer », fixe en bas, ouvre l’inscription.
class PresentationScreen extends StatefulWidget {
  final VoidCallback onCommencer;
  const PresentationScreen({super.key, required this.onCommencer});
  @override
  State<PresentationScreen> createState() => _PresentationScreenState();
}

class _PresentationScreenState extends State<PresentationScreen>
    with SingleTickerProviderStateMixin {
  static const _nombre = 3;

  /// Durée d'affichage de chaque page.
  static const _affichage = Duration(milliseconds: 4500);

  /// Départ au milieu d'une très longue liste : on peut glisser dans les deux sens, sans fin.
  static const _depart = _nombre * 1000;

  final _pages = PageController(initialPage: _depart);
  late final _minuteur = AnimationController(vsync: this, duration: _affichage)
    ..addStatusListener((etat) {
      if (etat == AnimationStatus.completed && mounted) {
        _pages.nextPage(
          duration: const Duration(milliseconds: 650),
          curve: Curves.easeInOutCubic,
        );
      }
    });
  var _index = _depart;
  var _defilementAuto = true;

  int get _page => _index % _nombre;

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    // Avec un lecteur d'écran, les pages ne défilent pas seules : le visiteur garde la main.
    _defilementAuto = !MediaQuery.of(context).accessibleNavigation;
    if (_defilementAuto && !_minuteur.isAnimating) _minuteur.forward(from: 0);
  }

  @override
  void dispose() {
    _minuteur.dispose();
    _pages.dispose();
    super.dispose();
  }

  void _surPage(int i) {
    setState(() => _index = i);
    if (_defilementAuto) _minuteur.forward(from: 0);
  }

  /// Le défilement automatique s'arrête pendant que le doigt fait glisser les pages.
  bool _surDefilement(ScrollNotification n) {
    if (n is ScrollStartNotification && n.dragDetails != null) _minuteur.stop();
    if (n is ScrollEndNotification && _defilementAuto && !_minuteur.isAnimating) {
      _minuteur.forward();
    }
    return false;
  }

  List<({String titre, String motCle, String texte, String photo})> _contenus(BuildContext context) => [
    (
      titre: context.tr('Épargnez selon vos ', 'Save toward your '),
      motCle: context.tr('objectifs', 'goals'),
      texte:
          context.tr('Créez vos coffres d’épargne, suivez votre progression et alimentez-les à votre rythme.', 'Create savings vaults, track your progress and contribute at your own pace.'),
      photo: 'epargne',
    ),
    (
      titre: context.tr('Tontines et collectes en toute ', 'Tontines and fundraisers with '),
      motCle: context.tr('transparence', 'transparency'),
      texte:
          context.tr('Créez ou rejoignez des groupes et suivez les contributions de chacun.', 'Create or join groups and track contributions.'),
      photo: 'groupes',
    ),
    (
      titre: context.tr('Dépôts et retraits ', 'Secure deposits '),
      motCle: context.tr('sécurisés', 'and withdrawals'),
      texte:
          context.tr('Par MTN Mobile Money ou Airtel Money. Votre argent est détenu par un établissement de microfinance agréé, et chaque opération est protégée par votre code PIN.', 'Use MTN Mobile Money or Airtel Money. Funds are held by a licensed microfinance institution and your PIN protects every transaction.'),
      photo: 'operations',
    ),
  ];

  @override
  Widget build(BuildContext context) => Scaffold(
    backgroundColor: Theme.of(context).colorScheme.surface,
    body: Stack(
      children: [
        SafeArea(
          child: LayoutBuilder(
            builder: (context, cadre) {
              final compact = cadre.maxHeight < 660;
              return Column(
                children: [
                  // Pas de logo ici : il vient d'être montré par l'écran de lancement.
                  if (PreferencesPortee.maybeOf(context) != null)
                    Padding(
                      padding: const EdgeInsetsDirectional.only(end: AppSpace.l),
                      child: Align(
                        alignment: AlignmentDirectional.centerEnd,
                        child: IconButton(
                          tooltip: context.tr('Préférences', 'Preferences'),
                          icon: const Icon(Icons.tune_rounded),
                          onPressed: () => Navigator.of(context).push(
                            MaterialPageRoute(builder: (_) => const PreferencesScreen()),
                          ),
                        ),
                      ),
                    ),
                  Expanded(
                    child: NotificationListener<ScrollNotification>(
                      onNotification: _surDefilement,
                      child: PageView.builder(
                        controller: _pages,
                        onPageChanged: _surPage,
                        itemBuilder: (context, i) {
                          final c = _contenus(context)[i % _nombre];
                          final actif = i == _index;
                          return _Page(
                            titre: c.titre,
                            motCle: c.motCle,
                            texte: c.texte,
                            compact: compact,
                            actif: actif,
                            illustration: _Illustration(
                              photo: c.photo,
                              icone: switch (i % _nombre) {
                                0 => AppIcones.coffre,
                                1 => AppIcones.tontine,
                                _ => AppIcones.portefeuille,
                              },
                            ),
                          );
                        },
                      ),
                    ),
                  ),
                  SizedBox(height: compact ? 8 : 14),
                  _Points(
                    page: _page,
                    nombre: _nombre,
                    minuteur: _minuteur,
                    auto: _defilementAuto,
                  ),
                  Padding(
                    padding: EdgeInsets.fromLTRB(
                      24,
                      compact ? 14 : 22,
                      24,
                      compact ? 14 : 26,
                    ),
                    child: _BoutonFleche(
                      context.tr('Commencer', 'Get started'),
                      onPressed: widget.onCommencer,
                    ),
                  ),
                ],
              );
            },
          ),
        ),
      ],
    ),
  );
}

/// Fait apparaître [child] (fondu et glissement) quand sa page devient visible ; [retard] étage
/// les éléments les uns après les autres.
class _Apparition extends StatelessWidget {
  final bool actif;
  final int retard;
  final Widget child;
  const _Apparition({
    required this.actif,
    required this.child,
    this.retard = 0,
  });

  @override
  Widget build(BuildContext context) {
    final duree = Duration(milliseconds: 420 + retard);
    final courbe = Interval(
      retard / (420 + retard),
      1,
      curve: Curves.easeOutCubic,
    );
    return AnimatedSlide(
      offset: actif ? Offset.zero : const Offset(0, 0.25),
      duration: duree,
      curve: courbe,
      child: AnimatedOpacity(
        opacity: actif ? 1 : 0,
        duration: duree,
        curve: courbe,
        child: child,
      ),
    );
  }
}

class _Page extends StatelessWidget {
  final String titre;
  final String motCle;
  final String texte;
  final bool compact;
  final bool actif;
  final Widget illustration;
  const _Page({
    required this.titre,
    required this.motCle,
    required this.texte,
    required this.compact,
    required this.actif,
    required this.illustration,
  });

  @override
  Widget build(BuildContext context) => Padding(
    padding: const EdgeInsets.symmetric(horizontal: 24),
    // L'illustration et le texte forment un bloc centré : pas de grand vide entre les deux.
    child: Column(
      mainAxisAlignment: MainAxisAlignment.center,
      children: [
        SizedBox(height: compact ? 8 : 16),
        // L'illustration prend au plus la place qui reste ; elle se réduit sur un petit écran.
        Flexible(child: FittedBox(child: illustration)),
        SizedBox(height: compact ? 10 : 18),
        _Apparition(
          actif: actif,
          retard: 150,
          child: Text.rich(
            TextSpan(
              children: [
                TextSpan(text: titre),
                TextSpan(
                  text: motCle,
                  style: TextStyle(color: Theme.of(context).colorScheme.secondary),
                ),
              ],
            ),
            textAlign: TextAlign.center,
            style: TextStyle(
              fontSize: compact ? 22 : 27,
              fontWeight: FontWeight.w800,
              color: Theme.of(context).colorScheme.onSurface,
              height: 1.15,
              letterSpacing: -0.3,
            ),
          ),
        ),
        SizedBox(height: compact ? 6 : 10),
        _Apparition(
          actif: actif,
          retard: 280,
          child: Text(
            texte,
            textAlign: TextAlign.center,
            style: TextStyle(
              fontSize: compact ? 14 : 15.5,
              color: Theme.of(context).colorScheme.onSurfaceVariant,
              height: 1.4,
            ),
          ),
        ),
      ],
    ),
  );
}

/// Les points de pagination ; celui de la page affichée se remplit jusqu'au passage à la suivante.
class _Points extends StatelessWidget {
  final int page;
  final int nombre;
  final AnimationController minuteur;
  final bool auto;
  const _Points({
    required this.page,
    required this.nombre,
    required this.minuteur,
    required this.auto,
  });
  @override
  Widget build(BuildContext context) => Semantics(
    label: context.tr('Page ${page + 1} sur $nombre', 'Page ${page + 1} of $nombre'),
    child: ExcludeSemantics(
      child: Row(
        mainAxisAlignment: MainAxisAlignment.center,
        children: [
          for (var i = 0; i < nombre; i++)
            AnimatedContainer(
              duration: const Duration(milliseconds: 300),
              curve: Curves.easeOutCubic,
              margin: const EdgeInsets.symmetric(horizontal: 4),
              width: i == page ? 34 : 9,
              height: 9,
              clipBehavior: Clip.antiAlias,
              decoration: BoxDecoration(
                color: i == page
                    ? Marque.bleu.withValues(alpha: 0.2)
                    : const Color(0xFFD9DEE8),
                borderRadius: BorderRadius.circular(5),
              ),
              child: i == page
                  ? AnimatedBuilder(
                      animation: minuteur,
                      builder: (_, _) => FractionallySizedBox(
                        alignment: Alignment.centerLeft,
                        widthFactor: auto ? minuteur.value : 1,
                        child: const ColoredBox(color: Marque.bleu),
                      ),
                    )
                  : null,
            ),
        ],
      ),
    ),
  );
}

class _BoutonFleche extends StatelessWidget {
  final String libelle;
  final VoidCallback onPressed;
  const _BoutonFleche(this.libelle, {required this.onPressed});
  @override
  Widget build(BuildContext context) => SizedBox(
    width: double.infinity,
    height: 56,
    child: FilledButton(
      onPressed: onPressed,
      style: FilledButton.styleFrom(
        backgroundColor: Marque.bleu,
        foregroundColor: Colors.white,
        shape: RoundedRectangleBorder(
          borderRadius: BorderRadius.circular(AppSpace.l),
        ),
      ),
      child: Stack(
        alignment: Alignment.center,
        children: [
          Text(
            libelle,
            style: const TextStyle(fontSize: 18, fontWeight: FontWeight.w700),
          ),
          const Align(
            alignment: Alignment.centerRight,
            child: Icon(AppIcones.continuer, size: 26),
          ),
        ],
      ),
    ),
  );
}

class _Illustration extends StatelessWidget {
  final String photo;
  final IconData icone;
  const _Illustration({required this.photo, required this.icone});

  @override
  Widget build(BuildContext context) => ExcludeSemantics(
    child: SizedBox(
      width: 360,
      height: 330,
      child: ClipRRect(
        borderRadius: BorderRadius.circular(28),
        child: Stack(
          fit: StackFit.expand,
          children: [
            Image.asset(
              'assets/marque/photo_$photo.webp',
              fit: BoxFit.cover,
              alignment: Alignment.topCenter,
            ),
            Positioned(
              right: 18,
              bottom: 18,
              child: DecoratedBox(
                decoration: BoxDecoration(
                  color: AppColors.navy,
                  borderRadius: BorderRadius.circular(AppSpace.l),
                ),
                child: Padding(
                  padding: const EdgeInsets.all(AppSpace.l),
                  child: Icon(icone, color: Colors.white, size: 32),
                ),
              ),
            ),
          ],
        ),
      ),
    ),
  );
}
