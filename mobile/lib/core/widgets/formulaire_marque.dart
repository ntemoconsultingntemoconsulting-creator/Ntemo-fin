import 'dart:math' as math;

import 'package:flutter/material.dart';
import 'package:flutter/services.dart';

import 'marque.dart';
import 'mouvement.dart';
import 'app_widgets.dart' show vGap;
import '../app_icones.dart';
import '../app_theme.dart';
import '../preferences_app.dart';

const _rouge = AppColors.rouge;

/// Structure commune des formulaires de connexion, d’inscription et de récupération.
class PageMarque extends StatelessWidget {
  final String titre;
  final String? sousTitre;
  final VoidCallback? onRetour;

  /// Action en haut à droite (« Annuler »…).
  final Widget? action;

  /// Sous le titre, avant le contenu (barre d'étapes…).
  final Widget? entete;
  final List<Widget> enfants;

  /// Défilement de la page (remis en haut à chaque étape).
  final ScrollController? defilement;

  /// Icône du formulaire, en petite pastille au-dessus du titre.
  final IconData? icone;

  /// Tout en bas, après le formulaire (« Déjà un compte ? Se connecter »).
  final Widget? pied;
  const PageMarque({
    super.key,
    required this.titre,
    this.sousTitre,
    this.onRetour,
    this.action,
    this.entete,
    required this.enfants,
    this.defilement,
    this.icone,
    this.pied,
  });

  List<Widget> _suite(BuildContext context) {
    final palette = Theme.of(context).colorScheme;
    return [
      Text(
        titre,
        style: AppTexte.titreEcran.copyWith(fontSize: 28, color: palette.onSurface),
      ),
      if (sousTitre != null) ...[
        vGap(AppSpace.s),
        Text(
          sousTitre!,
          style: TextStyle(fontSize: 14, height: 1.45, color: palette.onSurfaceVariant),
        ),
      ],
      if (entete != null) ...[vGap(AppSpace.l), entete!],
      vGap(AppSpace.xl),
      ...enfants,
      if (pied != null) ...[vGap(AppSpace.m), pied!],
    ];
  }

  @override
  Widget build(BuildContext context) => AnnotatedRegion(
    value: Theme.of(context).brightness == Brightness.dark ? SystemUiOverlayStyle.light : SystemUiOverlayStyle.dark,
    child: Scaffold(
      backgroundColor: Theme.of(context).colorScheme.surface,
      body: SafeArea(
        child: Center(
          child: ConstrainedBox(
            constraints: const BoxConstraints(maxWidth: 440),
            child: ListView(
              controller: defilement,
              padding: const EdgeInsets.fromLTRB(24, 12, 24, 28),
              children: [
                if (onRetour != null || action != null)
                  Row(
                    children: [
                      if (onRetour != null) BoutonRetour(onPressed: onRetour!),
                      const Spacer(),
                      ?action,
                    ],
                  ),
                vGap(AppSpace.l),
                if (icone != null) ...[
                  _PastilleTitre(icone: icone!),
                  vGap(AppSpace.l),
                ],
                ..._suite(context),
              ],
            ),
          ),
        ),
      ),
    ),
  );
}

/// Petite pastille bleu vif au-dessus du titre d'un formulaire.
class _PastilleTitre extends StatelessWidget {
  final IconData icone;
  const _PastilleTitre({required this.icone});
  @override
  Widget build(BuildContext context) => Align(
    alignment: AlignmentDirectional.centerStart,
    child: ExcludeSemantics(
      child: Container(
        width: 48,
        height: 48,
        decoration: BoxDecoration(
          borderRadius: BorderRadius.circular(16),
          gradient: const LinearGradient(begin: Alignment.topLeft, end: Alignment.bottomRight, colors: [Color(0xFF4F86F7), AppColors.blue]),
          boxShadow: [BoxShadow(color: AppColors.blue.withValues(alpha: .25), blurRadius: 14, offset: const Offset(0, 6))],
        ),
        child: Icon(icone, color: Colors.white, size: 24),
      ),
    ),
  );
}

