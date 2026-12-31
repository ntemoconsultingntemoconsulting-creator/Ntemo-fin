import 'package:flutter/material.dart';

import '../../services/regles.dart';

/// Mouvement de l'application : discret, court, et coupé quand le téléphone demande moins
/// d'animations (réglage d'accessibilité « Supprimer les animations »).
class Mouvement {
  static const court = Duration(milliseconds: 180);
  static const moyen = Duration(milliseconds: 320);
  static const long = Duration(milliseconds: 700);

  /// Courbe de sortie douce (décélération) : les éléments « se posent ».
  static const pose = Cubic(0.2, 0.8, 0.2, 1);

  static bool reduit(BuildContext context) => MediaQuery.maybeDisableAnimationsOf(context) ?? false;
}

/// Apparition d'un bloc : fondu et légère montée. `rang` décale les blocs d'une même page pour
/// qu'ils arrivent en cascade, sans jamais retarder le dernier de plus d'un tiers de seconde.
class Apparition extends StatefulWidget {
  final Widget child;
  final int rang;
  const Apparition({super.key, required this.child, this.rang = 0});

  @override
  State<Apparition> createState() => _ApparitionState();
}

class _ApparitionState extends State<Apparition> with SingleTickerProviderStateMixin {
  late final AnimationController _c;
  late final Animation<double> _t;

  @override
  void initState() {
    super.initState();
    final decalage = (widget.rang.clamp(0, 6) * 55).toDouble();
    final total = 420 + decalage;
    _c = AnimationController(vsync: this, duration: Duration(milliseconds: total.round()));
    _t = CurvedAnimation(parent: _c, curve: Interval(decalage / total, 1, curve: Mouvement.pose));
  }

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    if (_c.isDismissed) {
      if (Mouvement.reduit(context)) {
        _c.value = 1;
      } else {
        _c.forward();
      }
    }
  }

  @override
  void dispose() {
    _c.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) => FadeTransition(
        opacity: _t,
        child: AnimatedBuilder(
          animation: _t,
          builder: (_, enfant) => Transform.translate(offset: Offset(0, 14 * (1 - _t.value)), child: enfant),
          child: widget.child,
        ),
      );
}

/// Montant en FCFA qui défile jusqu'à sa nouvelle valeur quand il change (après un dépôt, un
/// rafraîchissement…). Au premier affichage d'une valeur déjà connue, il s'affiche tel quel.
class MontantAnime extends StatefulWidget {
  /// null : compte pas encore ouvert (« — FCFA »).
  final int? valeur;
  final bool masque;
  final TextStyle style;
  const MontantAnime({super.key, required this.valeur, required this.style, this.masque = false});

  @override
  State<MontantAnime> createState() => _MontantAnimeState();
}

class _MontantAnimeState extends State<MontantAnime> {
  late double _depart = (widget.valeur ?? 0).toDouble();

  @override
  void didUpdateWidget(MontantAnime ancien) {
    super.didUpdateWidget(ancien);
    // Première valeur reçue après le chargement : elle monte depuis zéro.
    if (ancien.valeur != widget.valeur) _depart = (ancien.valeur ?? 0).toDouble();
  }

  @override
  Widget build(BuildContext context) {
    final style = widget.style.copyWith(fontFeatures: const [FontFeature.tabularFigures()]);
    final v = widget.valeur;
    if (v == null) return Text('— FCFA', style: style);
    if (widget.masque) return Text('••••• FCFA', style: style);
    if (Mouvement.reduit(context) || _depart == v) return Text(fcfa(v), style: style);
    return TweenAnimationBuilder<double>(
      key: ValueKey(v),
      tween: Tween(begin: _depart, end: v.toDouble()),
      duration: Mouvement.long,
      curve: Mouvement.pose,
      onEnd: () => _depart = v.toDouble(),
      builder: (_, x, _) => Text(fcfa(x.round()), style: style),
    );
  }
}

/// Retour au toucher : l'élément s'enfonce légèrement, comme un vrai bouton.
class Pression extends StatefulWidget {
  final Widget child;
  final VoidCallback? onTap;
  const Pression({super.key, required this.child, this.onTap});

  @override
  State<Pression> createState() => _PressionState();
}

class _PressionState extends State<Pression> {
  bool _appui = false;

  void _regler(bool v) {
    if (widget.onTap == null || _appui == v) return;
    setState(() => _appui = v);
  }

  @override
  Widget build(BuildContext context) => Listener(
        onPointerDown: (_) => _regler(true),
        onPointerUp: (_) => _regler(false),
        onPointerCancel: (_) => _regler(false),
        child: AnimatedScale(
          scale: _appui && !Mouvement.reduit(context) ? .96 : 1,
          duration: Mouvement.court,
          curve: Curves.easeOut,
          child: widget.child,
        ),
      );
}

/// Emplacement d'un contenu qui charge : bloc bleu très clair traversé d'un reflet qui glisse
/// (immobile si le téléphone demande moins d'animations).
class Squelette extends StatefulWidget {
  final double hauteur;
  final double? largeur;
  final double rayon;
  const Squelette({super.key, required this.hauteur, this.largeur, this.rayon = 20});

  @override
  State<Squelette> createState() => _SqueletteState();
}

class _SqueletteState extends State<Squelette> with SingleTickerProviderStateMixin {
  late final _c = AnimationController(vsync: this, duration: const Duration(milliseconds: 1400));

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    if (Mouvement.reduit(context)) {
      _c.stop();
    } else if (!_c.isAnimating) {
      _c.repeat();
    }
  }

  @override
  void dispose() {
    _c.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final base = Theme.of(context).colorScheme.surfaceContainerLow;
    final reflet = Color.lerp(base, Colors.white, Theme.of(context).brightness == Brightness.dark ? .08 : .7)!;
    return ExcludeSemantics(
      child: AnimatedBuilder(
        animation: _c,
        builder: (_, _) => Container(
          width: widget.largeur ?? double.infinity,
          height: widget.hauteur,
          decoration: BoxDecoration(
            borderRadius: BorderRadius.circular(widget.rayon),
            gradient: LinearGradient(
              begin: Alignment(-1.5 + 3 * _c.value, 0),
              end: Alignment(-.5 + 3 * _c.value, 0),
              colors: [base, reflet, base],
            ),
          ),
        ),
      ),
    );
  }
}
