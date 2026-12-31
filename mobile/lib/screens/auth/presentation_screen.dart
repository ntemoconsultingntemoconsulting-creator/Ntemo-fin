import 'package:flutter/material.dart';

import '../../core/widgets/marque.dart';
import '../../core/app_theme.dart';
import '../../core/preferences_app.dart';
import '../profil/preferences_screen.dart';
import 'connexion_screen.dart';
import 'inscription_screen.dart';
import 'mot_de_passe_oublie_screen.dart';
import '../../core/app_icones.dart';
import '../../core/widgets/illustrations.dart';
import '../../core/widgets/mouvement.dart';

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

/// Les trois pages d'accueil : épargne, groupes, opérations. Le visiteur les fait défiler (glisser
/// ou flèche ronde) ; « Passer » et, sur la dernière page, « Commencer » ouvrent l'inscription.
class PresentationScreen extends StatefulWidget {
  final VoidCallback onCommencer;
  const PresentationScreen({super.key, required this.onCommencer});
  @override
  State<PresentationScreen> createState() => _PresentationScreenState();
}

class _PresentationScreenState extends State<PresentationScreen> {
  static const _nombre = 3;
  final _pages = PageController();
  var _page = 0;

  @override
  void dispose() {
    _pages.dispose();
    super.dispose();
  }

  void _suivante() => _pages.nextPage(duration: const Duration(milliseconds: 520), curve: Curves.easeInOutCubic);

  List<({String titre, String motCle, String texte, SujetIllustration sujet})> _contenus(BuildContext context) => [
    (
      titre: context.tr('Épargnez selon vos ', 'Save toward your '),
      motCle: context.tr('objectifs', 'goals'),
      texte:
          context.tr('Créez vos coffres d’épargne, suivez votre progression et alimentez-les à votre rythme.', 'Create savings vaults, track your progress and contribute at your own pace.'),
      sujet: SujetIllustration.epargne,
    ),
    (
      titre: context.tr('Tontines et collectes en toute ', 'Tontines and fundraisers with '),
      motCle: context.tr('transparence', 'transparency'),
      texte:
          context.tr('Créez ou rejoignez des groupes et suivez les contributions de chacun.', 'Create or join groups and track contributions.'),
      sujet: SujetIllustration.groupes,
    ),
    (
      titre: context.tr('Dépôts et retraits ', 'Secure deposits '),
      motCle: context.tr('sécurisés', 'and withdrawals'),
      texte:
          context.tr('Par MTN Mobile Money ou Airtel Money. Votre argent est détenu par un établissement de microfinance agréé, et chaque opération est protégée par votre code PIN.', 'Use MTN Mobile Money or Airtel Money. Funds are held by a licensed microfinance institution and your PIN protects every transaction.'),
      sujet: SujetIllustration.operations,
    ),
  ];

