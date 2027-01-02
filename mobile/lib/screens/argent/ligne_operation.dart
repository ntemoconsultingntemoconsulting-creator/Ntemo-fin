import 'package:flutter/material.dart';

import '../../core/app_theme.dart';
import '../../core/preferences_app.dart';
import '../../core/widgets/app_widgets.dart';
import '../../models/argent.dart';
import '../../services/regles.dart';
import '../../core/app_icones.dart';

/// Une opération de l'historique : libellé, date, montant signé et statut écrit en clair.
class LigneOperation extends StatelessWidget {
  final OperationClient op;
  /// Dans une liste groupée par jour : l'heure seule, sans la date.
  final bool heureSeule;
  const LigneOperation({super.key, required this.op, this.heureSeule = false});

  @override
  Widget build(BuildContext context) {
    final credit = op.effet > 0;
    final palette = Theme.of(context).colorScheme;
    final libelle = switch (op.type) {
      'DEPOT_MM' => context.tr(op.libelle, 'Mobile Money deposit'),
      'RETRAIT_MM' => context.tr(op.libelle, 'Mobile Money withdrawal'),
      _ => op.libelle,
    };
    final (icone, couleur, fond) = apparenceOperation(op.type);
    final sousTitre = [
      heureSeule ? heureCourte(op.date) : dateHeureCourte(op.date),
      if (op.operateur != null) libellesOperateur[op.operateur] ?? op.operateur!,
      if (op.frais > 0 && !op.echouee) '${context.tr('frais', 'fee')}\u00a0${fcfa(op.frais)}',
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
            Text(libelle, style: TextStyle(fontSize: 14, fontWeight: FontWeight.w600, color: Theme.of(context).colorScheme.onSurface)),
            vGap(2),
            Text(sousTitre, style: TextStyle(fontSize: 12, color: Theme.of(context).colorScheme.onSurfaceVariant)),
            if (op.enCours) ...[vGap(4), appPill(context.tr('EN COURS', 'PENDING'), color: palette.primary)],
            if (op.echouee) ...[
              vGap(4),
              appPill(context.tr('ÉCHOUÉ', 'FAILED'), color: palette.error),
              if (op.motif != null)
                Padding(
                  padding: const EdgeInsets.only(top: 3),
                  child: Text(op.motif!, style: TextStyle(fontSize: 11, color: Theme.of(context).colorScheme.onSurfaceVariant)),
                ),
              if (op.effet < 0)
                Text(context.tr('Le montant vous a été restitué.', 'The amount was returned to you.'), style: TextStyle(fontSize: 11, color: Theme.of(context).colorScheme.onSurfaceVariant)),
            ],
          ]),
        ),
        const SizedBox(width: 8),
        Flexible(
          child: FittedBox(
            fit: BoxFit.scaleDown,
            alignment: Alignment.topRight,
            child: Text(
          '${credit ? '+' : '−'} ${fcfa(op.effet.abs())}',
          style: TextStyle(
            fontSize: 14,
            fontWeight: FontWeight.w800,
            fontFeatures: const [FontFeature.tabularFigures()],
            color: op.echouee ? Theme.of(context).colorScheme.onSurfaceVariant : (credit ? palette.secondary : palette.onSurface),
            decoration: op.echouee ? TextDecoration.lineThrough : null,
          ),
        ),
          ),
        ),
      ]),
    );
  }
}

/// Familles d'opérations, pour les couleurs et les filtres de l'historique.
enum FamilleOperation {
  depot('Dépôts', 'Deposits'),
  retrait('Retraits', 'Withdrawals'),
  tontine('Tontines', 'Tontines'),
  coffre('Coffres', 'Vaults'),
  collecte('Collectes', 'Fundraisers'),
  autre('Autres', 'Other');

  final String _fr;
  final String _en;
  const FamilleOperation(this._fr, this._en);

  String libelle(BuildContext context) => context.tr(_fr, _en);
}

FamilleOperation familleOperation(String type) {
  if (type.contains('COLLECTE') || type.contains('CONTRIBUTION')) return FamilleOperation.collecte;
  if (type.contains('COFFRE')) return FamilleOperation.coffre;
  if (type.contains('TONTINE') || type.contains('COTISATION') || type.contains('TOUR') || type.contains('GARANTIE')) return FamilleOperation.tontine;
  if (type.contains('DEPOT')) return FamilleOperation.depot;
  if (type.contains('RETRAIT')) return FamilleOperation.retrait;
  return FamilleOperation.autre;
}

/// Icône et couleurs d'une opération, d'après sa famille : dépôt (vert), retrait (bleu),
/// tontine, coffre (orange), collecte (rose) ; un autre mouvement reste neutre.
(IconData, Color, Color) apparenceOperation(String type) => switch (familleOperation(type)) {
  FamilleOperation.collecte => (AppIcones.collecte, const Color(0xFFAD1457), const Color(0xFFFCE8F0)),
  FamilleOperation.coffre => (AppIcones.epargner, const Color(0xFFB45309), const Color(0xFFFFF3E6)),
  FamilleOperation.tontine => (AppIcones.tontine, AppColors.blue, AppColors.bleuClair),
  FamilleOperation.depot => (AppIcones.depot, AppColors.green, AppColors.vertClair),
  FamilleOperation.retrait => (AppIcones.retrait, AppColors.blue, AppColors.bleuClair),
  FamilleOperation.autre => (AppIcones.echange, AppColors.muted, const Color(0xFFF0F2F7)),
};
