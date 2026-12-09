import 'package:flutter/material.dart';

/// Identité visuelle des écrans d'accueil (maquettes du 09/12/2026) : bleu et vert du logo.
class Marque {
  static const bleu = Color(0xFF0045BE);
  static const bleuTitre = Color(0xFF0B2F9F);
  static const vert = Color(0xFF2BB30B);
  /// Vert assez foncé pour un mot en couleur dans un titre (contraste suffisant sur blanc).
  static const vertTexte = Color(0xFF138A0C);
  static const texte = Color(0xFF4A5468);
  static const fond = Colors.white;
  static const slogan = 'Épargne, tontines et collectes';
}

/// Le logo (portefeuille). Image décorative : le nom est toujours écrit à côté.
class LogoMarque extends StatelessWidget {
  final double hauteur;
  const LogoMarque({super.key, this.hauteur = 80});
  @override
  Widget build(BuildContext context) =>
      ExcludeSemantics(child: Image.asset('assets/marque/logo.png', height: hauteur, filterQuality: FilterQuality.medium));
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
              children: const [
                TextSpan(text: 'NTÊMO ', style: TextStyle(color: Marque.bleuTitre)),
                TextSpan(text: 'Fin', style: TextStyle(color: Marque.vert)),
              ],
            ),
          ),
          const SizedBox(height: 2),
          Text(Marque.slogan, style: TextStyle(fontSize: tailleNom * 0.42, color: Marque.texte)),
        ],
      );
}

/// Courbes bleu et vert dans les coins (en haut à gauche, en bas à droite), à placer sous le contenu.
class CourbesMarque extends StatelessWidget {
  const CourbesMarque({super.key});
  @override
  Widget build(BuildContext context) => const IgnorePointer(child: CustomPaint(painter: _Courbes(), size: Size.infinite));
}

class _Courbes extends CustomPainter {
  const _Courbes();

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
    // En bas à droite, plus discrètes : elles ne doivent pas passer sous « J’ai déjà un compte ».
    arc(Offset(s.width + r * 0.04, s.height - r * 0.17), Offset(s.width - r * 0.01, s.height - r * 0.01),
        Offset(s.width - r * 0.28, s.height + r * 0.03), Marque.bleu, r * 0.04);
    arc(Offset(s.width + r * 0.04, s.height - r * 0.24), Offset(s.width - r * 0.04, s.height - r * 0.04),
        Offset(s.width - r * 0.36, s.height + r * 0.02), Marque.vert, r * 0.01);
  }

  @override
  bool shouldRepaint(covariant CustomPainter oldDelegate) => false;
}

/// Écran affiché pendant le chargement réel de la session (après l'écran de démarrage d'Android).
class ChargementMarque extends StatelessWidget {
  const ChargementMarque({super.key});
  @override
  Widget build(BuildContext context) => Scaffold(
        backgroundColor: Marque.fond,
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
                    ClipRRect(
                      borderRadius: BorderRadius.circular(8),
                      child: const SizedBox(
                        width: 220,
                        child: LinearProgressIndicator(
                          minHeight: 8,
                          color: Marque.vert,
                          backgroundColor: Color(0xFFE6E9F0),
                          semanticsLabel: 'Chargement',
                        ),
                      ),
                    ),
                    const SizedBox(height: 12),
                    const Text('Chargement…', style: TextStyle(color: Marque.texte, fontSize: 14)),
                  ],
                ),
              ),
            ),
          ],
        ),
      );
}