  @override
  Widget build(BuildContext context) {
    final palette = Theme.of(context).colorScheme;
    final derniere = _page == _nombre - 1;
    return Scaffold(
      backgroundColor: palette.surface,
      body: SafeArea(
        child: LayoutBuilder(
          builder: (context, cadre) {
            final compact = cadre.maxHeight < 660;
            final contenus = _contenus(context);
            return Column(
              children: [
                // Pas de logo ici : il vient d'être montré par l'écran de lancement.
                SizedBox(
                  height: 48,
                  child: PreferencesPortee.maybeOf(context) == null
                      ? null
                      : Align(
                          alignment: AlignmentDirectional.centerEnd,
                          child: Padding(
                            padding: const EdgeInsetsDirectional.only(end: AppSpace.s),
                            child: IconButton(
                              tooltip: context.tr('Préférences', 'Preferences'),
                              icon: const Icon(Icons.tune_rounded),
                              onPressed: () => Navigator.of(context).push(MaterialPageRoute(builder: (_) => const PreferencesScreen())),
                            ),
                          ),
                        ),
                ),
                Expanded(
                  child: PageView.builder(
                    controller: _pages,
                    itemCount: _nombre,
                    onPageChanged: (i) => setState(() => _page = i),
                    itemBuilder: (context, i) {
                      final c = contenus[i];
                      return _Page(
                        titre: c.titre,
                        motCle: c.motCle,
                        texte: c.texte,
                        compact: compact,
                        actif: i == _page,
                        illustration: IllustrationAccueil(sujet: c.sujet),
                      );
                    },
                  ),
                ),
                Padding(
                  padding: EdgeInsets.fromLTRB(AppSpace.xl, compact ? 8 : 16, AppSpace.xl, compact ? 16 : 28),
                  child: SizedBox(
                    height: 58,
                    child: AnimatedSwitcher(
                      duration: Mouvement.moyen,
                      switchInCurve: Mouvement.pose,
                      transitionBuilder: (enfant, animation) => FadeTransition(
                        opacity: animation,
                        child: ScaleTransition(scale: Tween(begin: .96, end: 1.0).animate(animation), child: enfant),
                      ),
                      child: derniere
                          ? _BoutonFleche(context.tr('Commencer', 'Get started'), key: const ValueKey('commencer'), onPressed: widget.onCommencer)
                          : Row(
                              key: const ValueKey('suite'),
                              children: [
                                TextButton(
                                  onPressed: widget.onCommencer,
                                  style: TextButton.styleFrom(foregroundColor: palette.onSurfaceVariant),
                                  child: Text(context.tr('Passer', 'Skip'), style: const TextStyle(fontSize: 15, fontWeight: FontWeight.w600)),
                                ),
                                Expanded(child: _Points(page: _page, nombre: _nombre)),
                                _FlecheRonde(onPressed: _suivante),
                              ],
                            ),
                    ),
                  ),
                ),
              ],
            );
          },
        ),
      ),
    );
  }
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
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        SizedBox(height: compact ? 8 : 16),
        // L'illustration prend au plus la place qui reste ; elle se réduit sur un petit écran.
        Flexible(child: _Apparition(actif: actif, child: FittedBox(child: illustration))),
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
            style: TextStyle(
              fontSize: compact ? 24 : 30,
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

/// Points de pagination : celui de la page affichée s'allonge.
class _Points extends StatelessWidget {
  final int page;
  final int nombre;
  const _Points({required this.page, required this.nombre});
  @override
  Widget build(BuildContext context) => Semantics(
    label: context.tr('Page ${page + 1} sur $nombre', 'Page ${page + 1} of $nombre'),
    child: ExcludeSemantics(
      child: Row(
        mainAxisAlignment: MainAxisAlignment.center,
        children: [
          for (var i = 0; i < nombre; i++)
            AnimatedContainer(
              duration: const Duration(milliseconds: 350),
              curve: Mouvement.pose,
              margin: const EdgeInsets.symmetric(horizontal: 3),
              width: i == page ? 26 : 8,
              height: 8,
              decoration: BoxDecoration(
                color: i == page ? Marque.bleu : const Color(0xFFD5DEEC),
                borderRadius: BorderRadius.circular(4),
              ),
            ),
        ],
      ),
    ),
  );
}

/// Bouton rond « page suivante », en dégradé bleu.
class _FlecheRonde extends StatelessWidget {
  final VoidCallback onPressed;
  const _FlecheRonde({required this.onPressed});
  @override
  Widget build(BuildContext context) => Semantics(
    button: true,
    label: context.tr('Page suivante', 'Next page'),
    excludeSemantics: true,
    onTap: onPressed,
    child: Pression(
      onTap: onPressed,
      child: Material(
        color: Colors.transparent,
        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(20)),
        clipBehavior: Clip.antiAlias,
        child: Ink(
          width: 58,
          height: 58,
          decoration: BoxDecoration(
            borderRadius: BorderRadius.circular(20),
            gradient: const LinearGradient(begin: Alignment.topLeft, end: Alignment.bottomRight, colors: [Color(0xFF4F86F7), Marque.bleu]),
            boxShadow: AppOmbres.flottante,
          ),
          child: InkWell(onTap: onPressed, child: const Icon(AppIcones.continuer, color: Colors.white, size: 24)),
        ),
      ),
    ),
  );
}

class _BoutonFleche extends StatelessWidget {
  final String libelle;
  final VoidCallback onPressed;
  const _BoutonFleche(this.libelle, {super.key, required this.onPressed});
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
          borderRadius: BorderRadius.circular(20),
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
