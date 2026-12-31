import 'package:flutter/material.dart';

import '../../core/app_theme.dart';
import '../../core/widgets/app_widgets.dart';
import '../../core/widgets/mouvement.dart';
import '../../models/argent.dart';
import '../../services/regles.dart';
import '../../core/app_icones.dart';

/// Icône de chaque catégorie de coffre.
IconData iconeCoffre(String categorie) => switch (categorie) {
  'MAISON' => AppIcones.accueil,
  'ETUDES' => AppIcones.etudes,
  'VEHICULE' => AppIcones.voiture,
  'VOYAGE' => AppIcones.voyage,
  'URGENCE' => AppIcones.garantie,
  'COMMERCE' => AppIcones.agence,
  'FETE' => AppIcones.fete,
  _ => AppIcones.coffre,
};

/// Couleur de chaque catégorie : reconnaître un coffre d'un coup d'œil.
/// Toutes assez foncées pour une icône lisible sur leur fond clair.
Color couleurCoffre(String categorie) => switch (categorie) {
  'MAISON' => AppColors.blue,
  'ETUDES' => const Color(0xFF6A3FD0),
  'VEHICULE' => const Color(0xFF00796B),
  'VOYAGE' => const Color(0xFFB85C00),
  'URGENCE' => const Color(0xFFC62828),
  'COMMERCE' => AppColors.green,
  'FETE' => const Color(0xFFAD1457),
  _ => AppColors.navy,
};

/// Couleur de la réussite (objectif atteint).
const vertReussite = Color(0xFF14743F);

/// État du coffre en quelques mots : bloqué jusqu'à une date, libre, déblocage en cours.
String etatCoffre(CoffreClient k) {
  if (k.demande != null) return 'Déblocage en cours · disponible le ${jourLisible(k.demande!.disponibleLe)}';
  if (k.bloque && !k.libre) return 'Bloqué jusqu’au ${jourLisible(k.dateCible!)}';
  if (k.dateCible != null) return 'Échéance : ${jourLisible(k.dateCible!)}';
  return 'Libre : retirable à tout moment';
}

/// Pastille de la catégorie (icône sur fond teinté).
class PastilleCoffre extends StatelessWidget {
  final String categorie;
  final double taille;
  const PastilleCoffre({super.key, required this.categorie, this.taille = 44});

  @override
  Widget build(BuildContext context) => TuileIcone(icone: iconeCoffre(categorie), couleur: couleurCoffre(categorie), taille: taille);
}

/// Barre de progression vers l'objectif (se remplit à l'affichage).
class BarreObjectif extends StatelessWidget {
  final double valeur;
  final Color couleur;
  final Color fond;
  const BarreObjectif({super.key, required this.valeur, required this.couleur, this.fond = AppColors.line});

  @override
  Widget build(BuildContext context) => BarreProgression(valeur: valeur, couleur: couleur, fond: fond);
}

/// Dégradé « carte bancaire » de chaque catégorie, du plus foncé (à gauche, sous le texte) au plus clair.
List<Color> degradeCoffre(String categorie) => switch (categorie) {
  'MAISON' => const [Color(0xFF173A86), Color(0xFF2A5FCF), Color(0xFF4F86F7)],
  'ETUDES' => const [Color(0xFF4A2399), Color(0xFF6A3FD0), Color(0xFF9670F0)],
  'VEHICULE' => const [Color(0xFF00544A), Color(0xFF00796B), Color(0xFF2E9E8F)],
  'VOYAGE' => const [Color(0xFFC2471B), Color(0xFFE06A26), Color(0xFFF29A3C)],
  'URGENCE' => const [Color(0xFF0A0A0D), Color(0xFF1E1F24), Color(0xFF3B3D45)],
  'COMMERCE' => const [Color(0xFF0B5A2B), Color(0xFF14743F), Color(0xFF2E9A4A)],
  'FETE' => const [Color(0xFFA8327E), Color(0xFFCC4D8C), Color(0xFFEE6B7E)],
  _ => const [Color(0xFF1F2B3A), Color(0xFF34455A), Color(0xFF4E6177)],
};

