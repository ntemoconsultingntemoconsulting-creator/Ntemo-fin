import 'package:flutter/material.dart';

import '../../core/app_theme.dart';
import '../../core/widgets/app_widgets.dart';
import '../../services/argent_client.dart';
import '../../services/regles.dart';
import 'ligne_operation.dart';
import '../../core/app_icones.dart';

/// Toutes les opérations récentes du compte d'épargne (30 dernières).
class HistoriqueScreen extends StatelessWidget {
  const HistoriqueScreen({super.key});

  @override
  Widget build(BuildContext context) {
    final argent = ArgentPortee.of(context);
    final c = argent.compte;
    return AppScrollPage(
      title: 'Historique',
      onRefresh: argent.rafraichir,
      children: [
        if (argent.erreur != null) appErreur(argent.erreur),
        if (c != null && c.retraitsEnValidation.isNotEmpty)
          appCard(Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
            const Text('En attente de votre établissement', style: TextStyle(fontWeight: FontWeight.w800, color: AppColors.navy)),
            vGap(4),
            for (final v in c.retraitsEnValidation)
              infoRow('Retrait demandé le ${dateHeureCourte(v.demandeLe)}', fcfa(v.montant)),
            const Text('Au-delà d’un certain montant, deux personnes de votre établissement valident le retrait.',
                style: TextStyle(fontSize: 11, color: AppColors.muted)),
          ])),
        vGap(12),
        if (c == null && argent.chargement)
          const Padding(padding: EdgeInsets.all(24), child: Center(child: CircularProgressIndicator()))
        else if (c == null || c.operations.isEmpty)
          appCard(const EmptyState(
            icon: AppIcones.releve,
            title: 'Aucune opération',
            message: 'Vos dépôts et retraits apparaîtront ici.',
          ))
        else
          appCard(Column(children: [
            for (final (i, op) in c.operations.indexed) ...[
              if (i > 0) const Divider(height: 1, color: AppColors.line),
              LigneOperation(op: op),
            ],
          ])),
      ],
    );
  }
}
