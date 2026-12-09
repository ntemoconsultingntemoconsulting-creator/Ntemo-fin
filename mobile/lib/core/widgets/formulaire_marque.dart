import 'dart:math' as math;

import 'package:flutter/material.dart';

import 'marque.dart';

/// Les écrans de connexion et d'inscription, dans le style des pages d'accueil : fond blanc, courbes
/// bleu et vert en haut, titre bleu avec un mot en vert, champs arrondis, boutons « pilule ».

const _encre = Color(0xFF17243A);
const _fondChamp = Color(0xFFF3F5FA);
const _rouge = Color(0xFFB3261E);

/// Page de formulaire : retour, titre (avec [motCle] en vert), sous-titre, puis le contenu qui défile.
class PageMarque extends StatelessWidget {
  final String titre;
  final String motCle;
  final String? sousTitre;
  final VoidCallback? onRetour;

  /// Action en haut à droite (« Annuler »…).
  final Widget? action;

  /// Sous le titre, avant le contenu (barre d'étapes…).
  final Widget? entete;
  final List<Widget> enfants;

  /// Défilement de la page (remis en haut à chaque étape).
  final ScrollController? defilement;
  const PageMarque({
    super.key,
    required this.titre,
    this.motCle = '',
    this.sousTitre,
    this.onRetour,
    this.action,
    this.entete,
    required this.enfants,
    this.defilement,
  });

  @override
  Widget build(BuildContext context) => Scaffold(
    backgroundColor: Marque.fond,
    body: Stack(
      children: [
        const Positioned.fill(child: CourbesMarque(basDroite: false)),
        SafeArea(
          child: ListView(
            controller: defilement,
            padding: const EdgeInsets.fromLTRB(24, 8, 24, 28),
            children: [
              SizedBox(
                height: 48,
                child: Row(
                  children: [
                    if (onRetour != null) BoutonRetour(onPressed: onRetour!),
                    const Spacer(),
                    ?action,
                  ],
                ),
              ),
              const SizedBox(height: 28),
              Text.rich(
                TextSpan(
                  children: [
                    TextSpan(text: titre),
                    if (motCle.isNotEmpty)
                      TextSpan(
                        text: motCle,
                        style: const TextStyle(color: Marque.vertTexte),
                      ),
                  ],
                ),
                style: const TextStyle(
                  fontSize: 28,
                  fontWeight: FontWeight.w800,
                  color: Marque.bleuTitre,
                  height: 1.15,
                  letterSpacing: -0.4,
                ),
              ),
              if (sousTitre != null) ...[
                const SizedBox(height: 8),
                Text(sousTitre!, style: const TextStyle(fontSize: 15, color: Marque.texte, height: 1.4)),
              ],
              if (entete != null) ...[const SizedBox(height: 18), entete!],
              const SizedBox(height: 24),
              ...enfants,
            ],
          ),
        ),
      ],
    ),
  );
}

/// Bouton retour rond, discret.
class BoutonRetour extends StatelessWidget {
  final VoidCallback? onPressed;
  const BoutonRetour({super.key, required this.onPressed});
  @override
  Widget build(BuildContext context) => IconButton(
    tooltip: 'Retour',
    onPressed: onPressed,
    style: IconButton.styleFrom(
      backgroundColor: Colors.white,
      side: const BorderSide(color: Color(0xFFE3E7EF)),
      fixedSize: const Size(44, 44),
    ),
    icon: const Icon(Icons.arrow_back, color: Marque.bleuTitre, size: 22),
  );
}

