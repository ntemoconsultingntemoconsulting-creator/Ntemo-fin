import 'dart:math' as math;

import 'package:flutter/material.dart';

import '../app_theme.dart';
import 'mouvement.dart';

/// Illustrations des pages d'accueil, dessinées (pas d'image) aux couleurs de NTÊMO : bleu vif,
/// bleu nuit, bleu très clair. Elles bougent doucement (pièce qui tombe, éléments qui flottent,
/// étincelles), sauf si le téléphone demande moins d'animations.
enum SujetIllustration { epargne, groupes, operations }

const _bleuVif = Color(0xFF5B8DEF);
const _bleuPale = Color(0xFFDCE7FB);
const _bleuFond = Color(0xFFEEF3FB);

class IllustrationAccueil extends StatefulWidget {
  final SujetIllustration sujet;
  const IllustrationAccueil({super.key, required this.sujet});

  @override
  State<IllustrationAccueil> createState() => _IllustrationAccueilState();
}

class _IllustrationAccueilState extends State<IllustrationAccueil> with SingleTickerProviderStateMixin {
  late final _boucle = AnimationController(vsync: this, duration: const Duration(milliseconds: 2800));

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    if (Mouvement.reduit(context)) {
      _boucle
        ..stop()
        ..value = .5;
    } else if (!_boucle.isAnimating) {
      _boucle.repeat();
    }
  }

  @override
  void dispose() {
    _boucle.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) => ExcludeSemantics(
        child: SizedBox(
          width: 320,
          height: 280,
          child: RepaintBoundary(
            child: CustomPaint(
              painter: switch (widget.sujet) {
                SujetIllustration.epargne => _Tirelire(_boucle),
                SujetIllustration.groupes => _Groupe(_boucle),
                SujetIllustration.operations => _Operations(_boucle),
              },
            ),
          ),
        ),
      );
}

/// Base commune : fond (tache claire, ombre au sol), feuilles et étincelles.
abstract class _Scene extends CustomPainter {
  final Animation<double> t;
  _Scene(this.t) : super(repaint: t);

  /// Oscillation douce entre -1 et 1, décalée de [phase] (en tours).
  double onde([double phase = 0]) => math.sin((t.value + phase) * 2 * math.pi);

  void fond(Canvas c, Size s) {
    final p = Paint()..color = _bleuFond;
    c.drawPath(
      Path()
        ..moveTo(s.width * .58, s.height * .2)
        ..cubicTo(s.width * .95, s.height * .1, s.width * 1.02, s.height * .55, s.width * .9, s.height * .72)
        ..cubicTo(s.width * .8, s.height * .86, s.width * .62, s.height * .8, s.width * .6, s.height * .6)
        ..close(),
      p,
    );
    c.drawOval(Rect.fromCenter(center: Offset(s.width * .5, s.height * .9), width: s.width * .7, height: 26), Paint()..color = _bleuPale);
  }

  void feuille(Canvas c, Offset base, double angle, double longueur, Color couleur, {Color? nervure}) {
    c.save();
    c.translate(base.dx, base.dy);
    c.rotate(angle + onde(.2) * .04);
    final chemin = Path()
      ..moveTo(0, 0)
      ..quadraticBezierTo(longueur * .45, -longueur * .32, longueur, 0)
      ..quadraticBezierTo(longueur * .45, longueur * .32, 0, 0)
      ..close();
    c.drawPath(chemin, Paint()..color = couleur);
    if (nervure != null) {
      final n = Paint()
        ..color = nervure
        ..strokeWidth = 1.4
        ..style = PaintingStyle.stroke;
      c.drawLine(Offset.zero, Offset(longueur * .92, 0), n);
      for (var i = 1; i < 5; i++) {
        final x = longueur * i / 5.5;
        c.drawLine(Offset(x, 0), Offset(x + longueur * .08, -longueur * .1), n);
        c.drawLine(Offset(x, 0), Offset(x + longueur * .08, longueur * .1), n);
      }
    }
    c.restore();
  }

  void etincelle(Canvas c, Offset o, double taille, double phase) {
    final a = .35 + .65 * (.5 + .5 * onde(phase));
    final p = Paint()..color = _bleuVif.withValues(alpha: .55 * a);
    final r = taille * (.7 + .3 * a);
    c.drawPath(
      Path()
        ..moveTo(o.dx, o.dy - r)
        ..quadraticBezierTo(o.dx, o.dy, o.dx + r, o.dy)
        ..quadraticBezierTo(o.dx, o.dy, o.dx, o.dy + r)
        ..quadraticBezierTo(o.dx, o.dy, o.dx - r, o.dy)
        ..quadraticBezierTo(o.dx, o.dy, o.dx, o.dy - r)
        ..close(),
      p,
    );
  }

