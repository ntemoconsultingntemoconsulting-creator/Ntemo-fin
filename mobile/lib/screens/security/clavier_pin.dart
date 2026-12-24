import 'dart:math' as math;

import 'package:flutter/material.dart';
import 'package:flutter/services.dart';

import '../../core/app_theme.dart';
import '../../core/widgets/app_widgets.dart';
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
  double get _taille => MediaQuery.sizeOf(context).height < 720 ? 62 : 70;

  Widget _touche(String c) => _Touche(
        taille: _taille,
        semantique: c,
        onTap: () => _taper(c),
        rond: true,
        child: Text(c, style: const TextStyle(fontSize: 28, fontWeight: FontWeight.w600, color: AppColors.ink, fontFeatures: [FontFeature.tabularFigures()])),
      );

  Widget ligne(List<String> l) => Row(mainAxisAlignment: MainAxisAlignment.spaceEvenly, children: l.map(_touche).toList());

  @override
  Widget build(BuildContext context) {
    final points = widget.longueur ?? (_saisie.length > 4 ? 6 : 4);
    final erreur = _erreur ?? widget.erreur;
    return Column(mainAxisSize: MainAxisSize.min, children: [
      Semantics(
        label: 'Code saisi : ${_saisie.length} chiffre${_saisie.length > 1 ? 's' : ''} sur $points',
        child: _Secousse(
          declencheur: _secousses,
          child: Row(
            mainAxisAlignment: MainAxisAlignment.center,
            children: List.generate(points, (i) {
              final plein = i < _saisie.length;
              final rouge = erreur != null && _saisie.isEmpty;
              // Point plein qui « gonfle » à la saisie ; contour rouge après une erreur.
              return AnimatedContainer(
                duration: const Duration(milliseconds: 180),
                curve: Curves.easeOutBack,
                width: plein ? 18 : 14,
                height: plein ? 18 : 14,
                margin: const EdgeInsets.symmetric(horizontal: 10),
                decoration: BoxDecoration(
                  shape: BoxShape.circle,
                  color: plein ? AppColors.blue : Colors.transparent,
                  border: Border.all(color: rouge ? AppColors.rouge : (plein ? AppColors.blue : const Color(0xFFB9C6E4)), width: 2),
                ),
              );
            }),
          ),
        ),
      ),
      const SizedBox(height: AppSpace.m),
      SizedBox(
        height: 48,
        child: _occupe
            ? const Center(child: SizedBox(width: 22, height: 22, child: CircularProgressIndicator(strokeWidth: 2.5)))
            : erreur == null
                ? null
                : Semantics(
                    liveRegion: true,
                    child: Center(
                      child: Text.rich(
                        TextSpan(children: [
                          const WidgetSpan(
                            alignment: PlaceholderAlignment.middle,
                            child: Padding(padding: EdgeInsets.only(right: 6), child: Icon(AppIcones.erreur, color: AppColors.rouge, size: 17)),
                          ),
                          TextSpan(text: erreur),
                        ]),
                        textAlign: TextAlign.center,
                        style: const TextStyle(color: AppColors.rouge, fontSize: 13, fontWeight: FontWeight.w600, height: 1.3),
                      ),
                    ),
                  ),
      ),
      ligne(['1', '2', '3']),
      const SizedBox(height: 10),
      ligne(['4', '5', '6']),
      const SizedBox(height: 10),
      ligne(['7', '8', '9']),
      const SizedBox(height: 10),
      Row(mainAxisAlignment: MainAxisAlignment.spaceEvenly, children: [
        SizedBox(width: _taille, height: _taille, child: widget.toucheSupplementaire),
        _touche('0'),
        _Touche(taille: _taille, semantique: 'Effacer', onTap: _effacer, child: const Icon(AppIcones.effacer, color: AppColors.muted)),
      ]),
      if (widget.longueur == null) ...[
        const SizedBox(height: AppSpace.l),
        appButton('Valider', onPressed: !_occupe && (_saisie.length == 4 || _saisie.length == 6) ? _valider : null),
      ],
    ]);
  }
}

class _Touche extends StatelessWidget {
  final String semantique;
  final VoidCallback onTap;
  final Widget child;
  /// Chiffre : rond blanc avec une ombre douce. Effacer : sans fond.
  final bool rond;
  final double taille;
  const _Touche({required this.semantique, required this.onTap, required this.child, required this.taille, this.rond = false});

  @override
  Widget build(BuildContext context) => Semantics(
        button: true,
        label: semantique,
        // L'action est portée ici : excludeSemantics retire celle de l'InkWell (lecteur d'écran).
        onTap: onTap,
        excludeSemantics: true,
        child: Pression(
          onTap: onTap,
          child: Container(
            width: taille,
            height: taille,
            decoration: rond
                ? const BoxDecoration(
                    shape: BoxShape.circle,
                    color: Colors.white,
                    boxShadow: [BoxShadow(color: Color(0x14003DA5), blurRadius: 14, offset: Offset(0, 4))],
                  )
                : null,
            child: Material(
              type: MaterialType.transparency,
              shape: const CircleBorder(),
              clipBehavior: Clip.antiAlias,
              child: InkWell(splashColor: AppColors.bleuClair, highlightColor: AppColors.bleuClair, onTap: onTap, child: Center(child: child)),
            ),
          ),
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
      TuileIcone(icone: confirmation ? AppIcones.succes : AppIcones.cadenas, taille: 60),
      const SizedBox(height: AppSpace.l),
      Text(confirmation ? 'Confirmez votre code PIN' : widget.titre,
          textAlign: TextAlign.center, style: const TextStyle(color: AppColors.ink, fontSize: 20, fontWeight: FontWeight.w800)),
      const SizedBox(height: 6),
      Text(
        confirmation ? 'Saisissez-le une seconde fois.' : 'Il vous sera demandé à l’ouverture de l’application et avant chaque retrait ou paiement.',
        textAlign: TextAlign.center,
        style: const TextStyle(color: AppColors.muted, fontSize: 13, height: 1.35),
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
          const TuileIcone(icone: AppIcones.cadenas, taille: 52),
          const SizedBox(height: AppSpace.m),
          Text(titre, textAlign: TextAlign.center, style: const TextStyle(color: AppColors.ink, fontSize: 18, fontWeight: FontWeight.w800)),
          if (detail != null) ...[
            const SizedBox(height: 4),
            Text(detail, textAlign: TextAlign.center, style: const TextStyle(color: AppColors.muted, fontSize: 13)),
          ],
          const SizedBox(height: AppSpace.xl),
          ClavierPin(
            longueur: longueur,
            surValider: (pin) async {
              Navigator.pop(c, pin);
              return null;
            },
          ),
          TextButton(onPressed: () => Navigator.pop(c), child: const Text('Annuler')),
        ]),
      ),
    ),
  );
  return pin == null ? null : PreuvePin(pin: pin, appareilId: appareilId);
}
