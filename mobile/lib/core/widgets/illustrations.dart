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

  /// Texte centré sur [o].
  void texte(Canvas c, String mot, Offset o, double taille, Color couleur, {FontWeight poids = FontWeight.w800, double espacement = 0}) {
    final tp = TextPainter(
      text: TextSpan(text: mot, style: TextStyle(fontFamily: AppTheme.police, color: couleur, fontSize: taille, fontWeight: poids, letterSpacing: espacement, height: 1)),
      textDirection: TextDirection.ltr,
    )..layout();
    tp.paint(c, o - Offset(tp.width / 2, tp.height / 2));
  }

  /// Billet en francs CFA, dessiné (inspiré des billets d'Afrique centrale, sans en copier aucun) :
  /// fond dans la teinte de la coupure, cadre, médaillon avec un portrait stylisé, valeur en grand,
  /// « FRANCS CFA », lignes ondulées de sécurité. [angle] en radians, centre [o].
  void billetCfa(Canvas c, Offset o, double angle, String valeur, Color teinte, {double largeur = 104, double hauteur = 54}) {
    c.save();
    c.translate(o.dx, o.dy);
    c.rotate(angle);
    final r = Rect.fromCenter(center: Offset.zero, width: largeur, height: hauteur);
    final contour = RRect.fromRectAndRadius(r, const Radius.circular(6));
    c.drawRRect(contour.shift(const Offset(0, 4)), Paint()..color = AppColors.navy.withValues(alpha: .12));
    c.drawRRect(
      contour,
      Paint()
        ..shader = LinearGradient(
          begin: Alignment.topLeft,
          end: Alignment.bottomRight,
          colors: [Color.lerp(teinte, Colors.white, .62)!, Color.lerp(teinte, Colors.white, .32)!],
        ).createShader(r),
    );
    final fonce = Color.lerp(teinte, Colors.black, .28)!;
    c.save();
    c.clipRRect(contour);
    // Lignes ondulées (guillochis) en bas du billet.
    final onduler = Paint()
      ..color = Colors.white.withValues(alpha: .55)
      ..style = PaintingStyle.stroke
      ..strokeWidth = 1;
    for (var k = 0; k < 4; k++) {
      final chemin = Path()..moveTo(r.left, r.bottom - 8 - k * 4);
      for (var x = r.left; x <= r.right; x += 4) {
        chemin.lineTo(x, r.bottom - 8 - k * 4 + math.sin(x / 6 + k) * 2);
      }
      c.drawPath(chemin, onduler);
    }
    // Bande verticale de la coupure, à droite.
    c.drawRect(Rect.fromLTWH(r.right - largeur * .14, r.top, largeur * .06, hauteur), Paint()..color = teinte.withValues(alpha: .35));
    c.restore();
    // Cadre intérieur.
    c.drawRRect(
      RRect.fromRectAndRadius(r.deflate(4), const Radius.circular(4)),
      Paint()
        ..color = fonce.withValues(alpha: .45)
        ..style = PaintingStyle.stroke
        ..strokeWidth = 1,
    );
    // Médaillon et portrait stylisé.
    final m = Offset(r.left + largeur * .25, -hauteur * .02);
    final rm = hauteur * .3;
    c.drawCircle(m, rm, Paint()..color = Colors.white.withValues(alpha: .55));
    c.drawCircle(m, rm, Paint()
      ..color = fonce.withValues(alpha: .5)
      ..style = PaintingStyle.stroke
      ..strokeWidth = 1);
    c.save();
    c.clipPath(Path()..addOval(Rect.fromCircle(center: m, radius: rm - 1)));
    final silhouette = Paint()..color = fonce.withValues(alpha: .55);
    c.drawCircle(m.translate(0, -rm * .22), rm * .34, silhouette);
    c.drawOval(Rect.fromCenter(center: m.translate(0, rm * .78), width: rm * 1.5, height: rm * 1.1), silhouette);
    c.restore();
    // Valeur et mention.
    final x = r.left + largeur * .62;
    texte(c, valeur, Offset(x, -hauteur * .16), hauteur * .27, fonce);
    texte(c, 'FRANCS CFA', Offset(x, hauteur * .12), hauteur * .11, fonce.withValues(alpha: .85), poids: FontWeight.w700, espacement: .6);
    texte(c, valeur, Offset(r.left + largeur * .14, r.top + hauteur * .17), hauteur * .11, fonce.withValues(alpha: .8));
    c.restore();
  }

  /// Pièce en francs CFA vue de face : dorée (100) ou argentée (500), tranche, grènetis, valeur.
  void pieceCfa(Canvas c, Offset o, double r, String valeur, {bool argent = false}) {
    final couleurs = argent
        ? const [Color(0xFFF7F8FA), Color(0xFFC9CED6), Color(0xFF9097A3)]
        : const [Color(0xFFFCE38A), Color(0xFFE2AE2E), Color(0xFFB07A12)];
    c.drawCircle(o.translate(0, r * .14), r, Paint()..color = couleurs[2]);
    final disque = Rect.fromCircle(center: o, radius: r);
    c.drawCircle(o, r, Paint()..shader = LinearGradient(begin: Alignment.topLeft, end: Alignment.bottomRight, colors: couleurs).createShader(disque));
    c.drawCircle(o, r * .8, Paint()
      ..color = couleurs[2].withValues(alpha: .7)
      ..style = PaintingStyle.stroke
      ..strokeWidth = 1.2);
    final grain = Paint()..color = Colors.white.withValues(alpha: .6);
    for (var i = 0; i < 24; i++) {
      final a = i * math.pi / 12;
      c.drawCircle(o + Offset(math.cos(a), math.sin(a)) * (r * .9), r * .035, grain);
    }
    final encre = Color.lerp(couleurs[2], Colors.black, .35)!;
    texte(c, valeur, o.translate(0, -r * .1), r * .62, encre);
    texte(c, 'F CFA', o.translate(0, r * .42), r * .22, encre, poids: FontWeight.w700);
    // Reflet.
    c.drawArc(Rect.fromCircle(center: o, radius: r * .66), 3.6, 1.1, false, Paint()
      ..color = Colors.white.withValues(alpha: .6)
      ..style = PaintingStyle.stroke
      ..strokeWidth = r * .08
      ..strokeCap = StrokeCap.round);
  }

  /// Pile de pièces vues de biais, posée au sol ([o] : centre du bas de la pile).
  void pileCfa(Canvas c, Offset o, double r, int nombre, {bool argent = false}) {
    final couleurs = argent
        ? const [Color(0xFFEEF0F3), Color(0xFFB8BEC8), Color(0xFF8A919D)]
        : const [Color(0xFFFBE08A), Color(0xFFDDA52A), Color(0xFFA9740F)];
    const epaisseur = 7.0;
    for (var i = 0; i < nombre; i++) {
      final centre = o.translate(i.isEven ? 0 : 2.5, -i * epaisseur);
      final face = Rect.fromCenter(center: centre, width: r * 2, height: r * .72);
      // Tranche.
      c.drawRect(Rect.fromLTRB(face.left, centre.dy, face.right, centre.dy + epaisseur), Paint()..color = couleurs[2]);
      c.drawOval(face.shift(const Offset(0, epaisseur)), Paint()..color = couleurs[2]);
      // Face.
      c.drawOval(face, Paint()..shader = LinearGradient(colors: [couleurs[0], couleurs[1]]).createShader(face));
      c.drawOval(face.deflate(r * .16), Paint()
        ..color = couleurs[2].withValues(alpha: .55)
        ..style = PaintingStyle.stroke
        ..strokeWidth = 1);
    }
  }

  Paint degrade(Rect r, {List<Color> couleurs = const [Color(0xFF7FA8F7), AppColors.blue]}) =>
      Paint()..shader = LinearGradient(begin: Alignment.topLeft, end: Alignment.bottomRight, colors: couleurs).createShader(r);

  @override
  bool shouldRepaint(covariant _Scene ancien) => false;
}

