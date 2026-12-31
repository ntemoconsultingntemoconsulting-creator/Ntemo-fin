import 'package:flutter/material.dart';

import '../../services/session.dart';
import '../app_icones.dart';
import '../app_theme.dart';
import '../preferences_app.dart';
import 'app_widgets.dart';

/// Présente la prochaine action utile lorsque le compte d’épargne est fermé.
class ModuleCompteFerme extends StatelessWidget {
  final IconData icone;
  final String description;
  final VoidCallback ouvrirIdentite;

  const ModuleCompteFerme({
    super.key,
    required this.icone,
    required this.description,
    required this.ouvrirIdentite,
  });

  @override
  Widget build(BuildContext context) {
    final session = context.dependOnInheritedWidgetOfExactType<SessionClient>();
    final dossier = session?.dernierDossier;
    final (titre, detail, action) = switch (dossier?.statut) {
      'SOUMIS' => (
        context.tr('Dossier en cours d’examen', 'Application under review'),
        context.tr(
          'Votre établissement examine votre dossier.',
          'Your institution is reviewing your application.',
        ),
        context.tr('Suivre mon dossier', 'Track my application'),
      ),
      'A_COMPLETER' => (
        context.tr('Votre dossier est à compléter', 'More information needed'),
        context.tr(
          'Votre établissement a demandé des informations supplémentaires.',
          'Your institution has asked for more information.',
        ),
        context.tr('Compléter mon dossier', 'Complete my application'),
      ),
      'REFUSE' => (
        context.tr(
          'Votre dossier a été refusé',
          'Your application was declined',
        ),
        context.tr(
          'Consultez la décision de votre établissement.',
          'Review your institution’s decision.',
        ),
        context.tr('Voir mon dossier', 'View my application'),
      ),
      _ => (
        context.tr(
          'Ouvrez votre compte d’épargne',
          'Open your savings account',
        ),
        description,
        context.tr('Vérifier mon identité', 'Verify my identity'),
      ),
    };

    return CarteAccueilModule(
      icone: icone,
      titre: titre,
      description: detail,
      action: action,
      onAction: ouvrirIdentite,
    );
  }
}

/// Carte éditoriale d’un onglet, avec une action facultative sous le texte.
class CarteAccueilModule extends StatelessWidget {
  final IconData icone;
  final String titre;
  final String description;
  final String? action;
  final VoidCallback? onAction;

  const CarteAccueilModule({
    super.key,
    required this.icone,
    required this.titre,
    required this.description,
    this.action,
    this.onAction,
  }) : assert((action == null) == (onAction == null));

  @override
  Widget build(BuildContext context) {
    final palette = Theme.of(context).colorScheme;
    return appCard(
      Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          TuileIcone(icone: icone, taille: 54, fond: palette.primaryContainer),
          vGap(AppSpace.l),
          Text(titre, style: AppTexte.titreEcran.copyWith(fontSize: 20)),
          vGap(AppSpace.s),
          Text(
            description,
            style: TextStyle(
              color: palette.onSurfaceVariant,
              fontSize: 14,
              height: 1.45,
            ),
          ),
          if (action != null) ...[
            vGap(AppSpace.l),
            SizedBox(
              width: double.infinity,
              child: FilledButton.icon(
                onPressed: onAction,
                icon: const Icon(AppIcones.identite, size: 18),
                label: Text(action!, textAlign: TextAlign.center),
              ),
            ),
          ],
        ],
      ),
      padding: const EdgeInsets.all(AppSpace.xl),
    );
  }
}