/// Icône de repère utilisée dans les écrans d’accès et de confirmation.
class EmblemeAcces extends StatelessWidget {
  final IconData icone;
  const EmblemeAcces({super.key, required this.icone});

  @override
  Widget build(BuildContext context) {
    final palette = Theme.of(context).colorScheme;
    return ExcludeSemantics(
      child: Container(
        width: 64,
        height: 64,
        alignment: Alignment.center,
        decoration: BoxDecoration(
          color: palette.primaryContainer,
          border: Border.all(color: palette.outlineVariant),
          borderRadius: BorderRadius.circular(22),
        ),
        child: Container(
          width: 46,
          height: 46,
          decoration: BoxDecoration(
            color: palette.surface,
            borderRadius: BorderRadius.circular(15),
          ),
          child: Icon(icone, color: palette.primary, size: 27),
        ),
      ),
    );
  }
}

/// Bouton retour rond, discret. [surFonce] : sur l'en-tête bleu (blanc translucide).
class BoutonRetour extends StatelessWidget {
  final VoidCallback? onPressed;
  final bool surFonce;
  const BoutonRetour({super.key, required this.onPressed, this.surFonce = false});
  @override
  Widget build(BuildContext context) => IconButton(
    tooltip: context.tr('Retour', 'Back'),
    onPressed: onPressed,
    style: IconButton.styleFrom(
      backgroundColor: surFonce ? Colors.white.withValues(alpha: 0.18) : Theme.of(context).colorScheme.surface,
      side: BorderSide(color: surFonce ? Colors.white.withValues(alpha: 0.35) : Theme.of(context).colorScheme.outlineVariant),
      fixedSize: const Size(44, 44),
    ),
    icon: Icon(AppIcones.retour, color: surFonce ? Colors.white : Theme.of(context).colorScheme.onSurface, size: 22),
  );
}

