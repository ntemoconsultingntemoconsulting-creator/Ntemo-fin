import 'package:flutter/material.dart';

import 'mouvement.dart';

/// Carte « NTÊMO Fin », commune à tout ce qui montre de l'argent : solde, coffres, tontines,
/// collectes. Aux proportions d'une carte bancaire, dans un dégradé, avec la marque en haut à droite
/// (à la place du réseau de paiement), un motif discret et un reflet qui la traverse à son arrivée.
class CarteNtemo extends StatefulWidget {
  /// Du plus foncé (à gauche, sous le texte) au plus clair.
  final List<Color> couleurs;

  /// En haut à gauche, sur la ligne de la marque (libellé, icône…).
  final Widget? entete;

  /// Entre l'en-tête et la marque (bouton « masquer les montants »…).
  final Widget? action;

  /// Le reste de la carte, sous la ligne du haut ; poussé vers le bas si la carte est plus haute.
  final Widget child;

  /// Hauteur minimale d'une carte bancaire (largeur / 1,586). Désactivé pour un contenu long.
  final bool proportions;

  const CarteNtemo({
    super.key,
    required this.couleurs,
    required this.child,
    this.entete,
    this.action,
    this.proportions = true,
  });

  /// Bleu NTÊMO (solde, tontines).
  static const bleu = [Color(0xFF173A86), Color(0xFF2A5FCF), Color(0xFF4F86F7)];

  /// Retard ou alerte.
  static const rouge = [Color(0xFF8E1B1B), Color(0xFFC62828), Color(0xFFE05A5A)];

  /// Terminé, clos : ardoise.
  static const ardoise = [Color(0xFF1F2B3A), Color(0xFF34455A), Color(0xFF4E6177)];

  /// Dégradé « carte » à partir d'une seule couleur.
  static List<Color> depuis(Color c) => [Color.lerp(c, Colors.black, .3)!, c, Color.lerp(c, Colors.white, .22)!];

  @override
  State<CarteNtemo> createState() => _CarteNtemoState();
}

class _CarteNtemoState extends State<CarteNtemo> with SingleTickerProviderStateMixin {
  /// Reflet qui traverse la carte une fois, à son arrivée.
  late final AnimationController _reflet = AnimationController(vsync: this, duration: const Duration(milliseconds: 1650));

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    if (!Mouvement.reduit(context) && !_reflet.isAnimating && _reflet.value == 0) _reflet.forward();
  }

  @override
  void dispose() {
    _reflet.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final couleurs = widget.couleurs;
    final rayon = BorderRadius.circular(22);
    return LayoutBuilder(builder: (context, c) {
      final largeur = c.maxWidth.isFinite ? c.maxWidth : 340.0;
      // Proportions d'une carte bancaire, sans dépasser la hauteur d'une grande carte sur tablette.
      final hauteur = widget.proportions ? (largeur / 1.586).clamp(0.0, 230.0) : 0.0;
      return Container(
        constraints: BoxConstraints(minHeight: hauteur),
        decoration: BoxDecoration(
          borderRadius: rayon,
          gradient: LinearGradient(begin: Alignment.centerLeft, end: Alignment.centerRight, colors: couleurs),
          boxShadow: [BoxShadow(color: couleurs[couleurs.length ~/ 2].withValues(alpha: .32), blurRadius: 22, offset: const Offset(0, 10))],
        ),
        child: ClipRRect(
          borderRadius: rayon,
          child: Stack(children: [
            const Positioned.fill(child: CustomPaint(painter: _MotifCarte())),
            Positioned.fill(
              child: IgnorePointer(
                child: AnimatedBuilder(
                  animation: _reflet,
                  builder: (_, _) => _reflet.value == 0 || _reflet.isCompleted
                      ? const SizedBox.shrink()
                      : CustomPaint(painter: _Reflet(const Interval(.15, 1, curve: Curves.easeInOut).transform(_reflet.value))),
                ),
              ),
            ),
            Padding(
              padding: const EdgeInsets.fromLTRB(20, 16, 16, 18),
              child: ConstrainedBox(
                constraints: BoxConstraints(minHeight: (hauteur - 34).clamp(0.0, double.infinity)),
                child: Column(
                  mainAxisAlignment: MainAxisAlignment.spaceBetween,
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: [
                    Row(children: [
                      Expanded(child: widget.entete ?? const SizedBox.shrink()),
                      if (widget.action != null) Flexible(child: widget.action!),
                      const SizedBox(width: 6),
                      // La marque rétrécit plutôt que de déborder (petit écran, grand texte).
                      const Flexible(child: FittedBox(fit: BoxFit.scaleDown, alignment: Alignment.centerRight, child: MarqueCarte())),
                    ]),
                    Padding(padding: const EdgeInsets.only(top: 14), child: widget.child),
                  ],
                ),
              ),
            ),
          ]),
        ),
      );
    });
  }
}

