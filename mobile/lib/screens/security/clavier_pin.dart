import 'dart:math' as math;

import 'package:flutter/material.dart';
import 'package:flutter/services.dart';

import '../../core/app_theme.dart';
import '../../core/preferences_app.dart';
import '../../core/widgets/app_widgets.dart';
import '../../core/widgets/hors_ligne_widgets.dart';
import '../../core/widgets/mouvement.dart';
import '../../models/securite.dart';
import '../../services/securite_locale.dart';
import '../../services/verrou.dart';
import '../../core/app_icones.dart';

/// Pavé numérique du code PIN, sans clavier du système (le code ne passe par aucune saisie
/// semi-automatique). [longueur] connue : envoi dès le dernier chiffre ; sinon 4 ou 6 chiffres
/// et un bouton « Valider ».
class ClavierPin extends StatefulWidget {
  final int? longueur;

  /// Renvoie le message d'erreur à montrer (la saisie est alors effacée), ou null.
  final Future<String?> Function(String pin) surValider;

  /// Touche en bas à gauche (empreinte), facultative.
  final Widget? toucheSupplementaire;
  final String? erreur;

  const ClavierPin({super.key, this.longueur, required this.surValider, this.toucheSupplementaire, this.erreur});

  @override
  State<ClavierPin> createState() => _ClavierPinState();
}

class _ClavierPinState extends State<ClavierPin> {
  var _saisie = '';
  var _occupe = false;
  String? _erreur;
  // Augmente à chaque erreur : relance le tremblement des points.
  var _secousses = 0;

  int get _max => widget.longueur ?? 6;

  @override
  void didUpdateWidget(ClavierPin old) {
    super.didUpdateWidget(old);
    if (old.longueur != widget.longueur) _saisie = '';
    if (widget.erreur != null && widget.erreur != old.erreur) _secousses++;
  }

  Future<void> _valider() async {
    setState(() => _occupe = true);
    final e = await widget.surValider(_saisie);
    if (!mounted) return;
    setState(() {
      _occupe = false;
      _erreur = e;
      if (e != null) {
        _saisie = '';
        _secousses++;
      }
    });
  }

  void _taper(String c) {
    if (_occupe || _saisie.length >= _max) return;
    HapticFeedback.selectionClick();
    setState(() {
      _saisie += c;
      _erreur = null;
    });
    if (widget.longueur != null && _saisie.length == widget.longueur) _valider();
  }

  void _effacer() {
    if (_occupe || _saisie.isEmpty) return;
    HapticFeedback.selectionClick();
    setState(() => _saisie = _saisie.substring(0, _saisie.length - 1));
  }

  /// Touches un peu plus petites sur un écran bas : le pavé tient sans défiler.
  double get _taille => MediaQuery.sizeOf(context).height < 720 ? 62 : 72;

  Widget _touche(String c) => _Touche(
        taille: _taille,
        semantique: c,
        onTap: () => _taper(c),
        chiffre: true,
        child: Text(c, style: TextStyle(fontSize: 28, fontWeight: FontWeight.w500, color: Theme.of(context).colorScheme.onSurface, fontFeatures: const [FontFeature.tabularFigures()])),
      );

  Widget ligne(List<String> l) => Row(mainAxisAlignment: MainAxisAlignment.spaceEvenly, children: l.map(_touche).toList());