  void traits(Canvas c, Offset o, {double angle = 0}) {
    final p = Paint()
      ..color = AppColors.navy.withValues(alpha: .55)
      ..strokeWidth = 2
      ..strokeCap = StrokeCap.round;
    c.save();
    c.translate(o.dx, o.dy);
    c.rotate(angle);
    for (final x in [-10.0, 0.0, 10.0]) {
      c.drawLine(Offset(x, x == 0 ? -4 : 0), Offset(x, x == 0 ? 12 : 10), p);
    }
    c.restore();
  }

  /// Pièce : disque bleu nuit, anneau clair, lettre F (franc CFA).
  void piece(Canvas c, Offset o, double r) {
    c.drawCircle(o, r, Paint()..color = AppColors.navy);
    c.drawCircle(o, r * .74, Paint()
      ..color = Colors.white.withValues(alpha: .35)
      ..style = PaintingStyle.stroke
      ..strokeWidth = 2);
    final tp = TextPainter(
      text: TextSpan(text: 'F', style: TextStyle(fontFamily: AppTheme.police, color: Colors.white, fontSize: r * 1.05, fontWeight: FontWeight.w800)),
      textDirection: TextDirection.ltr,
    )..layout();
    tp.paint(c, o - Offset(tp.width / 2, tp.height / 2));
  }

  Paint degrade(Rect r, {List<Color> couleurs = const [Color(0xFF7FA8F7), AppColors.blue]}) =>
      Paint()..shader = LinearGradient(begin: Alignment.topLeft, end: Alignment.bottomRight, colors: couleurs).createShader(r);

  @override
  bool shouldRepaint(covariant _Scene ancien) => false;
}

/// Épargne : une tirelire, une pièce tombe dans la fente en boucle.
class _Tirelire extends _Scene {
  _Tirelire(super.t);

  @override
  void paint(Canvas c, Size s) {
    fond(c, s);
    feuille(c, Offset(s.width * .2, s.height * .86), -1.2, 78, AppColors.navy, nervure: _bleuVif.withValues(alpha: .6));
    feuille(c, Offset(s.width * .84, s.height * .55), -2.4, 70, _bleuPale, nervure: Colors.white);
    etincelle(c, Offset(s.width * .14, s.height * .42), 7, 0);
    etincelle(c, Offset(s.width * .82, s.height * .9), 6, .4);
    etincelle(c, Offset(s.width * .74, s.height * .16), 5, .7);

    final flotte = onde() * 3;
    final corps = Rect.fromCenter(center: Offset(s.width * .48, s.height * .6 + flotte), width: 170, height: 122);
    // Pattes.
    final pattes = Paint()..color = const Color(0xFF3E6FD8);
    for (final x in [-52.0, -22.0, 22.0, 50.0]) {
      c.drawRRect(RRect.fromRectAndRadius(Rect.fromLTWH(corps.center.dx + x - 9, corps.bottom - 18, 18, 34), const Radius.circular(6)), pattes);
    }
    // Oreille.
    c.drawPath(
      Path()
        ..moveTo(corps.left + 52, corps.top + 14)
        ..lineTo(corps.left + 66, corps.top - 22)
        ..lineTo(corps.left + 90, corps.top + 6)
        ..close(),
      Paint()..color = const Color(0xFF4A7BE0),
    );
    c.drawOval(corps, degrade(corps));
    // Groin.
    final groin = RRect.fromRectAndRadius(Rect.fromCenter(center: Offset(corps.right - 4, corps.center.dy + 4), width: 30, height: 38), const Radius.circular(12));
    c.drawRRect(groin, Paint()..color = const Color(0xFF3E6FD8));
    c.drawCircle(Offset(corps.right - 4, corps.center.dy - 2), 2.6, Paint()..color = AppColors.navy.withValues(alpha: .6));
    c.drawCircle(Offset(corps.right - 4, corps.center.dy + 10), 2.6, Paint()..color = AppColors.navy.withValues(alpha: .6));
    // Œil et reflet.
    c.drawCircle(Offset(corps.right - 38, corps.center.dy - 16), 4, Paint()..color = Colors.white);
    c.drawArc(Rect.fromCenter(center: corps.center.translate(-26, -18), width: 92, height: 60), 3.5, .9, false, Paint()
      ..color = Colors.white.withValues(alpha: .35)
      ..style = PaintingStyle.stroke
      ..strokeWidth = 5
      ..strokeCap = StrokeCap.round);
    // Fente.
    final fente = Offset(corps.center.dx - 6, corps.top + 6);
    c.drawRRect(RRect.fromRectAndRadius(Rect.fromCenter(center: fente, width: 44, height: 7), const Radius.circular(4)), Paint()..color = AppColors.navy);

    // La pièce descend et disparaît dans la fente ; elle réapparaît en haut.
    final chute = Curves.easeIn.transform((t.value * 1.25).clamp(0.0, 1.0));
    final y = fente.dy - 78 + 70 * chute;
    final visible = 1 - Curves.easeIn.transform(((chute - .78) / .22).clamp(0.0, 1.0));
    c.save();
    c.clipRect(Rect.fromLTRB(0, 0, s.width, fente.dy));
    c.saveLayer(null, Paint()..color = Colors.white.withValues(alpha: visible));
    piece(c, Offset(fente.dx, y), 22);
    c.restore();
    c.restore();
    traits(c, Offset(fente.dx, fente.dy - 128 + 10 * chute));
  }
}

