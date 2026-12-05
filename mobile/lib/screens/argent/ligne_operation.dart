import 'package:flutter/material.dart';

import '../../core/app_theme.dart';
import '../../core/widgets/app_widgets.dart';
import '../../models/argent.dart';
import '../../services/regles.dart';

/// Une opération de l'historique : libellé, date, montant signé et statut écrit en clair.
class LigneOperation extends StatelessWidget {
  final OperationClient op;
  const LigneOperation({super.key, required this.op});

  @override
  Widget build(BuildContext context) {
    final credit = op.effet > 0;
    final icone = switch (op.type) {
      'DEPOT_MM' || 'DEPOT_ESPECES' => Icons.south_west,
      'RETRAIT_MM' || 'RESERVATION_RETRAIT' => Icons.north_east,
      _ => Icons.swap_horiz,
    };
    final sousTitre = [
      dateHeureCourte(op.date),
      if (op.operateur != null) libellesOperateur[op.operateur] ?? op.operateur!,
      if (op.frais > 0 && !op.echouee) 'frais ${fcfa(op.frais)}',
    ].join(' · ');
    return Padding(
      padding: const EdgeInsets.symmetric(vertical: 8),
      child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
        CircleAvatar(
          radius: 18,
          backgroundColor: const Color(0xFFEAF0F8),
          child: Icon(icone, size: 18, color: AppColors.navy),
        ),
        const SizedBox(width: 12),
        Expanded(
          child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
            Text(op.libelle, style: const TextStyle(fontSize: 13, fontWeight: FontWeight.w700, color: AppColors.ink)),
            Text(sousTitre, style: const TextStyle(fontSize: 11, color: AppColors.muted)),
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
            fontSize: 13,
            fontWeight: FontWeight.w800,
            color: op.echouee ? AppColors.muted : (credit ? const Color(0xFF14743F) : AppColors.ink),
            decoration: op.echouee ? TextDecoration.lineThrough : null,
          ),
        ),
      ]),
    );
  }
}