  @override
  Widget build(BuildContext context) {
    final points = widget.longueur ?? (_saisie.length > 4 ? 6 : 4);
    final erreur = _erreur ?? widget.erreur;
    final palette = Theme.of(context).colorScheme;
    final chiffresSaisis = _saisie.length;
    return Column(mainAxisSize: MainAxisSize.min, children: [
      Semantics(
        liveRegion: true,
        label: context.tr(
          'Code saisi : $chiffresSaisis chiffre${chiffresSaisis > 1 ? 's' : ''} sur $points',
          'PIN entered: $chiffresSaisis of $points digits',
        ),
        child: _Secousse(
          declencheur: _secousses,
          // Des points ronds, comme sur les grandes applications bancaires : vides (anneau), pleins
          // (bleu, avec un petit rebond), rouges après un code erroné.
          child: SizedBox(
            height: 24,
            child: Row(
              mainAxisSize: MainAxisSize.min,
              children: List.generate(points, (i) {
                final plein = i < chiffresSaisis;
                final rouge = erreur != null && chiffresSaisis == 0;
                final couleur = rouge ? palette.error : palette.primary;
                return AnimatedContainer(
                  duration: Mouvement.reduit(context) ? Duration.zero : Mouvement.court,
                  curve: Curves.easeOutBack,
                  margin: const EdgeInsets.symmetric(horizontal: 9),
                  width: plein ? 18 : 14,
                  height: plein ? 18 : 14,
                  decoration: BoxDecoration(
                    shape: BoxShape.circle,
                    color: plein ? couleur : Colors.transparent,
                    border: Border.all(color: rouge ? palette.error : plein ? couleur : palette.onSurfaceVariant.withValues(alpha: .45), width: 2),
                    boxShadow: plein ? [BoxShadow(color: couleur.withValues(alpha: .3), blurRadius: 8, offset: const Offset(0, 2))] : null,
                  ),
                );
              }),
            ),
          ),
        ),
      ),
      const SizedBox(height: AppSpace.m),
      ConstrainedBox(
        constraints: const BoxConstraints(minHeight: 40),
        child: _occupe
            ? const Center(child: SizedBox(width: 22, height: 22, child: CircularProgressIndicator(strokeWidth: 2.5)))
            : erreur == null
                ? const SizedBox.shrink()
                : Semantics(
                    liveRegion: true,
                    child: Center(
                      child: Text.rich(
                        TextSpan(children: [
                          WidgetSpan(
                            alignment: PlaceholderAlignment.middle,
                            child: Padding(padding: EdgeInsets.only(right: 6), child: Icon(AppIcones.erreur, color: Theme.of(context).colorScheme.error, size: 17)),
                          ),
                          TextSpan(text: erreur),
                        ]),
                        textAlign: TextAlign.center,
                        style: TextStyle(color: Theme.of(context).colorScheme.error, fontSize: 13, fontWeight: FontWeight.w600, height: 1.3),
                      ),
                    ),
                  ),
      ),
      ConstrainedBox(
        constraints: const BoxConstraints(maxWidth: 300),
        child: Column(mainAxisSize: MainAxisSize.min, children: [
          ligne(['1', '2', '3']),
          const SizedBox(height: AppSpace.m),
          ligne(['4', '5', '6']),
          const SizedBox(height: AppSpace.m),
          ligne(['7', '8', '9']),
          const SizedBox(height: AppSpace.m),
          Row(mainAxisAlignment: MainAxisAlignment.spaceEvenly, children: [
            SizedBox(width: _taille, height: _taille, child: widget.toucheSupplementaire),
            _touche('0'),
            _Touche(taille: _taille, semantique: context.tr('Effacer', 'Delete digit'), onTap: _effacer, child: Icon(AppIcones.effacer, size: 26, color: Theme.of(context).colorScheme.onSurface)),
          ]),
        ]),
      ),
      if (widget.longueur == null) ...[
        const SizedBox(height: AppSpace.l),
        appButton(context.tr('Valider', 'Confirm'), onPressed: !_occupe && (_saisie.length == 4 || _saisie.length == 6) ? _valider : null),
      ],
    ]);
  }
}

class _Touche extends StatelessWidget {
  final String semantique;
  final VoidCallback onTap;
  final Widget child;
  final bool chiffre;
  final double taille;
  const _Touche({required this.semantique, required this.onTap, required this.child, required this.taille, this.chiffre = false});

  @override
  Widget build(BuildContext context) {
    final palette = Theme.of(context).colorScheme;
    return Semantics(
      button: true,
      label: semantique,
      onTap: onTap,
      excludeSemantics: true,
      child: Pression(
        onTap: onTap,
        child: Material(
          color: chiffre ? palette.surfaceContainerLow : Colors.transparent,
          shape: const CircleBorder(),
          clipBehavior: Clip.antiAlias,
          child: InkWell(
            onTap: onTap,
            splashColor: palette.primary.withValues(alpha: .18),
            highlightColor: palette.primary.withValues(alpha: .08),
            child: SizedBox.square(dimension: taille, child: Center(child: child)),
          ),
        ),
      ),
    );
  }
}

/// Pastille ronde en dégradé bleu, avec l'icône du cadenas (écrans du code PIN).
class PastilleVerrou extends StatelessWidget {
  final IconData icone;
  final double taille;
  const PastilleVerrou({super.key, this.icone = AppIcones.verrou, this.taille = 56});
  @override
  Widget build(BuildContext context) => ExcludeSemantics(
    child: Container(
      width: taille,
      height: taille,
      decoration: BoxDecoration(
        shape: BoxShape.circle,
        gradient: const LinearGradient(begin: Alignment.topLeft, end: Alignment.bottomRight, colors: [Color(0xFF4F86F7), AppColors.blue]),
        boxShadow: [BoxShadow(color: AppColors.blue.withValues(alpha: .28), blurRadius: 16, offset: const Offset(0, 6))],
      ),
      child: Icon(icone, color: Colors.white, size: taille * .46),
    ),
  );
}

/// Fait trembler [child] de gauche à droite à chaque changement de [declencheur] (code erroné).
class _Secousse extends StatelessWidget {
  final int declencheur;
  final Widget child;
  const _Secousse({required this.declencheur, required this.child});

  @override
  Widget build(BuildContext context) {
    if (declencheur == 0 || Mouvement.reduit(context)) return child;
    return TweenAnimationBuilder<double>(
      key: ValueKey(declencheur),
      tween: Tween(begin: 0, end: 1),
      duration: const Duration(milliseconds: 420),
      builder: (_, t, enfant) => Transform.translate(offset: Offset(math.sin(t * math.pi * 5) * 10 * (1 - t), 0), child: enfant),
      child: child,
    );
  }
}