/// Apparence des champs : fond gris très clair, coins arrondis, bord bleu quand le champ est actif.
InputDecoration decorationMarque(BuildContext context, {String? indication, IconData? icone, Widget? suffixe, String? prefixe}) {
  OutlineInputBorder bord(Color couleur, [double epaisseur = 1.6]) => OutlineInputBorder(
    borderRadius: BorderRadius.circular(16),
    borderSide: couleur == Colors.transparent ? BorderSide.none : BorderSide(color: couleur, width: epaisseur),
  );
  final palette = Theme.of(context).colorScheme;
  return InputDecoration(
    hintText: indication,
    hintStyle: TextStyle(color: palette.onSurfaceVariant),
    counterText: '',
    filled: true,
    fillColor: palette.surfaceContainerLow,
    prefixIcon: prefixe != null
        // Visuel seulement : le libellé et l'exemple suffisent au lecteur d'écran.
        ? ExcludeSemantics(
            child: Padding(
              padding: const EdgeInsetsDirectional.only(start: 14, end: 10),
              child: Row(mainAxisSize: MainAxisSize.min, children: [
                if (icone != null) ...[Icon(icone, color: palette.onSurfaceVariant, size: 21), const SizedBox(width: 10)],
                Text(prefixe, style: TextStyle(fontSize: 16, fontWeight: FontWeight.w700, color: palette.onSurface)),
                const SizedBox(width: 10),
                Container(width: 1, height: 22, color: palette.outlineVariant),
              ]),
            ),
          )
        : icone == null
            ? null
            : Icon(icone, color: palette.onSurfaceVariant, size: 21),
    suffixIcon: suffixe,
    contentPadding: const EdgeInsets.symmetric(horizontal: 16, vertical: 17),
    border: bord(palette.outlineVariant, 1),
    enabledBorder: bord(palette.outlineVariant, 1),
    focusedBorder: bord(palette.primary),
    errorBorder: bord(palette.error, 1.2),
    focusedErrorBorder: bord(palette.error),
    errorStyle: TextStyle(fontSize: 12, color: palette.error),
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
      color: Theme.of(context).colorScheme.surfaceContainerLow,
      shape: RoundedRectangleBorder(
        borderRadius: BorderRadius.circular(16),
        side: BorderSide(color: Theme.of(context).colorScheme.outlineVariant),
      ),
      child: InkWell(
        borderRadius: BorderRadius.circular(16),
        onTap: onTap,
        child: Padding(
          padding: const EdgeInsetsDirectional.fromSTEB(14, 17, 14, 17),
          child: Row(
            children: [
              Icon(icone, color: Theme.of(context).colorScheme.onSurfaceVariant, size: 21),
              const SizedBox(width: 13),
              Expanded(
                child: Text(texte, style: TextStyle(fontSize: 16, color: vide ? Theme.of(context).colorScheme.onSurfaceVariant : Theme.of(context).colorScheme.onSurface)),
              ),
              Icon(AppIcones.calendrier, color: Theme.of(context).colorScheme.primary, size: 21),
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
      style: TextStyle(fontSize: 14, fontWeight: FontWeight.w600, color: Theme.of(context).colorScheme.onSurface),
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

  /// Écrit au début du champ, avant la saisie (indicatif du pays : « +242 »).
  final String? prefixe;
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
    this.prefixe,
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
                style: TextStyle(fontSize: 16, color: Theme.of(context).colorScheme.onSurface),
                decoration: decorationMarque(context, indication: indication, icone: icone, prefixe: prefixe),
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
    child: Text(texte, style: TextStyle(fontSize: 12.5, color: Theme.of(context).colorScheme.onSurfaceVariant, height: 1.35)),
  );
}

/// Encadré d'information à la place d'un formulaire momentanément indisponible : pastille avec
/// [icone], titre, texte, puis [action] (un bouton, facultatif).
class InfoMarque extends StatelessWidget {
  final IconData icone;
  final String titre;
  final String texte;
  final Widget? action;
  const InfoMarque({super.key, required this.icone, required this.titre, required this.texte, this.action});

  @override
  Widget build(BuildContext context) => Container(
    width: double.infinity,
    padding: const EdgeInsets.fromLTRB(20, 26, 20, 22),
    decoration: BoxDecoration(
      color: Theme.of(context).colorScheme.primaryContainer,
      borderRadius: BorderRadius.circular(22),
      border: Border.all(color: Theme.of(context).colorScheme.outlineVariant),
    ),
    child: Column(
      children: [
        Container(
          width: 64,
          height: 64,
          decoration: BoxDecoration(
            shape: BoxShape.circle,
            gradient: LinearGradient(
              begin: Alignment.topLeft,
              end: Alignment.bottomRight,
              colors: [Marque.bleu.withValues(alpha: 0.14), Marque.vert.withValues(alpha: 0.16)],
            ),
          ),
          child: Icon(icone, color: Theme.of(context).colorScheme.primary, size: 30),
        ),
        const SizedBox(height: 16),
        Text(
          titre,
          textAlign: TextAlign.center,
          style: TextStyle(fontSize: 18, fontWeight: FontWeight.w800, color: Theme.of(context).colorScheme.onSurface),
        ),
        const SizedBox(height: 8),
        Text(
          texte,
          textAlign: TextAlign.center,
          style: TextStyle(fontSize: 14, color: Theme.of(context).colorScheme.onSurfaceVariant, height: 1.45),
        ),
        if (action != null) ...[const SizedBox(height: 20), action!],
      ],
    ),
  );
}

/// Bouton principal : dégradé bleu vif, l'élément le plus visible de l'écran, en clair comme en
/// sombre. Pendant l'envoi ([occupe]), il garde sa couleur et affiche une roue.
class BoutonMarque extends StatelessWidget {
  final String libelle;
  final VoidCallback? onPressed;
  final bool occupe;
  const BoutonMarque(this.libelle, {super.key, required this.onPressed, this.occupe = false});

  /// Blanc sur ces deux bleus : contraste de 5:1 au moins.
  static const degrade = [Color(0xFF2F66D6), AppColors.blue];

  @override
  Widget build(BuildContext context) {
    final palette = Theme.of(context).colorScheme;
    final colore = onPressed != null || occupe;
    final rayon = BorderRadius.circular(16);
    return Pression(
      onTap: occupe ? null : onPressed,
      child: AnimatedContainer(
      duration: const Duration(milliseconds: 200),
      width: double.infinity,
      decoration: BoxDecoration(
        borderRadius: rayon,
        gradient: colore ? const LinearGradient(begin: Alignment.centerLeft, end: Alignment.centerRight, colors: degrade) : null,
        color: colore ? null : palette.surfaceContainerHighest,
        boxShadow: colore ? [BoxShadow(color: AppColors.blue.withValues(alpha: .28), blurRadius: 16, offset: const Offset(0, 6))] : null,
      ),
      child: FilledButton(
        onPressed: occupe || onPressed == null
            ? null
            : () {
                HapticFeedback.lightImpact();
                onPressed!();
              },
        style: FilledButton.styleFrom(
          backgroundColor: Colors.transparent,
          disabledBackgroundColor: Colors.transparent,
          shadowColor: Colors.transparent,
          foregroundColor: Colors.white,
          disabledForegroundColor: occupe ? Colors.white : palette.onSurfaceVariant,
          minimumSize: const Size(0, 54),
          shape: RoundedRectangleBorder(borderRadius: rayon),
          textStyle: const TextStyle(fontSize: 16, fontWeight: FontWeight.w700),
        ),
        child: occupe
            ? const SizedBox.square(dimension: 22, child: CircularProgressIndicator(strokeWidth: 2.5, color: Colors.white))
            : Text(libelle, textAlign: TextAlign.center),
      ),
      ),
    );
  }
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
        foregroundColor: Theme.of(context).colorScheme.onSurface,
        backgroundColor: Theme.of(context).colorScheme.surface,
        side: BorderSide(color: Theme.of(context).colorScheme.outlineVariant),
        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(AppSpace.l)),
      ),
      onPressed: onPressed,
      child: Row(
        mainAxisAlignment: MainAxisAlignment.center,
        children: [
          const _LogoGoogle(),
          const SizedBox(width: 12),
          Flexible(
            child: Text(
              context.tr('Continuer avec Google', 'Continue with Google'),
              overflow: TextOverflow.ellipsis,
              style: const TextStyle(fontSize: 16, fontWeight: FontWeight.w600),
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
        Expanded(child: Divider(color: Theme.of(context).colorScheme.outlineVariant)),
        Padding(
          padding: const EdgeInsets.symmetric(horizontal: 14),
          child: Text(texte, style: TextStyle(color: Theme.of(context).colorScheme.onSurfaceVariant, fontSize: 13)),
        ),
        Expanded(child: Divider(color: Theme.of(context).colorScheme.outlineVariant)),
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
              style: TextStyle(color: Theme.of(context).colorScheme.onSurfaceVariant, fontWeight: FontWeight.w400),
            ),
            TextSpan(
              text: action,
              style: TextStyle(color: Theme.of(context).colorScheme.primary, fontWeight: FontWeight.w700),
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
              text: context.tr('Étape ${etape + 1} sur ${noms.length}', 'Step ${etape + 1} of ${noms.length}'),
              style: TextStyle(color: Theme.of(context).colorScheme.primary, fontWeight: FontWeight.w700),
            ),
            TextSpan(text: ' · ${noms[etape]}'),
          ],
        ),
        style: TextStyle(fontSize: 13.5, color: Theme.of(context).colorScheme.onSurfaceVariant),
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
                    color: i < etape ? Theme.of(context).colorScheme.secondary : (i == etape ? Theme.of(context).colorScheme.primary : Theme.of(context).colorScheme.outlineVariant),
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
          decoration: BoxDecoration(color: Theme.of(context).colorScheme.errorContainer, borderRadius: BorderRadius.circular(16)),
          child: Row(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Icon(AppIcones.erreur, color: Theme.of(context).brightness == Brightness.dark ? Theme.of(context).colorScheme.onErrorContainer : _rouge, size: 20),
              const SizedBox(width: 10),
              Expanded(
                child: Text(message!, style: TextStyle(color: Theme.of(context).colorScheme.onErrorContainer, fontSize: 13.5, height: 1.35)),
              ),
            ],
          ),
        );
}