/// Tontines et collectes : trois membres autour de la cagnotte commune.
class _Groupe extends _Scene {
  _Groupe(super.t);

  void membre(Canvas c, Offset o, double r, Color teinte) {
    c.drawCircle(o.translate(0, 4), r, Paint()..color = AppColors.navy.withValues(alpha: .08));
    c.drawCircle(o, r, Paint()..color = Colors.white);
    c.drawCircle(o, r - 4, Paint()..color = teinte.withValues(alpha: .16));
    final tete = Paint()..color = teinte;
    c.drawCircle(o.translate(0, -r * .2), r * .28, tete);
    c.drawPath(
      Path()
        ..addArc(Rect.fromCenter(center: o.translate(0, r * .55), width: r * 1.1, height: r * .9), math.pi, math.pi)
        ..close(),
      tete,
    );
  }

  @override
  void paint(Canvas c, Size s) {
    fond(c, s);
    feuille(c, Offset(s.width * .16, s.height * .84), -1.0, 70, AppColors.navy, nervure: _bleuVif.withValues(alpha: .6));
    feuille(c, Offset(s.width * .86, s.height * .7), -2.2, 62, _bleuPale, nervure: Colors.white);
    etincelle(c, Offset(s.width * .1, s.height * .3), 6, .1);
    etincelle(c, Offset(s.width * .9, s.height * .22), 7, .5);
    etincelle(c, Offset(s.width * .62, s.height * .95), 5, .8);

    final centre = Offset(s.width * .5, s.height * .56);
    // Liens pointillés entre les membres et la cagnotte.
    final lien = Paint()
      ..color = _bleuVif.withValues(alpha: .45)
      ..strokeWidth = 2
      ..strokeCap = StrokeCap.round;
    final positions = [
      for (var i = 0; i < 3; i++)
        centre + Offset.fromDirection(-math.pi / 2 + i * 2 * math.pi / 3 + onde(.1) * .03, 102) + Offset(0, onde(i / 3) * 4),
    ];
    for (final p in positions) {
      final d = p - centre;
      for (var k = 0.30; k < .78; k += .08) {
        c.drawLine(centre + d * k, centre + d * (k + .035), lien);
      }
    }
    // Cagnotte : disque en dégradé avec une pile de pièces.
    final r = 58.0 + onde() * 1.5;
    final disque = Rect.fromCircle(center: centre, radius: r);
    c.drawCircle(centre.translate(0, 6), r, Paint()..color = AppColors.navy.withValues(alpha: .12));
    c.drawCircle(centre, r, degrade(disque));
    final pile = Paint()..color = Colors.white;
    for (var i = 0; i < 3; i++) {
      c.drawRRect(RRect.fromRectAndRadius(Rect.fromCenter(center: centre.translate(0, 18 - i * 13.0), width: 52, height: 11), const Radius.circular(6)), pile);
      c.drawRRect(
        RRect.fromRectAndRadius(Rect.fromCenter(center: centre.translate(0, 18 - i * 13.0), width: 52, height: 11), const Radius.circular(6)),
        Paint()
          ..color = AppColors.blue.withValues(alpha: .35)
          ..style = PaintingStyle.stroke
          ..strokeWidth = 1.5,
      );
    }
    piece(c, centre.translate(20, -32 + onde(.3) * 3), 15);
    for (final (i, p) in positions.indexed) {
      membre(c, p, 30, i == 1 ? AppColors.navy : AppColors.blue);
    }
  }
}