/// Choix d'un nouveau code : longueur (4 ou 6), saisie, puis confirmation.
class ChoixPin extends StatefulWidget {
  /// Envoie le code choisi ; renvoie le message d'erreur à montrer, ou null.
  final Future<String?> Function(String pin) surChoisi;
  final String titre;
  const ChoixPin({super.key, required this.surChoisi, this.titre = 'Choisissez votre code PIN'});

  @override
  State<ChoixPin> createState() => _ChoixPinState();
}

class _ChoixPinState extends State<ChoixPin> {
  var _longueur = 4;
  String? _premier;
  String? _erreur;

  @override
  Widget build(BuildContext context) {
    final confirmation = _premier != null;
    return Column(mainAxisSize: MainAxisSize.min, children: [
      PastilleVerrou(icone: confirmation ? AppIcones.identite : AppIcones.verrou),
      const SizedBox(height: AppSpace.l),
      Text(confirmation ? context.tr('Confirmez votre code PIN', 'Confirm your PIN') : widget.titre,
          textAlign: TextAlign.center, style: TextStyle(color: Theme.of(context).colorScheme.onSurface, fontSize: 20, fontWeight: FontWeight.w800)),
      const SizedBox(height: 6),
      Text(
        confirmation ? context.tr('Saisissez le même code une seconde fois.', 'Enter the same PIN again.') : context.tr('Protégez votre compte avec un code à 4 ou 6 chiffres.', 'Protect your account with a 4- or 6-digit PIN.'),
        textAlign: TextAlign.center,
        style: TextStyle(color: Theme.of(context).colorScheme.onSurfaceVariant, fontSize: 13, height: 1.35),
      ),
      const SizedBox(height: 14),
      if (!confirmation)
        Wrap(spacing: AppSpace.s, children: [
          for (final n in const [4, 6])
            PuceChoix(
              texte: '$n chiffres',
              choisi: _longueur == n,
              onTap: () => setState(() {
                _longueur = n;
                _erreur = null;
              }),
            ),
        ]),
      const SizedBox(height: AppSpace.xl),
      ClavierPin(
        key: ValueKey('choix-$confirmation-$_longueur'),
        longueur: _longueur,
        erreur: _erreur,
        surValider: (pin) async {
          if (!confirmation) {
            final e = erreurPin(pin);
            if (e != null) return e;
            setState(() {
              _premier = pin;
              _erreur = null;
            });
            return null;
          }
          if (pin != _premier) {
            setState(() {
              _premier = null;
              _erreur = 'Les deux codes ne correspondent pas. Recommencez.';
            });
            return null;
          }
          final e = await widget.surChoisi(pin);
          if (e != null && mounted) {
            setState(() {
              _premier = null;
              _erreur = e;
            });
          }
          return null;
        },
      ),
    ]);
  }
}

/// Demande le code PIN avant une opération qui fait sortir de l'argent [CPT-03].
/// Renvoie null si le client annule. Le code est vérifié par le serveur avec l'opération.
Future<PreuvePin?> demanderPin(BuildContext context, {required String titre, String? detail}) async {
  // Sans réseau, aucune opération protégée par le code PIN n'est possible : on l'explique.
  if (await operationImpossibleHorsLigne(context) || !context.mounted) return null;
  final longueur = VerrouPortee.maybeOf(context)?.longueurPin;
  final appareilId = await SecuriteLocale.instance.appareilId();
  if (!context.mounted) return null;
  final pin = await showModalBottomSheet<String>(
    context: context,
    isScrollControlled: true,
    showDragHandle: true,
    builder: (c) => SafeArea(
      // Défilable : le pavé tient aussi sur les petits écrans.
      child: SingleChildScrollView(
        padding: const EdgeInsets.fromLTRB(16, 0, 16, 16),
        child: Column(mainAxisSize: MainAxisSize.min, children: [
          const PastilleVerrou(),
          const SizedBox(height: AppSpace.m),
          Text(titre, textAlign: TextAlign.center, style: TextStyle(color: Theme.of(context).colorScheme.onSurface, fontSize: 18, fontWeight: FontWeight.w800)),
          if (detail != null) ...[
            const SizedBox(height: 4),
            Text(detail, textAlign: TextAlign.center, style: TextStyle(color: Theme.of(context).colorScheme.onSurfaceVariant, fontSize: 13)),
          ],
          const SizedBox(height: AppSpace.xl),
          ClavierPin(
            longueur: longueur,
            surValider: (pin) async {
              Navigator.pop(c, pin);
              return null;
            },
          ),
          TextButton(onPressed: () => Navigator.pop(c), child: Text(context.tr('Annuler', "Cancel"))),
        ]),
      ),
    ),
  );
  return pin == null ? null : PreuvePin(pin: pin, appareilId: appareilId);
}