/// La marque à la place du réseau de paiement : « NTÊMO Fin » en blanc.
class MarqueCarte extends StatelessWidget {
  const MarqueCarte({super.key});
  @override
  Widget build(BuildContext context) => const ExcludeSemantics(
    child: Text.rich(
      TextSpan(children: [
        TextSpan(text: 'NTÊMO', style: TextStyle(fontWeight: FontWeight.w900, fontStyle: FontStyle.italic, letterSpacing: -.4)),
        TextSpan(text: ' Fin', style: TextStyle(fontWeight: FontWeight.w500, fontStyle: FontStyle.italic)),
      ]),
      style: TextStyle(color: Colors.white, fontSize: 17, height: 1),
    ),
  );
}

/// Libellé d'en-tête d'une carte NTÊMO : petite icône dans un rond translucide, puis le texte.
class EnteteCarte extends StatelessWidget {
  final IconData? icone;
  final String texte;
  const EnteteCarte({super.key, this.icone, required this.texte});
  @override
  Widget build(BuildContext context) => LayoutBuilder(builder: (context, contraintes) {
    // Place trop étroite : l'icône seule, puis rien, plutôt qu'un débordement.
    final large = contraintes.maxWidth >= 80;
    if (!large) {
      return icone != null && contraintes.maxWidth >= 34
          ? Align(alignment: Alignment.centerLeft, child: Container(
              width: 34,
              height: 34,
              decoration: BoxDecoration(color: Colors.white.withValues(alpha: .18), shape: BoxShape.circle),
              child: Icon(icone, color: Colors.white, size: 18),
            ))
          : const SizedBox.shrink();
    }
    return Row(children: [
    if (icone != null) ...[
      Container(
        width: 34,
        height: 34,
        decoration: BoxDecoration(color: Colors.white.withValues(alpha: .18), shape: BoxShape.circle),
        child: Icon(icone, color: Colors.white, size: 18),
      ),
      const SizedBox(width: 10),
    ],
    Flexible(
      child: Text(texte, maxLines: 1, overflow: TextOverflow.ellipsis, style: const TextStyle(color: blanc85, fontSize: 12.5, fontWeight: FontWeight.w600)),
    ),
  ]);
  });
}

/// Blanc à 85 % : texte secondaire lisible sur toutes les cartes.
const blanc85 = Color(0xD9FFFFFF);

/// Grand arc et bande claire en diagonale, comme le reflet d'une carte plastifiée.
class _MotifCarte extends CustomPainter {
  const _MotifCarte();
  @override
  void paint(Canvas canvas, Size s) {
    final clair = Paint()..color = Colors.white.withValues(alpha: .07);
    canvas.drawCircle(Offset(s.width * 1.02, -s.height * .1), s.height * .75, clair);
    canvas.drawCircle(Offset(s.width * .88, s.height * 1.15), s.height * .45, clair);
    final bande = Path()
      ..moveTo(s.width * .38, 0)
      ..lineTo(s.width * .58, 0)
      ..lineTo(s.width * .30, s.height)
      ..lineTo(s.width * .10, s.height)
      ..close();
    canvas.drawPath(bande, Paint()..color = Colors.white.withValues(alpha: .04));
  }

  @override
  bool shouldRepaint(covariant CustomPainter oldDelegate) => false;
}

/// Reflet lumineux qui balaie la carte de gauche à droite ([t] de 0 à 1).
class _Reflet extends CustomPainter {
  final double t;
  const _Reflet(this.t);
  @override
  void paint(Canvas canvas, Size s) {
    final x = -s.width * .4 + t * s.width * 1.8;
    final rect = Rect.fromLTWH(x - s.width * .25, 0, s.width * .5, s.height);
    canvas.drawRect(
      Rect.fromLTWH(0, 0, s.width, s.height),
      Paint()
        ..shader = LinearGradient(
          begin: Alignment.centerLeft,
          end: Alignment.centerRight,
          colors: [Colors.white.withValues(alpha: 0), Colors.white.withValues(alpha: .18), Colors.white.withValues(alpha: 0)],
          transform: const GradientRotation(.35),
        ).createShader(rect),
    );
  }

  @override
  bool shouldRepaint(_Reflet old) => old.t != t;
}