/// Dépôts et retraits : un téléphone, une carte de paiement, un billet qui arrive, le bouclier du PIN.
class _Operations extends _Scene {
  _Operations(super.t);

  @override
  void paint(Canvas c, Size s) {
    fond(c, s);
    feuille(c, Offset(s.width * .14, s.height * .88), -1.1, 66, AppColors.navy, nervure: _bleuVif.withValues(alpha: .6));
    etincelle(c, Offset(s.width * .12, s.height * .36), 6, .2);
    etincelle(c, Offset(s.width * .88, s.height * .86), 7, .6);

    // Téléphone en arrière-plan.
    final tel = RRect.fromRectAndRadius(Rect.fromLTWH(s.width * .58, s.height * .12, 96, 168), const Radius.circular(16));
    c.drawRRect(tel, Paint()..color = _bleuPale);
    c.drawRRect(tel.deflate(8), Paint()
      ..color = Colors.white
      ..style = PaintingStyle.stroke
      ..strokeWidth = 2);
    c.drawCircle(Offset(tel.center.dx, tel.bottom - 22), 5, Paint()..color = Colors.white);

    // Carte en dégradé, qui flotte.
    final flotte = onde() * 4;
    final carte = Rect.fromLTWH(s.width * .12, s.height * .4 + flotte, 190, 112);
    c.drawRRect(RRect.fromRectAndRadius(carte.translate(0, 8), const Radius.circular(14)), Paint()..color = AppColors.navy.withValues(alpha: .1));
    c.drawRRect(RRect.fromRectAndRadius(carte, const Radius.circular(14)), degrade(carte));
    c.drawRect(Rect.fromLTWH(carte.left, carte.top + 24, carte.width, 14), Paint()..color = Colors.white.withValues(alpha: .9));
    c.drawRRect(RRect.fromRectAndRadius(Rect.fromLTWH(carte.left + 18, carte.bottom - 30, 72, 6), const Radius.circular(3)), Paint()..color = Colors.white.withValues(alpha: .7));

    // Billet qui arrive en tournant légèrement.
    final arrivee = Curves.easeInOut.transform(.5 + .5 * onde(.15));
    c.save();
    c.translate(s.width * .34, s.height * .2 + 18 * arrivee);
    c.rotate(-.35 + .12 * arrivee);
    final billet = RRect.fromRectAndRadius(const Rect.fromLTWH(-38, -22, 76, 44), const Radius.circular(6));
    c.drawRRect(billet, Paint()..color = AppColors.navy);
    c.drawOval(const Rect.fromLTWH(-10, -12, 20, 24), Paint()
      ..color = Colors.white.withValues(alpha: .75)
      ..style = PaintingStyle.stroke
      ..strokeWidth = 2);
    c.restore();
    traits(c, Offset(s.width * .3, s.height * .02), angle: -.3);

    // Bouclier du code PIN, avec la coche verte.
    final b = Offset(carte.right - 8, carte.bottom - 6);
    final bouclier = Path()
      ..moveTo(b.dx, b.dy - 30)
      ..quadraticBezierTo(b.dx + 14, b.dy - 24, b.dx + 26, b.dy - 24)
      ..quadraticBezierTo(b.dx + 26, b.dy + 8, b.dx, b.dy + 22)
      ..quadraticBezierTo(b.dx - 26, b.dy + 8, b.dx - 26, b.dy - 24)
      ..quadraticBezierTo(b.dx - 14, b.dy - 24, b.dx, b.dy - 30)
      ..close();
    c.drawPath(bouclier.shift(const Offset(0, 4)), Paint()..color = AppColors.navy.withValues(alpha: .15));
    c.drawPath(bouclier, Paint()..color = Colors.white);
    c.drawPath(
      Path()
        ..moveTo(b.dx - 10, b.dy - 4)
        ..lineTo(b.dx - 2, b.dy + 4)
        ..lineTo(b.dx + 12, b.dy - 10),
      Paint()
        ..color = AppColors.green
        ..style = PaintingStyle.stroke
        ..strokeWidth = 4
        ..strokeCap = StrokeCap.round
        ..strokeJoin = StrokeJoin.round,
    );
  }
}
