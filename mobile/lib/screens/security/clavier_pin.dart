import 'package:flutter/material.dart';

import '../../core/app_theme.dart';
import '../../core/widgets/app_widgets.dart';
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

  int get _max => widget.longueur ?? 6;

  @override
  void didUpdateWidget(ClavierPin old) {
    super.didUpdateWidget(old);
    if (old.longueur != widget.longueur) _saisie = '';
  }

  Future<void> _valider() async {
    setState(() => _occupe = true);
    final e = await widget.surValider(_saisie);
    if (!mounted) return;
    setState(() {
      _occupe = false;
      _erreur = e;
      if (e != null) _saisie = '';
    });
  }

  void _taper(String c) {
    if (_occupe || _saisie.length >= _max) return;
    setState(() {
      _saisie += c;
      _erreur = null;
    });
    if (widget.longueur != null && _saisie.length == widget.longueur) _valider();
  }

  void _effacer() {
    if (_occupe || _saisie.isEmpty) return;
    setState(() => _saisie = _saisie.substring(0, _saisie.length - 1));
  }

  Widget _touche(String c) => _Touche(
        semantique: c,
        onTap: () => _taper(c),
        rond: true,
        child: Text(c, style: const TextStyle(fontSize: 26, fontWeight: FontWeight.w600, color: AppColors.ink)),
      );

  Widget ligne(List<String> l) => Row(mainAxisAlignment: MainAxisAlignment.spaceEvenly, children: l.map(_touche).toList());

  @override
  Widget build(BuildContext context) {
    final points = widget.longueur ?? (_saisie.length > 4 ? 6 : 4);
    final erreur = _erreur ?? widget.erreur;
    return Column(mainAxisSize: MainAxisSize.min, children: [
      Semantics(
        label: 'Code saisi : ${_saisie.length} chiffre${_saisie.length > 1 ? 's' : ''} sur $points',
        child: Row(
          mainAxisAlignment: MainAxisAlignment.center,
          children: List.generate(
            points,
            // Point plein et un peu plus gros quand le chiffre est saisi ; rouge après une erreur.
            (i) => AnimatedContainer(
              duration: const Duration(milliseconds: 140),
              width: i < _saisie.length ? 18 : 16,
              height: i < _saisie.length ? 18 : 16,
              margin: const EdgeInsets.symmetric(horizontal: 9),
              decoration: BoxDecoration(
                shape: BoxShape.circle,
                color: i < _saisie.length ? AppColors.blue : Colors.white,
                border: Border.all(color: erreur != null && _saisie.isEmpty ? AppColors.rouge : (i < _saisie.length ? AppColors.blue : const Color(0xFFB9C6E4)), width: 2),
              ),
            ),
          ),
        ),
      ),
      const SizedBox(height: 16),
      SizedBox(
        height: 44,
        child: _occupe
            ? const Center(child: SizedBox(width: 22, height: 22, child: CircularProgressIndicator(strokeWidth: 2.5)))
            : erreur == null
                ? null
                : Semantics(
                    liveRegion: true,
                    child: Row(mainAxisAlignment: MainAxisAlignment.center, children: [
                      const Icon(AppIcones.erreur, color: AppColors.rouge, size: 18),
                      const SizedBox(width: 6),
                      Flexible(
                        child: Text(erreur, textAlign: TextAlign.center,
                            style: const TextStyle(color: AppColors.rouge, fontSize: 13, fontWeight: FontWeight.w600)),
                      ),
                    ]),
                  ),
      ),
      ligne(['1', '2', '3']),
      const SizedBox(height: 6),
      ligne(['4', '5', '6']),
      const SizedBox(height: 6),
      ligne(['7', '8', '9']),
      const SizedBox(height: 6),
      Row(mainAxisAlignment: MainAxisAlignment.spaceEvenly, children: [
        SizedBox(width: 72, height: 66, child: widget.toucheSupplementaire),
        _touche('0'),
        _Touche(semantique: 'Effacer', onTap: _effacer, child: const Icon(AppIcones.effacer, color: AppColors.muted)),
      ]),
      if (widget.longueur == null) ...[
        const SizedBox(height: 12),
        appButton('Valider', onPressed: !_occupe && (_saisie.length == 4 || _saisie.length == 6) ? _valider : null),
      ],
    ]);
  }
}

class _Touche extends StatelessWidget {
  final String semantique;
  final VoidCallback onTap;
  final Widget child;
  /// Chiffre : rond blanc bordé. Effacer : sans fond.
  final bool rond;
  const _Touche({required this.semantique, required this.onTap, required this.child, this.rond = false});

  @override
  Widget build(BuildContext context) => Semantics(
        button: true,
        label: semantique,
        // L'action est portée ici : excludeSemantics retire celle de l'InkWell (lecteur d'écran).
        onTap: onTap,
        excludeSemantics: true,
        child: SizedBox(
          width: 66,
          height: 66,
          child: Material(
            color: rond ? Colors.white : Colors.transparent,
            shape: CircleBorder(side: rond ? const BorderSide(color: AppColors.line) : BorderSide.none),
            child: InkWell(customBorder: const CircleBorder(), splashColor: AppColors.bleuClair, onTap: onTap, child: Center(child: child)),
          ),
        ),
      );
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
        Wrap(spacing: 8, children: [
          for (final n in const [4, 6])
            ChoiceChip(
              label: Text('$n chiffres'),
              selected: _longueur == n,
              onSelected: (_) => setState(() {
                _longueur = n;
                _erreur = null;
              }),
            ),
        ]),
      const SizedBox(height: 18),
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
          Container(
            width: 48,
            height: 48,
            decoration: BoxDecoration(color: AppColors.bleuClair, borderRadius: BorderRadius.circular(16)),
            child: const Icon(AppIcones.cadenas, color: AppColors.blue),
          ),
          const SizedBox(height: 10),
          Text(titre, textAlign: TextAlign.center, style: const TextStyle(color: AppColors.ink, fontSize: 18, fontWeight: FontWeight.w800)),
          if (detail != null) ...[
            const SizedBox(height: 4),
            Text(detail, textAlign: TextAlign.center, style: const TextStyle(color: AppColors.muted, fontSize: 13)),
          ],
          const SizedBox(height: 18),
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