/// Apparence des champs : fond gris très clair, coins arrondis, bord bleu quand le champ est actif.
InputDecoration decorationMarque({String? indication, IconData? icone, Widget? suffixe}) {
  OutlineInputBorder bord(Color couleur, [double epaisseur = 1.6]) => OutlineInputBorder(
    borderRadius: BorderRadius.circular(16),
    borderSide: couleur == Colors.transparent ? BorderSide.none : BorderSide(color: couleur, width: epaisseur),
  );
  return InputDecoration(
    hintText: indication,
    hintStyle: const TextStyle(color: Color(0xFF9AA3B2)),
    counterText: '',
    filled: true,
    fillColor: _fondChamp,
    prefixIcon: icone == null ? null : Icon(icone, color: Marque.texte, size: 21),
    suffixIcon: suffixe,
    contentPadding: const EdgeInsets.symmetric(horizontal: 16, vertical: 17),
    border: bord(Colors.transparent),
    enabledBorder: bord(Colors.transparent),
    focusedBorder: bord(Marque.bleu),
    errorBorder: bord(_rouge, 1.2),
    focusedErrorBorder: bord(_rouge),
    errorStyle: const TextStyle(fontSize: 12, color: _rouge),
  );
}

/// Faux champ qui ouvre un sélecteur (date de naissance).
class ChampTouche extends StatelessWidget {
  final IconData icone;
  final String texte;
  final bool vide;
  final VoidCallback onTap;
  const ChampTouche({super.key, required this.icone, required this.texte, required this.vide, required this.onTap});
  @override
  Widget build(BuildContext context) => Semantics(
    button: true,
    child: Material(
      color: _fondChamp,
      borderRadius: BorderRadius.circular(16),
      child: InkWell(
        borderRadius: BorderRadius.circular(16),
        onTap: onTap,
        child: Padding(
          padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 16),
          child: Row(
            children: [
              Icon(icone, color: Marque.texte, size: 21),
              const SizedBox(width: 12),
              Expanded(
                child: Text(texte, style: TextStyle(fontSize: 16, color: vide ? const Color(0xFF9AA3B2) : _encre)),
              ),
              const Icon(Icons.calendar_month_outlined, color: Marque.bleu, size: 21),
            ],
          ),
        ),
      ),
    ),
  );
}

/// Libellé au-dessus d'un champ.
class LibelleMarque extends StatelessWidget {
  final String texte;
  const LibelleMarque(this.texte, {super.key});
  @override
  Widget build(BuildContext context) => Padding(
    padding: const EdgeInsets.only(bottom: 8),
    child: Text(
      texte,
      style: const TextStyle(fontSize: 14, fontWeight: FontWeight.w600, color: _encre),
    ),
  );
}

/// Champ de texte avec son libellé. Libellé et champ fusionnés : le lecteur d'écran annonce le champ
/// par son nom.
class ChampMarque extends StatelessWidget {
  final String libelle;
  final TextEditingController controller;
  final String? indication;
  final IconData? icone;
  final TextInputType type;
  final TextCapitalization majuscules;
  final String? Function(String?)? validator;
  final int? longueurMax;
  final Iterable<String>? autofillHints;
  final String? aide;
  const ChampMarque(
    this.libelle, {
    super.key,
    required this.controller,
    this.indication,
    this.icone,
    this.type = TextInputType.text,
    this.majuscules = TextCapitalization.none,
    this.validator,
    this.longueurMax,
    this.autofillHints,
    this.aide,
  });

  @override
  Widget build(BuildContext context) => Padding(
    padding: const EdgeInsets.only(bottom: 16),
    child: Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        MergeSemantics(
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              LibelleMarque(libelle),
              TextFormField(
                controller: controller,
                keyboardType: type,
                textCapitalization: majuscules,
                validator: validator,
                maxLength: longueurMax,
                autofillHints: autofillHints,
                style: const TextStyle(fontSize: 16, color: _encre),
                decoration: decorationMarque(indication: indication, icone: icone),
              ),
            ],
          ),
        ),
        if (aide != null) AideMarque(aide!),
      ],
    ),
  );
}

/// Petite phrase d'explication sous un champ.
class AideMarque extends StatelessWidget {
  final String texte;
  const AideMarque(this.texte, {super.key});
  @override
  Widget build(BuildContext context) => Padding(
    padding: const EdgeInsets.only(top: 6, left: 4),
    child: Text(texte, style: const TextStyle(fontSize: 12.5, color: Marque.texte, height: 1.35)),
  );
}

