import 'package:flutter/material.dart';

import 'app_widgets.dart';
import 'formulaire_marque.dart';
import '../app_icones.dart';

/// Champ de mot de passe avec « afficher / masquer ». Pas de MergeSemantics : le bouton de l'œil
/// garde son propre nœud pour le lecteur d'écran ; le champ porte son libellé.
class ChampMotDePasse extends StatefulWidget {
  final String libelle;
  final TextEditingController controller;
  final String? aide;
  final String? Function(String?)? validator;

  /// Nouveau mot de passe (le gestionnaire de mots de passe en propose un) ou mot de passe existant.
  final bool nouveau;

  /// Style des écrans de connexion et d'inscription (champ arrondi, cadenas, œil dans le champ).
  final bool marque;
  const ChampMotDePasse({
    super.key,
    required this.libelle,
    required this.controller,
    this.aide,
    this.validator,
    this.nouveau = false,
    this.marque = false,
  });

  @override
  State<ChampMotDePasse> createState() => _ChampMotDePasseState();
}

class _ChampMotDePasseState extends State<ChampMotDePasse> {
  bool _masque = true;

  Widget _oeil() => IconButton(
    tooltip: _masque ? 'Afficher le mot de passe' : 'Masquer le mot de passe',
    onPressed: () => setState(() => _masque = !_masque),
    icon: Icon(_masque ? AppIcones.voir : AppIcones.masquer),
  );

  Widget _champ(InputDecoration decoration) => Semantics(
    label: widget.libelle,
    child: TextFormField(
      controller: widget.controller,
      obscureText: _masque,
      enableSuggestions: false,
      autocorrect: false,
      validator: widget.validator,
      autofillHints: [widget.nouveau ? AutofillHints.newPassword : AutofillHints.password],
      style: widget.marque ? const TextStyle(fontSize: 16) : null,
      decoration: decoration,
    ),
  );

  @override
  Widget build(BuildContext context) => widget.marque ? _versionMarque() : _versionSimple();

  /// L'œil est posé sur le champ (à droite), mais reste un bouton à part pour le lecteur d'écran.
  Widget _versionMarque() => Padding(
    padding: const EdgeInsets.only(bottom: 16),
    child: Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        LibelleMarque(widget.libelle),
        Stack(
          children: [
            _champ(decorationMarque(context, icone: AppIcones.cadenas, suffixe: const SizedBox(width: 48))),
            Positioned(right: 4, top: 4, child: _oeil()),
          ],
        ),
        if (widget.aide != null) AideMarque(widget.aide!),
      ],
    ),
  );

  Widget _versionSimple() => Padding(
    padding: const EdgeInsets.only(bottom: 12),
    child: Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        appLabel(widget.libelle),
        Row(
          children: [
            Expanded(child: _champ(appInputDecoration(''))),
            _oeil(),
          ],
        ),
        if (widget.aide != null)
          Padding(
            padding: const EdgeInsets.only(top: 4),
            child: Text(widget.aide!, style: const TextStyle(fontSize: 11, color: Color(0xFF6B7280))),
          ),
      ],
    ),
  );
}
