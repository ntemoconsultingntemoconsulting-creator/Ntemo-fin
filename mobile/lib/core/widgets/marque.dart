import 'package:flutter/material.dart';

import '../app_theme.dart';

/// Identité visuelle des écrans d'accueil (maquettes du 09/12/2026) : bleu et vert du logo.
class Marque {
  static const bleu = AppColors.blue;
  static const bleuTitre = AppColors.navy;
  static const vert = Color(0xFF2BB30B);

  /// Vert assez foncé pour un mot en couleur dans un titre (contraste suffisant sur blanc).
  static const vertTexte = AppColors.green;
  static const texte = AppColors.muted;
  static const fond = Colors.white;
  static const slogan = 'Épargne, tontines et collectes';
}

/// Le logo (portefeuille). Image décorative : le nom est toujours écrit à côté.
class LogoMarque extends StatelessWidget {
  final double hauteur;
  const LogoMarque({super.key, this.hauteur = 80});
  @override
  Widget build(BuildContext context) => ExcludeSemantics(
    child: Image.asset('assets/marque/logo.png', height: hauteur, width: hauteur * 518 / 459, filterQuality: FilterQuality.medium),
  );
}

/// Logo, nom de l'application et slogan.
class EnTeteMarque extends StatelessWidget {
  final double hauteurLogo;
  final double tailleNom;
  const EnTeteMarque({super.key, this.hauteurLogo = 80, this.tailleNom = 30});
  @override
  Widget build(BuildContext context) => Column(
    mainAxisSize: MainAxisSize.min,
    children: [
      LogoMarque(hauteur: hauteurLogo),
      SizedBox(height: hauteurLogo * 0.08),
      Text.rich(
        TextSpan(
          style: TextStyle(fontSize: tailleNom, fontWeight: FontWeight.w800, height: 1.1, letterSpacing: -0.5),
          children: [
            TextSpan(
              text: 'NTÊMO ',
              style: TextStyle(color: Theme.of(context).colorScheme.primary),
            ),
            const TextSpan(
              text: 'Fin',
              style: TextStyle(color: Marque.vert),
            ),
          ],
        ),
      ),
      const SizedBox(height: 2),
      Text(
        Marque.slogan,
        style: TextStyle(fontSize: tailleNom * 0.42, color: Theme.of(context).colorScheme.onSurfaceVariant),
      ),
    ],
  );
}

/// Courbes bleu et vert dans les coins (en haut à gauche, en bas à droite), à placer sous le contenu.
class CourbesMarque extends StatelessWidget {
  /// Sans les courbes du bas (écrans de formulaire, où elles passeraient sous les champs).
  final bool basDroite;
  const CourbesMarque({super.key, this.basDroite = true});
  @override
  Widget build(BuildContext context) => IgnorePointer(
    child: CustomPaint(painter: _Courbes(basDroite), size: Size.infinite),
  );
}

class _Courbes extends CustomPainter {
  final bool basDroite;
  const _Courbes(this.basDroite);

  @override
  void paint(Canvas canvas, Size s) {
    final r = s.shortestSide;
    void arc(Offset depart, Offset controle, Offset arrivee, Color couleur, double epaisseur) {
      final p = Path()
        ..moveTo(depart.dx, depart.dy)
        ..quadraticBezierTo(controle.dx, controle.dy, arrivee.dx, arrivee.dy);
      canvas.drawPath(
        p,
        Paint()
          ..color = couleur
          ..style = PaintingStyle.stroke
          ..strokeWidth = epaisseur
          ..strokeCap = StrokeCap.round,
      );
    }

    // En haut à gauche.
    arc(Offset(-r * 0.05, r * 0.26), Offset(r * 0.02, r * 0.02), Offset(r * 0.42, -r * 0.04), Marque.bleu, r * 0.05);
    arc(Offset(-r * 0.05, r * 0.36), Offset(r * 0.06, r * 0.06), Offset(r * 0.55, -r * 0.03), Marque.vert, r * 0.012);
    if (!basDroite) return;
    // En bas à droite, plus discrètes : elles ne doivent pas passer sous « J’ai déjà un compte ».
    arc(
      Offset(s.width + r * 0.04, s.height - r * 0.17),
      Offset(s.width - r * 0.01, s.height - r * 0.01),
      Offset(s.width - r * 0.28, s.height + r * 0.03),
      Marque.bleu,
      r * 0.04,
    );
    arc(
      Offset(s.width + r * 0.04, s.height - r * 0.24),
      Offset(s.width - r * 0.04, s.height - r * 0.04),
      Offset(s.width - r * 0.36, s.height + r * 0.02),
      Marque.vert,
      r * 0.01,
    );
  }