/// Bouton principal : bleu, en pilule, avec une flèche. Pendant l'envoi, il affiche [enCours].
class BoutonMarque extends StatelessWidget {
  final String libelle;
  final VoidCallback? onPressed;
  final bool occupe;
  const BoutonMarque(this.libelle, {super.key, required this.onPressed, this.occupe = false});

  @override
  Widget build(BuildContext context) => SizedBox(
    width: double.infinity,
    height: 56,
    child: FilledButton(
      onPressed: occupe ? null : onPressed,
      style: FilledButton.styleFrom(
        backgroundColor: Marque.bleu,
        foregroundColor: Colors.white,
        disabledBackgroundColor: Marque.bleu.withValues(alpha: 0.55),
        disabledForegroundColor: Colors.white,
        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(28)),
      ),
      child: Stack(
        alignment: Alignment.center,
        children: [
          Text(libelle, style: const TextStyle(fontSize: 17, fontWeight: FontWeight.w700)),
          Align(
            alignment: Alignment.centerRight,
            child: occupe
                ? const SizedBox(width: 22, height: 22, child: CircularProgressIndicator(strokeWidth: 2.5, color: Colors.white))
                : const Icon(Icons.arrow_forward, size: 24),
          ),
        ],
      ),
    ),
  );
}

/// « Continuer avec Google », en pilule blanche.
class BoutonGoogle extends StatelessWidget {
  final VoidCallback? onPressed;
  const BoutonGoogle({super.key, required this.onPressed});

  @override
  Widget build(BuildContext context) => SizedBox(
    width: double.infinity,
    height: 56,
    child: OutlinedButton(
      style: OutlinedButton.styleFrom(
        foregroundColor: _encre,
        backgroundColor: Colors.white,
        side: const BorderSide(color: Color(0xFFD5DBE6)),
        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(28)),
      ),
      onPressed: onPressed,
      child: const Row(
        mainAxisAlignment: MainAxisAlignment.center,
        children: [
          _LogoGoogle(),
          SizedBox(width: 12),
          Flexible(
            child: Text(
              'Continuer avec Google',
              overflow: TextOverflow.ellipsis,
              style: TextStyle(fontSize: 16, fontWeight: FontWeight.w600),
            ),
          ),
        ],
      ),
    ),
  );
}

/// Le logo « G » de Google (ses formes et ses quatre couleurs officielles), dessiné pour rester net
/// à toutes les tailles, sans image ni dépendance.
class _LogoGoogle extends StatelessWidget {
  const _LogoGoogle();
  @override
  Widget build(BuildContext context) => const ExcludeSemantics(
    child: CustomPaint(size: Size.square(22), painter: _PeintreGoogle()),
  );
}

class _PeintreGoogle extends CustomPainter {
  const _PeintreGoogle();

  static const _bleu = Color(0xFF4285F4);
  static const _vert = Color(0xFF34A853);
  static const _jaune = Color(0xFFFBBC05);
  static const _rouge = Color(0xFFEA4335);

  @override
  void paint(Canvas canvas, Size s) {
    final c = s.width;
    final epaisseur = c * 0.2;
    final rayon = (c - epaisseur) / 2;
    final centre = Offset(c / 2, c / 2);
    final cercle = Rect.fromCircle(center: centre, radius: rayon);
    double rad(double degres) => degres * math.pi / 180;
    void arc(double debut, double fin, Color couleur) => canvas.drawArc(
      cercle,
      rad(debut),
      rad(fin - debut),
      false,
      Paint()
        ..color = couleur
        ..style = PaintingStyle.stroke
        ..strokeWidth = epaisseur,
    );
    // Angles en degrés, 0 à droite, sens des aiguilles d'une montre ; l'ouverture est en haut à droite.
    arc(-140, -38, _rouge);
    arc(147, 220, _jaune);
    arc(42, 148, _vert);
    arc(-1, 43, _bleu);
    // La barre horizontale du G, du centre jusqu'au bord droit.
    canvas.drawRect(Rect.fromLTRB(c / 2, c / 2 - epaisseur / 2, c, c / 2 + epaisseur / 2), Paint()..color = _bleu);
  }

