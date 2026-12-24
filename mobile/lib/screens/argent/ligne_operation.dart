import 'package:flutter/material.dart';

import '../../core/app_theme.dart';
import '../../core/widgets/app_widgets.dart';
import '../../models/argent.dart';
import '../../services/regles.dart';
import '../../core/app_icones.dart';

/// Une opération de l'historique : libellé, date, montant signé et statut écrit en clair.
class LigneOperation extends StatelessWidget {
  final OperationClient op;
  const LigneOperation({super.key, required this.op});

  @override
  Widget build(BuildContext context) {
    final credit = op.effet > 0;
    final (icone, couleur, fond) = apparenceOperation(op.type);
    final sousTitre = [
      dateHeureCourte(op.date),
      if (op.operateur != null) libellesOperateur[op.operateur] ?? op.operateur!,
      if (op.frais > 0 && !op.echouee) 'frais ${fcfa(op.frais)}',
    ].join(' · ');
    return Padding(
      padding: const EdgeInsets.symmetric(vertical: 10),
      child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
        Container(
          width: 40,
          height: 40,
          decoration: BoxDecoration(color: fond, borderRadius: BorderRadius.circular(13)),
          child: Icon(icone, size: 20, color: couleur),
        ),
        const SizedBox(width: 12),
        Expanded(
          child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
            Text(op.libelle, style: const TextStyle(fontSize: 14, fontWeight: FontWeight.w600, color: AppColors.ink)),
            vGap(2),
            Text(sousTitre, style: const TextStyle(fontSize: 12, color: AppColors.muted)),
            if (op.enCours) ...[vGap(4), appPill('EN COURS', color: AppColors.blue)],
            if (op.echouee) ...[
              vGap(4),
              appPill('ÉCHOUÉ', color: const Color(0xFFB3261E)),
              if (op.motif != null)
                Padding(
                  padding: const EdgeInsets.only(top: 3),
                  child: Text(op.motif!, style: const TextStyle(fontSize: 11, color: AppColors.muted)),
                ),
              if (op.effet < 0)
                const Text('Le montant vous a été restitué.', style: TextStyle(fontSize: 11, color: AppColors.muted)),
            ],
          ]),
        ),
        const SizedBox(width: 8),
        Text(
          '${credit ? '+' : '−'} ${fcfa(op.effet.abs())}',
          style: TextStyle(
            fontSize: 14,
            fontWeight: FontWeight.w800,
            fontFeatures: const [FontFeature.tabularFigures()],
            color: op.echouee ? AppColors.muted : (credit ? AppColors.green : AppColors.ink),
            decoration: op.echouee ? TextDecoration.lineThrough : null,
          ),
        ),
      ]),
    );
  }
}

/// Icône et couleurs d'une opération, d'après sa famille : dépôt (vert), retrait (bleu),
/// tontine, coffre (orange), collecte (rose) ; un autre mouvement reste neutre.
(IconData, Color, Color) apparenceOperation(String type) {
  if (type.contains('COLLECTE') || type.contains('CONTRIBUTION')) return (AppIcones.collecte, const Color(0xFFAD1457), const Color(0xFFFCE8F0));
  if (type.contains('COFFRE')) return (AppIcones.epargner, const Color(0xFFB45309), const Color(0xFFFFF3E6));
  if (type.contains('TONTINE') || type.contains('COTISATION') || type.contains('TOUR') || type.contains('GARANTIE')) {
    return (AppIcones.tontine, AppColors.blue, AppColors.bleuClair);
  }
  if (type.contains('DEPOT')) return (AppIcones.depot, AppColors.green, AppColors.vertClair);
  if (type.contains('RETRAIT')) return (AppIcones.retrait, AppColors.blue, AppColors.bleuClair);
  return (AppIcones.echange, AppColors.muted, const Color(0xFFF0F2F7));
}