/// Épargne : une tirelire entourée de billets et de pièces en francs CFA. En boucle, une pièce de
/// 100 F puis un billet de 10 000 F entrent dans la fente.
class _Tirelire extends _Scene {
  _Tirelire(super.t);

  static const _vert = Color(0xFF2E8B57);
  static const _orange = Color(0xFFD9822B);
  static const _violet = Color(0xFF5B4DB8);

  @override
  void paint(Canvas c, Size s) {
    fond(c, s);
    feuille(c, Offset(s.width * .86, s.height * .5), -2.3, 64, _bleuPale, nervure: Colors.white);
    etincelle(c, Offset(s.width * .1, s.height * .3), 7, 0);
    etincelle(c, Offset(s.width * .9, s.height * .2), 6, .4);
    etincelle(c, Offset(s.width * .62, s.height * .08), 5, .7);

    final flotte = onde() * 3;
    final corps = Rect.fromCenter(center: Offset(s.width * .55, s.height * .6 + flotte), width: 158, height: 116);
    const bleuPatte = Color(0xFF3E6FD8);
    const bleuOreille = Color(0xFF4A7BE0);

    // Pattes (celles du fond plus foncées).
    for (final (x, couleur) in [(-46.0, const Color(0xFF2F5CC0)), (40.0, const Color(0xFF2F5CC0)), (-24.0, bleuPatte), (56.0, bleuPatte)]) {
      c.drawRRect(RRect.fromRectAndRadius(Rect.fromLTWH(corps.center.dx + x - 9, corps.bottom - 20, 19, 34), const Radius.circular(7)), Paint()..color = couleur);
    }
    // Queue en tire-bouchon.
    c.drawPath(
      Path()
        ..moveTo(corps.left + 6, corps.center.dy - 6)
        ..cubicTo(corps.left - 14, corps.center.dy - 12, corps.left - 16, corps.center.dy - 32, corps.left - 4, corps.center.dy - 30)
        ..cubicTo(corps.left + 6, corps.center.dy - 28, corps.left + 2, corps.center.dy - 14, corps.left - 10, corps.center.dy - 16),
      Paint()
        ..color = bleuOreille
        ..style = PaintingStyle.stroke
        ..strokeWidth = 4
        ..strokeCap = StrokeCap.round,
    );
    // Éventail (devant la queue, derrière le corps) de billets posés derrière la tirelire, à gauche.
    billetCfa(c, Offset(s.width * .2, s.height * .62), -.62, '5 000', _vert);
    billetCfa(c, Offset(s.width * .17, s.height * .74), -.3, '2 000', _orange);

    // Oreille du fond.
    c.drawPath(_oreille(Offset(corps.right - 64, corps.top + 14)), Paint()..color = const Color(0xFF3463C9));
    // Corps.
    c.drawOval(corps, degrade(corps));
    // Oreille de devant, avec son intérieur.
    final o = Offset(corps.right - 44, corps.top + 16);
    c.drawPath(_oreille(o), Paint()..color = bleuOreille);
    c.drawPath(_oreille(o, .55), Paint()..color = const Color(0xFF8DB0F7));
    // Groin.
    final groin = Rect.fromCenter(center: Offset(corps.right + 2, corps.center.dy + 8), width: 30, height: 38);
    c.drawOval(groin, Paint()..color = const Color(0xFF6E9BF2));
    c.drawOval(groin.deflate(1), Paint()
      ..color = const Color(0xFF3E6FD8)
      ..style = PaintingStyle.stroke
      ..strokeWidth = 2);
    final narine = Paint()..color = AppColors.navy.withValues(alpha: .55);
    c.drawOval(Rect.fromCenter(center: groin.center.translate(-1, -7), width: 6, height: 9), narine);
    c.drawOval(Rect.fromCenter(center: groin.center.translate(-1, 7), width: 6, height: 9), narine);
    // Œil, avec un point de lumière, et joue rosée.
    final oeil = Offset(corps.right - 34, corps.center.dy - 14);
    c.drawOval(Rect.fromCenter(center: oeil, width: 9, height: 11), Paint()..color = AppColors.navy);
    c.drawCircle(oeil.translate(1.6, -2), 1.8, Paint()..color = Colors.white);
    c.drawCircle(Offset(corps.right - 26, corps.center.dy + 14), 9, Paint()..color = const Color(0xFFF7A8C4).withValues(alpha: .55));
    // Reflet sur le dos.
    c.drawArc(Rect.fromCenter(center: corps.center.translate(-24, -16), width: 96, height: 62), 3.55, .9, false, Paint()
      ..color = Colors.white.withValues(alpha: .4)
      ..style = PaintingStyle.stroke
      ..strokeWidth = 5
      ..strokeCap = StrokeCap.round);
    // Fente.
    final fente = Offset(corps.center.dx - 4, corps.top + 7);
    c.drawRRect(RRect.fromRectAndRadius(Rect.fromCenter(center: fente, width: 46, height: 8), const Radius.circular(4)), Paint()..color = AppColors.navy);

    // Pile de pièces devant, à droite, et une pièce de 500 F posée contre elle.
    pileCfa(c, Offset(s.width * .86, s.height * .9), 19, 4);
    pieceCfa(c, Offset(s.width * .74, s.height * .87), 15, '500', argent: true);

    // Ce qui entre dans la fente : une pièce (première moitié du tour), puis un billet (seconde).
    c.save();
    c.clipRect(Rect.fromLTRB(0, 0, s.width, fente.dy));
    if (t.value < .5) {
      final chute = Curves.easeIn.transform((t.value / .42).clamp(0.0, 1.0));
      pieceCfa(c, Offset(fente.dx, fente.dy - 72 + 74 * chute), 20, '100');
      c.restore();
      traits(c, Offset(fente.dx, fente.dy - 124 + 12 * chute));
    } else {
      final entree = Curves.easeInOut.transform(((t.value - .5) / .42).clamp(0.0, 1.0));
      billetCfa(c, Offset(fente.dx, fente.dy - 56 + 102 * entree), math.pi / 2 + .06 * (1 - entree), '10 000', _violet, largeur: 86, hauteur: 40);
      c.restore();
      traits(c, Offset(fente.dx, fente.dy - 118 + 12 * entree));
    }
  }

  /// Oreille arrondie posée en [base] ; [echelle] < 1 pour son intérieur.
  Path _oreille(Offset base, [double echelle = 1]) {
    final l = 15 * echelle;
    final h = 30 * echelle;
    return Path()
      ..moveTo(base.dx - l, base.dy + 4 * echelle)
      ..quadraticBezierTo(base.dx - l * .9, base.dy - h * .8, base.dx + l * .2, base.dy - h)
      ..quadraticBezierTo(base.dx + l * 1.1, base.dy - h * .6, base.dx + l, base.dy + 4 * echelle)
      ..close();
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
    billetCfa(c, Offset.zero, 0, '10 000', const Color(0xFF5B4DB8), largeur: 108, hauteur: 54);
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