  @override
  bool shouldRepaint(covariant CustomPainter oldDelegate) => false;
}

/// Trait horizontal avec un mot au milieu (« ou »).
class SeparateurMarque extends StatelessWidget {
  final String texte;
  const SeparateurMarque(this.texte, {super.key});
  @override
  Widget build(BuildContext context) => Padding(
    padding: const EdgeInsets.symmetric(vertical: 20),
    child: Row(
      children: [
        const Expanded(child: Divider(color: Color(0xFFE3E7EF))),
        Padding(
          padding: const EdgeInsets.symmetric(horizontal: 14),
          child: Text(texte, style: const TextStyle(color: Marque.texte, fontSize: 13)),
        ),
        const Expanded(child: Divider(color: Color(0xFFE3E7EF))),
      ],
    ),
  );
}

/// Lien en bas d'écran : « [question] [action] », l'action en bleu gras.
class LienMarque extends StatelessWidget {
  final String question;
  final String action;
  final VoidCallback? onPressed;
  const LienMarque({super.key, required this.question, required this.action, required this.onPressed});
  @override
  Widget build(BuildContext context) => Center(
    child: TextButton(
      onPressed: onPressed,
      style: TextButton.styleFrom(minimumSize: const Size(0, 48)),
      child: Text.rich(
        TextSpan(
          children: [
            TextSpan(
              text: '$question ',
              style: const TextStyle(color: Marque.texte, fontWeight: FontWeight.w400),
            ),
            TextSpan(
              text: action,
              style: const TextStyle(color: Marque.bleu, fontWeight: FontWeight.w700),
            ),
          ],
        ),
        style: const TextStyle(fontSize: 15),
      ),
    ),
  );
}

/// Barre d'étapes : « Étape 1 sur 3 · Votre compte », puis des segments.
class EtapesMarque extends StatelessWidget {
  final int etape;
  final List<String> noms;
  const EtapesMarque({super.key, required this.etape, required this.noms});
  @override
  Widget build(BuildContext context) => Column(
    crossAxisAlignment: CrossAxisAlignment.start,
    children: [
      Text.rich(
        TextSpan(
          children: [
            TextSpan(
              text: 'Étape ${etape + 1} sur ${noms.length}',
              style: const TextStyle(color: Marque.bleu, fontWeight: FontWeight.w700),
            ),
            TextSpan(text: ' · ${noms[etape]}'),
          ],
        ),
        style: const TextStyle(fontSize: 13.5, color: Marque.texte),
      ),
      const SizedBox(height: 10),
      ExcludeSemantics(
        child: Row(
          children: [
            for (var i = 0; i < noms.length; i++)
              Expanded(
                child: AnimatedContainer(
                  duration: const Duration(milliseconds: 300),
                  height: 6,
                  margin: EdgeInsets.only(right: i < noms.length - 1 ? 6 : 0),
                  decoration: BoxDecoration(
                    color: i < etape ? Marque.vert : (i == etape ? Marque.bleu : const Color(0xFFE3E7EF)),
                    borderRadius: BorderRadius.circular(3),
                  ),
                ),
              ),
          ],
        ),
      ),
    ],
  );
}

/// Bandeau d'erreur sous un formulaire.
class ErreurMarque extends StatelessWidget {
  final String? message;
  const ErreurMarque(this.message, {super.key});
  @override
  Widget build(BuildContext context) => message == null
      ? const SizedBox.shrink()
      : Container(
          width: double.infinity,
          margin: const EdgeInsets.only(bottom: 14),
          padding: const EdgeInsets.all(14),
          decoration: BoxDecoration(color: const Color(0xFFFDECEC), borderRadius: BorderRadius.circular(16)),
          child: Row(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              const Icon(Icons.error_outline, color: _rouge, size: 20),
              const SizedBox(width: 10),
              Expanded(
                child: Text(message!, style: const TextStyle(color: Color(0xFF8C1D18), fontSize: 13.5, height: 1.35)),
              ),
            ],
          ),
        );
}