/// Coffre résumé, présenté comme une carte bancaire NTÊMO Fin : catégorie, nom,
/// montant épargné, progression vers l'objectif et échéance.
class CoffreCarte extends StatelessWidget {
  final CoffreClient coffre;
  final VoidCallback? onTap;
  const CoffreCarte({super.key, required this.coffre, this.onTap});

  @override
  Widget build(BuildContext context) => Padding(
    padding: const EdgeInsets.only(bottom: AppSpace.l),
    child: Semantics(
      button: onTap != null,
      label: annonceCoffre(coffre),
      onTap: onTap,
      excludeSemantics: true,
      child: Pression(
        onTap: onTap,
        child: GestureDetector(onTap: onTap, child: CarteCoffre(coffre: coffre)),
      ),
    ),
  );
}

/// La carte elle-même, aux proportions d'une carte bancaire (au moins).
/// [grand] : en-tête de la page du coffre, avec l'état écrit en entier.
class CarteCoffre extends StatefulWidget {
  final CoffreClient coffre;
  final bool grand;
  const CarteCoffre({super.key, required this.coffre, this.grand = false});

  @override
  State<CarteCoffre> createState() => _CarteCoffreState();
}

class _CarteCoffreState extends State<CarteCoffre> with SingleTickerProviderStateMixin {
  /// Reflet qui traverse la carte une fois, à son arrivée.
  late final AnimationController _reflet = AnimationController(vsync: this, duration: const Duration(milliseconds: 1650));

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    if (!Mouvement.reduit(context) && !_reflet.isAnimating && _reflet.value == 0) {
      _reflet.forward();
    }
  }

  @override
  void dispose() {
    _reflet.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final k = widget.coffre;
    final p = k.progression;
    final couleurs = degradeCoffre(k.categorie);
    final bloque = k.bloque && !k.libre;
    final categorie = categoriesCoffre[k.categorie] ?? k.categorie;
    const blanc70 = Color(0xD9FFFFFF);
    final rayon = BorderRadius.circular(22);

    final echeance = k.demande != null
        ? ('Déblocage', jourLisible(k.demande!.disponibleLe))
        : k.dateCible != null
            ? (bloque ? 'Bloqué jusqu’au' : 'Échéance', jourLisible(k.dateCible!))
            : ('Retrait', 'Libre');

    return LayoutBuilder(builder: (context, c) {
      final largeur = c.maxWidth.isFinite ? c.maxWidth : 340.0;
      // Proportions d'une carte bancaire, sans dépasser la hauteur d'une grande carte sur tablette.
      final hauteur = (largeur / 1.586).clamp(0.0, 230.0);
      return Container(
        constraints: BoxConstraints(minHeight: hauteur),
        decoration: BoxDecoration(
          borderRadius: rayon,
          gradient: LinearGradient(begin: Alignment.centerLeft, end: Alignment.centerRight, colors: couleurs),
          boxShadow: [BoxShadow(color: couleurs[1].withValues(alpha: .32), blurRadius: 22, offset: const Offset(0, 10))],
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
              padding: const EdgeInsets.fromLTRB(20, 18, 20, 18),
              child: ConstrainedBox(
                constraints: BoxConstraints(minHeight: hauteur - 36),
                child: Column(
                  mainAxisAlignment: MainAxisAlignment.spaceBetween,
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Row(children: [
                      Container(
                        width: 36,
                        height: 36,
                        decoration: BoxDecoration(color: Colors.white.withValues(alpha: .18), shape: BoxShape.circle),
                        child: Icon(iconeCoffre(k.categorie), color: Colors.white, size: 19),
                      ),
                      const SizedBox(width: 10),
                      Expanded(
                        child: Text(
                          // Pas deux fois le même mot : « Maison » nommé « Maison ».
                          categorie == k.nom.trim() ? '' : categorie,
                          maxLines: 1,
                          overflow: TextOverflow.ellipsis,
                          style: const TextStyle(color: blanc70, fontSize: 12, fontWeight: FontWeight.w600),
                        ),
                      ),
                      const SizedBox(width: 8),
                      const _MarqueCarte(),
                    ]),
                    const SizedBox(height: 18),
                    Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                      FittedBox(
                        fit: BoxFit.scaleDown,
                        alignment: Alignment.centerLeft,
                        child: MontantAnime(valeur: k.solde, style: AppTexte.montant(widget.grand ? 32 : 26, couleur: Colors.white)),
                      ),
                      if (k.objectif != null)
                        Text('épargnés sur ${fcfa(k.objectif!)}', style: const TextStyle(color: blanc70, fontSize: 12)),
                      if (p != null) ...[
                        const SizedBox(height: 10),
                        Row(children: [
                          Expanded(child: BarreObjectif(valeur: p, couleur: Colors.white, fond: Colors.white24)),
                          const SizedBox(width: 10),
                          if (k.objectifAtteint)
                            const _PuceReussite()
                          else
                            Text('${(p * 100).floor()} %', style: const TextStyle(color: Colors.white, fontSize: 12, fontWeight: FontWeight.w800)),
                        ]),
                      ],
                    ]),
                    const SizedBox(height: 16),
                    Row(crossAxisAlignment: CrossAxisAlignment.end, children: [
                      Expanded(
                        child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                          Text(
                            k.nom,
                            maxLines: 1,
                            overflow: TextOverflow.ellipsis,
                            style: const TextStyle(color: Colors.white, fontSize: 16, fontWeight: FontWeight.w600, letterSpacing: .3),
                          ),
                          if (widget.grand) ...[
                            const SizedBox(height: 2),
                            Text(etatCoffre(k), style: const TextStyle(color: blanc70, fontSize: 12)),
                          ],
                        ]),
                      ),
                      const SizedBox(width: 12),
                      Column(crossAxisAlignment: CrossAxisAlignment.end, children: [
                        Text(echeance.$1, style: const TextStyle(color: blanc70, fontSize: 10, fontWeight: FontWeight.w500)),
                        Row(mainAxisSize: MainAxisSize.min, children: [
                          if (k.demande != null)
                            const Padding(padding: EdgeInsets.only(right: 4), child: Icon(AppIcones.enAttente, size: 14, color: Colors.white))
                          else if (bloque)
                            const Padding(padding: EdgeInsets.only(right: 4), child: Icon(AppIcones.cadenasPlein, size: 14, color: Colors.white)),
                          Text(echeance.$2, style: AppTexte.montant(15, couleur: Colors.white)),
                        ]),
                      ]),
                    ]),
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

/// La marque à la place du réseau de paiement.
class _MarqueCarte extends StatelessWidget {
  const _MarqueCarte();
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

class _PuceReussite extends StatelessWidget {
  const _PuceReussite();
  @override
  Widget build(BuildContext context) => Container(
    padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 3),
    decoration: BoxDecoration(color: Colors.white, borderRadius: BorderRadius.circular(20)),
    child: const Row(mainAxisSize: MainAxisSize.min, children: [
      Icon(AppIcones.succesPlein, size: 12, color: vertReussite),
      SizedBox(width: 4),
      Text('Objectif atteint', style: TextStyle(color: vertReussite, fontSize: 11, fontWeight: FontWeight.w800)),
    ]),
  );
}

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

/// Ce que le lecteur d'écran annonce pour la carte entière.
String annonceCoffre(CoffreClient k) => [
  'Coffre ${k.nom}',
  fcfa(k.solde),
  if (k.objectif != null) 'objectif ${fcfa(k.objectif!)}, atteint à ${((k.progression ?? 0) * 100).floor()} %',
  etatCoffre(k),
].join(', ');