  @override
  bool shouldRepaint(covariant CustomPainter oldDelegate) => false;
}

/// Écran de lancement : logo, nom, slogan et barre de chargement. Avec [duree], la barre se remplit
/// (du bleu au vert) sur cette durée ; sans elle, elle tourne en continu tant que le chargement dure.
class ChargementMarque extends StatefulWidget {
  final Duration? duree;
  const ChargementMarque({super.key, this.duree});
  @override
  State<ChargementMarque> createState() => _ChargementMarqueState();
}

class _ChargementMarqueState extends State<ChargementMarque> with SingleTickerProviderStateMixin {
  late final _barre = AnimationController(vsync: this, duration: widget.duree ?? const Duration(milliseconds: 1400));

  @override
  void initState() {
    super.initState();
    widget.duree == null ? _barre.repeat() : _barre.forward();
  }

  @override
  void dispose() {
    _barre.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) => Scaffold(
    backgroundColor: Theme.of(context).colorScheme.surface,
    body: Stack(
      children: [
        const Positioned.fill(child: CourbesMarque()),
        Center(
          child: Padding(
            padding: const EdgeInsets.symmetric(horizontal: 48),
            child: Column(
              mainAxisSize: MainAxisSize.min,
              children: [
                const EnTeteMarque(hauteurLogo: 140, tailleNom: 36),
                const SizedBox(height: 56),
                Semantics(
                  label: 'Chargement',
                  child: Container(
                    width: 220,
                    height: 8,
                    clipBehavior: Clip.antiAlias,
                    decoration: BoxDecoration(color: const Color(0xFFE6E9F0), borderRadius: BorderRadius.circular(8)),
                    child: LayoutBuilder(
                      builder: (_, cadre) => AnimatedBuilder(
                        animation: _barre,
                        builder: (_, _) {
                          final t = Curves.easeInOut.transform(_barre.value);
                          // Barre qui se remplit, ou segment qui parcourt la piste en continu.
                          final debut = widget.duree == null ? (t * 1.4 - 0.4).clamp(0.0, 1.0) : 0.0;
                          final fin = widget.duree == null ? (t * 1.4).clamp(0.0, 1.0) : t;
                          return Stack(
                            children: [
                              Positioned(
                                left: debut * cadre.maxWidth,
                                width: (fin - debut) * cadre.maxWidth,
                                top: 0,
                                bottom: 0,
                                child: const DecoratedBox(
                                  decoration: BoxDecoration(
                                    borderRadius: BorderRadius.all(Radius.circular(8)),
                                    gradient: LinearGradient(colors: [Marque.bleu, Marque.vert]),
                                  ),
                                ),
                              ),
                            ],
                          );
                        },
                      ),
                    ),
                  ),
                ),
                const SizedBox(height: 12),
                Text('Chargement…', style: TextStyle(color: Theme.of(context).colorScheme.onSurfaceVariant, fontSize: 14)),
              ],
            ),
          ),
        ),
      ],
    ),
  );
}

/// Affiche l'écran de lancement au moins [duree] au démarrage de l'application, puis [child]
/// (en fondu). Si le chargement dure plus longtemps, [child] affiche lui-même l'écran de chargement.
class Lancement extends StatefulWidget {
  final Widget child;
  final Duration duree;
  const Lancement({super.key, required this.child, this.duree = const Duration(seconds: 5)});
  @override
  State<Lancement> createState() => _LancementState();
}

class _LancementState extends State<Lancement> {
  var _logoPret = false;
  var _fini = false;
  var _demarre = false;

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    if (_demarre) return;
    _demarre = true;
    // Le logo doit être là, net, dès que l'écran apparaît : on attend qu'il soit chargé (une fraction
    // de seconde, pendant laquelle Android montre encore son propre écran de démarrage). Les 5 secondes
    // commencent ensuite. Les photos de l'accueil se chargent pendant ce temps.
    precacheImage(const AssetImage('assets/marque/logo.png'), context).whenComplete(() {
      if (!mounted) return;
      setState(() => _logoPret = true);
      Future.delayed(widget.duree, () {
        if (mounted) setState(() => _fini = true);
      });
    });
    for (final photo in const ['photo_epargne.webp', 'photo_groupes.webp', 'photo_operations.webp']) {
      precacheImage(AssetImage('assets/marque/$photo'), context);
    }
  }

  @override
  Widget build(BuildContext context) {
    if (!_logoPret) return ColoredBox(color: Theme.of(context).colorScheme.surface);
    return AnimatedSwitcher(
      duration: const Duration(milliseconds: 500),
      child: _fini ? widget.child : ChargementMarque(key: const ValueKey('lancement'), duree: widget.duree),
    );
  }
}
