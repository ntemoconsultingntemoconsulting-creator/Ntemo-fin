import 'package:flutter/material.dart';

import 'app_widgets.dart';

/// Champ de mot de passe avec « afficher / masquer ». Pas de MergeSemantics : le bouton de l'œil
/// garde son propre nœud pour le lecteur d'écran ; le champ porte son libellé.
class ChampMotDePasse extends StatefulWidget {
  final String libelle;
  final TextEditingController controller;
  final String? aide;
  final String? Function(String?)? validator;

  /// Nouveau mot de passe (le gestionnaire de mots de passe en propose un) ou mot de passe existant.
  final bool nouveau;
  const ChampMotDePasse({super.key, required this.libelle, required this.controller, this.aide, this.validator, this.nouveau = false});

  @override
  State<ChampMotDePasse> createState() => _ChampMotDePasseState();
}

class _ChampMotDePasseState extends State<ChampMotDePasse> {
  bool _masque = true;

  @override
  Widget build(BuildContext context) => Padding(
        padding: const EdgeInsets.only(bottom: 12),
        child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
          appLabel(widget.libelle),
          Row(children: [
            Expanded(
              child: Semantics(
                label: widget.libelle,
                child: TextFormField(
                  controller: widget.controller,
                  obscureText: _masque,
                  enableSuggestions: false,
                  autocorrect: false,
                  validator: widget.validator,
                  autofillHints: [widget.nouveau ? AutofillHints.newPassword : AutofillHints.password],
                  decoration: appInputDecoration(''),
                ),
              ),
            ),
            IconButton(
              tooltip: _masque ? 'Afficher le mot de passe' : 'Masquer le mot de passe',
              onPressed: () => setState(() => _masque = !_masque),
              icon: Icon(_masque ? Icons.visibility_outlined : Icons.visibility_off_outlined),
            ),
          ]),
          if (widget.aide != null)
            Padding(
              padding: const EdgeInsets.only(top: 4),
              child: Text(widget.aide!, style: const TextStyle(fontSize: 11, color: Color(0xFF6B7280))),
            ),
        ]),
      );
}
