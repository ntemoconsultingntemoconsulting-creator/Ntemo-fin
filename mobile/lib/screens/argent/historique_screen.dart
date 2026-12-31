import '../../core/preferences_app.dart';
import 'package:flutter/material.dart';

import '../../core/app_icones.dart';
import '../../core/app_theme.dart';
import '../../core/widgets/app_widgets.dart';
import '../../core/widgets/mouvement.dart';
import '../../models/argent.dart';
import '../../services/argent_client.dart';
import '../../services/regles.dart';
import 'ligne_operation.dart';

/// Les opérations récentes du compte d'épargne, groupées par jour, avec un filtre par famille
/// (dépôts, retraits, tontines, coffres, collectes). Seules les familles présentes sont proposées.
class HistoriqueScreen extends StatefulWidget {
  const HistoriqueScreen({super.key});

  @override
  State<HistoriqueScreen> createState() => _HistoriqueScreenState();
}

class _HistoriqueScreenState extends State<HistoriqueScreen> {
  /// null : toutes les opérations.
  FamilleOperation? _filtre;

  @override
  Widget build(BuildContext context) {
    final argent = ArgentPortee.of(context);
    final c = argent.compte;
    final operations = c?.operations ?? const <OperationClient>[];
    final familles = {for (final op in operations) familleOperation(op.type)};
    final proposees = [for (final f in FamilleOperation.values) if (familles.contains(f) && f != FamilleOperation.autre) f];
    // Un filtre devenu sans objet (après actualisation) revient à « Toutes ».
    final filtre = familles.contains(_filtre) ? _filtre : null;
    final visibles = [for (final op in operations) if (filtre == null || familleOperation(op.type) == filtre) op];

    return AppScrollPage(
      title: context.tr('Historique', "History"),
      onRefresh: argent.rafraichir,
      children: [
        if (argent.erreur != null) appErreur(argent.erreur),
        if (c != null && c.retraitsEnValidation.isNotEmpty) ...[
          Apparition(child: _EnValidation(retraits: c.retraitsEnValidation)),
          vGap(AppSpace.l),
        ],
        if (c == null && argent.chargement)
          const Padding(padding: EdgeInsets.all(24), child: Center(child: CircularProgressIndicator()))
        else if (operations.isEmpty)
          appCard(EmptyState(
            icon: AppIcones.historique,
            title: context.tr('Aucune opération', "No transactions"),
            message: context.tr('Vos dépôts et retraits apparaîtront ici.', "Your deposits and withdrawals will appear here."),
          ))
        else ...[
          if (proposees.length > 1) ...[
            SingleChildScrollView(
              scrollDirection: Axis.horizontal,
              clipBehavior: Clip.none,
              child: Row(
                children: [
                  for (final (i, f) in [null, ...proposees].indexed) ...[
                    if (i > 0) const SizedBox(width: AppSpace.s),
                    PuceChoix(
                      texte: f?.libelle(context) ?? context.tr('Toutes', 'All'),
                      choisi: f == filtre,
                      onTap: () => setState(() => _filtre = f),
                    ),
                  ],
                ],
              ),
            ),
            vGap(AppSpace.s),
          ],
          // Changement de filtre : la liste se remplace en fondu.
          AnimatedSwitcher(
            duration: Mouvement.reduit(context) ? Duration.zero : Mouvement.moyen,
            switchInCurve: Mouvement.pose,
            child: Column(
              key: ValueKey(filtre),
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                for (final (i, (jour, ops)) in _parJour(visibles).indexed)
                  Apparition(rang: i, child: _Jour(titre: jour, operations: ops)),
              ],
            ),
          ),
        ],
      ],
    );
  }

  /// Opérations (déjà triées, la plus récente d'abord) regroupées par jour, dans l'ordre.
  static List<(String, List<OperationClient>)> _parJour(List<OperationClient> ops) {
    final groupes = <(String, List<OperationClient>)>[];
    for (final op in ops) {
      final jour = jourRelatif(op.date);
      if (groupes.isEmpty || groupes.last.$1 != jour) groupes.add((jour, []));
      groupes.last.$2.add(op);
    }
    return groupes;
  }
}

class _Jour extends StatelessWidget {
  final String titre;
  final List<OperationClient> operations;
  const _Jour({required this.titre, required this.operations});

  @override
  Widget build(BuildContext context) => Column(
    crossAxisAlignment: CrossAxisAlignment.start,
    children: [
      Padding(
        padding: const EdgeInsets.fromLTRB(AppSpace.xs, AppSpace.l, AppSpace.xs, AppSpace.s),
        child: Text(
          titre.toUpperCase(),
          style: TextStyle(fontSize: 12, fontWeight: FontWeight.w700, letterSpacing: .7, color: Theme.of(context).colorScheme.onSurfaceVariant),
        ),
      ),
      appCard(
        Column(
          children: [
            for (final (i, op) in operations.indexed) ...[
              if (i > 0) Divider(height: 1, color: Theme.of(context).colorScheme.outlineVariant),
              LigneOperation(op: op, heureSeule: true),
            ],
          ],
        ),
        padding: const EdgeInsets.symmetric(horizontal: AppSpace.l, vertical: AppSpace.xs),
      ),
    ],
  );
}

/// Retraits au-delà du seuil, en attente de la double validation de l'établissement.
class _EnValidation extends StatelessWidget {
  final List<RetraitEnValidation> retraits;
  const _EnValidation({required this.retraits});

  @override
  Widget build(BuildContext context) => Container(
    padding: const EdgeInsets.all(AppSpace.l),
    decoration: BoxDecoration(color: Theme.of(context).colorScheme.primaryContainer, borderRadius: BorderRadius.circular(20)),
    child: Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Row(
          children: [
            Icon(AppIcones.enAttente, size: 20, color: Theme.of(context).colorScheme.primary),
            SizedBox(width: AppSpace.s),
            Expanded(child: Text('En attente de votre établissement', style: TextStyle(fontWeight: FontWeight.w700, fontSize: 14, color: Theme.of(context).colorScheme.onSurface))),
          ],
        ),
        vGap(AppSpace.s),
        for (final v in retraits)
          Padding(
            padding: const EdgeInsets.symmetric(vertical: 3),
            child: Row(
              children: [
                Expanded(child: Text('Retrait demandé le ${dateHeureCourte(v.demandeLe)}', style: TextStyle(fontSize: 13, color: Theme.of(context).colorScheme.onSurface))),
                Text(fcfa(v.montant), style: TextStyle(fontSize: 13, fontWeight: FontWeight.w800, color: Theme.of(context).colorScheme.onSurface, fontFeatures: [FontFeature.tabularFigures()])),
              ],
            ),
          ),
        vGap(AppSpace.xs),
        Text('Au-delà d’un certain montant, deux personnes de votre établissement valident le retrait.',
            style: TextStyle(fontSize: 12, color: Theme.of(context).colorScheme.onSurfaceVariant, height: 1.4)),
      ],
    ),
  );
}
