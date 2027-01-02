import '../../core/preferences_app.dart';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';

import '../../core/app_icones.dart';
import '../../core/app_theme.dart';
import '../../core/widgets/app_widgets.dart';
import '../../core/widgets/carte_ntemo.dart';
import '../../core/widgets/illustrations.dart';
import '../../core/widgets/module_accueil.dart';
import '../../core/widgets/mouvement.dart';
import '../../models/argent.dart';
import '../../services/argent_client.dart';
import '../../services/regles.dart';
import '../identity/identity_screen.dart';
import '../savings/save_screen.dart';
import '../support/nouvelle_reclamation_screen.dart';
import 'ligne_operation.dart';
import 'releves_screen.dart';

/// Les opérations du compte d'épargne : ce qui est entré et sorti ce mois-ci, puis la liste groupée
/// par jour, avec un filtre par famille (seules les familles présentes sont proposées). Une
/// opération touchée ouvre son reçu.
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
    final titre = context.tr('Mes opérations', 'My transactions');
    var rang = 0;
    Widget bloc(Widget enfant) => Apparition(rang: rang++, child: enfant);

    if (c == null && argent.chargement) {
      return PageOnglet(titre: titre, children: const [
        Padding(padding: EdgeInsets.only(top: 80), child: Center(child: CircularProgressIndicator())),
      ]);
    }

    if (c != null && !c.ouvert) {
      return PageOnglet(titre: titre, children: [
        ModuleCompteFerme(
          icone: AppIcones.historique,
          description: context.tr('Vérifiez votre identité pour ouvrir votre compte d’épargne : vos dépôts, retraits et reçus apparaîtront ici.', 'Verify your identity to open your savings account: your deposits, withdrawals and receipts will appear here.'),
          ouvrirIdentite: () => Navigator.of(context).push(MaterialPageRoute(builder: (_) => const IdentityScreen())),
        ),
      ]);
    }

    // Aucune opération : l'illustration et le premier geste, plutôt qu'une liste vide.
    if (operations.isEmpty) {
      return PageOnglet(titre: titre, onRefresh: argent.rafraichir, children: [
        if (argent.erreur != null) appErreur(argent.erreur),
        if (c != null && c.retraitsEnValidation.isNotEmpty) ...[bloc(_EnValidation(retraits: c.retraitsEnValidation)), vGap(AppSpace.l)],
        bloc(const Center(child: IllustrationAccueil(sujet: SujetIllustration.operations))),
        bloc(Text(
          context.tr('Aucune opération', 'No transactions'),
          style: TextStyle(fontSize: 12.5, fontWeight: FontWeight.w700, letterSpacing: .3, color: Theme.of(context).colorScheme.primary),
        )),
        vGap(AppSpace.xs),
        bloc(Text(
          context.tr('Votre argent, au fil des jours', 'Your money, day by day'),
          style: AppTexte.titreEcran.copyWith(fontSize: 24, color: Theme.of(context).colorScheme.onSurface),
        )),
        vGap(AppSpace.s),
        bloc(Text(
          context.tr(
            'Vos dépôts et retraits apparaîtront ici, avec vos cotisations de tontine, vos coffres et vos dons, chacun avec son reçu.',
            'Your deposits and withdrawals will appear here, along with tontine payments, vaults and donations, each with its receipt.',
          ),
          style: TextStyle(fontSize: 14, height: 1.45, color: Theme.of(context).colorScheme.onSurfaceVariant),
        )),
        if (c?.ouvert == true) ...[
          vGap(AppSpace.xl),
          bloc(appButton(context.tr('Faire mon premier dépôt', 'Make my first deposit'),
              onPressed: () => Navigator.of(context).push(MaterialPageRoute(builder: (_) => const SaveScreen())))),
        ],
      ]);
    }

    final maintenant = DateTime.now();
    final duMois = [for (final op in operations) if (!op.echouee && op.date.year == maintenant.year && op.date.month == maintenant.month) op];
    final entrees = duMois.where((op) => op.effet > 0).fold<int>(0, (t, op) => t + op.effet);
    final sorties = duMois.where((op) => op.effet < 0).fold<int>(0, (t, op) => t - op.effet);

    return PageOnglet(
      titre: titre,
      actionIcone: AppIcones.releve,
      actionLibelle: context.tr('Relevés de compte', 'Account statements'),
      onAction: () => Navigator.of(context).push(MaterialPageRoute(builder: (_) => const RelevesScreen())),
      sousTitre: '${operations.length} opération${operations.length > 1 ? 's' : ''} récente${operations.length > 1 ? 's' : ''}',
      onRefresh: argent.rafraichir,
      children: [
        if (argent.erreur != null) appErreur(argent.erreur),
        if (entrees + sorties > 0) ...[
          bloc(_Mois(mois: moisLisible(maintenant), entrees: entrees, sorties: sorties, solde: c?.solde)),
          vGap(AppSpace.l),
        ],
        if (c != null && c.retraitsEnValidation.isNotEmpty) ...[
          bloc(_EnValidation(retraits: c.retraitsEnValidation)),
          vGap(AppSpace.l),
        ],
        if (proposees.length > 1) ...[
          bloc(SingleChildScrollView(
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
          )),
          vGap(AppSpace.xs),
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
                Apparition(rang: i + rang, child: _Jour(titre: jour, operations: ops)),
            ],
          ),
        ),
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

/// Le mois en cours en carte NTÊMO Fin : ce qui est entré, ce qui est sorti, et leur part.
class _Mois extends StatelessWidget {
  final String mois;
  final int entrees;
  final int sorties;
  final int? solde;
  const _Mois({required this.mois, required this.entrees, required this.sorties, this.solde});

  @override
  Widget build(BuildContext context) {
    final total = entrees + sorties;
    final part = total == 0 ? .5 : entrees / total;
    Widget colonne(String libelle, int montant, IconData icone, Color pastille) => Expanded(
          child: Semantics(
            label: '$libelle : ${fcfa(montant)}',
            excludeSemantics: true,
            child: Row(children: [
              Container(
                width: 34,
                height: 34,
                decoration: BoxDecoration(color: Colors.white.withValues(alpha: .16), shape: BoxShape.circle),
                child: Icon(icone, size: 17, color: pastille),
              ),
              const SizedBox(width: AppSpace.s),
              Expanded(
                child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                  Text(libelle, style: const TextStyle(color: blanc85, fontSize: 11.5)),
                  FittedBox(
                    fit: BoxFit.scaleDown,
                    alignment: Alignment.centerLeft,
                    child: MontantAnime(valeur: montant, style: AppTexte.montant(17, couleur: Colors.white)),
                  ),
                ]),
              ),
            ]),
          ),
        );
    return CarteNtemo(
      couleurs: CarteNtemo.ardoise,
      proportions: false,
      entete: EnteteCarte(icone: AppIcones.calendrier, texte: '${context.tr('Ce mois-ci', 'This month')} · $mois'),
      child: Padding(
        padding: const EdgeInsets.only(top: AppSpace.l),
        child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
          Row(children: [
            colonne(context.tr('Entré', 'In'), entrees, AppIcones.depot, const Color(0xFF8FE3A8)),
            const SizedBox(width: AppSpace.m),
            colonne(context.tr('Sorti', 'Out'), sorties, AppIcones.retrait, const Color(0xFFFFC08A)),
          ]),
          vGap(AppSpace.m),
          // Part des entrées (vert) et des sorties (orange) du mois.
          ExcludeSemantics(
            child: ClipRRect(
              borderRadius: BorderRadius.circular(4),
              child: SizedBox(
                height: 6,
                child: Row(children: [
                  if (entrees > 0) Expanded(flex: (part * 1000).round().clamp(1, 1000), child: const ColoredBox(color: Color(0xFF8FE3A8))),
                  if (entrees > 0 && sorties > 0) const SizedBox(width: 2),
                  if (sorties > 0) Expanded(flex: ((1 - part) * 1000).round().clamp(1, 1000), child: const ColoredBox(color: Color(0xFFFFC08A))),
                ]),
              ),
            ),
          ),
          if (solde != null) ...[
            vGap(AppSpace.m),
            Text('${context.tr('Solde disponible', 'Available balance')} : ${fcfa(solde!)}',
                style: const TextStyle(color: blanc85, fontSize: 12.5, fontWeight: FontWeight.w600)),
          ],
        ]),
      ),
    );
  }
}

class _Jour extends StatelessWidget {
  final String titre;
  final List<OperationClient> operations;
  const _Jour({required this.titre, required this.operations});

  @override
  Widget build(BuildContext context) {
    final palette = Theme.of(context).colorScheme;
    final net = operations.where((op) => !op.echouee).fold<int>(0, (t, op) => t + op.effet);
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Padding(
          padding: const EdgeInsets.fromLTRB(AppSpace.xs, AppSpace.l, AppSpace.xs, AppSpace.s),
          child: Row(children: [
            Expanded(
              child: Text(
                titre.toUpperCase(),
                style: TextStyle(fontSize: 12, fontWeight: FontWeight.w700, letterSpacing: .7, color: palette.onSurfaceVariant),
              ),
            ),
            if (net != 0 && operations.length > 1)
              Text(
                '${net > 0 ? '+' : '−'} ${fcfa(net.abs())}',
                style: TextStyle(fontSize: 12, fontWeight: FontWeight.w700, color: palette.onSurfaceVariant, fontFeatures: const [FontFeature.tabularFigures()]),
              ),
          ]),
        ),
        Container(
          decoration: BoxDecoration(color: palette.surfaceContainerLow, borderRadius: BorderRadius.circular(20)),
          clipBehavior: Clip.antiAlias,
          child: Column(
            children: [
              for (final (i, op) in operations.indexed) ...[
                if (i > 0) Divider(height: 1, indent: 68, endIndent: AppSpace.l, color: palette.outlineVariant),
                Material(
                  type: MaterialType.transparency,
                  child: InkWell(
                    onTap: () => _recu(context, op),
                    child: Padding(
                      padding: const EdgeInsets.symmetric(horizontal: AppSpace.l, vertical: AppSpace.xs),
                      child: LigneOperation(op: op, heureSeule: true),
                    ),
                  ),
                ),
              ],
            ],
          ),
        ),
      ],
    );
  }
}

/// Reçu d'une opération, dans une feuille : montant, statut, détail et référence copiable.
Future<void> _recu(BuildContext context, OperationClient op) {
  HapticFeedback.selectionClick();
  return showModalBottomSheet(
    context: context,
    showDragHandle: true,
    isScrollControlled: true,
    builder: (c) => _Recu(op: op),
  );
}

class _Recu extends StatelessWidget {
  final OperationClient op;
  const _Recu({required this.op});

  @override
  Widget build(BuildContext context) {
    final palette = Theme.of(context).colorScheme;
    final (icone, couleur, fond) = apparenceOperation(op.type);
    final credit = op.effet > 0;
    final (statut, teinte) = op.echouee
        ? (context.tr('Échouée', 'Failed'), palette.error)
        : op.enCours
            ? (context.tr('En cours', 'Pending'), palette.primary)
            : (context.tr('Réussie', 'Completed'), AppColors.green);
    Widget ligne(String libelle, String valeur, {bool copiable = false}) => Padding(
          padding: const EdgeInsets.symmetric(vertical: 9),
          child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
            Expanded(child: Text(libelle, style: TextStyle(fontSize: 13.5, color: palette.onSurfaceVariant))),
            const SizedBox(width: AppSpace.m),
            Flexible(
              flex: 2,
              child: Text(valeur,
                  textAlign: TextAlign.right,
                  style: TextStyle(fontSize: 13.5, fontWeight: FontWeight.w600, color: palette.onSurface, fontFeatures: const [FontFeature.tabularFigures()])),
            ),
            if (copiable)
              Padding(
                padding: const EdgeInsets.only(left: 4),
                child: InkWell(
                  borderRadius: BorderRadius.circular(20),
                  onTap: () async {
                    final messager = ScaffoldMessenger.of(context);
                    final message = context.tr('Référence copiée.', 'Reference copied.');
                    await Clipboard.setData(ClipboardData(text: valeur));
                    if (messager.mounted) messager.showSnackBar(SnackBar(content: Text(message)));
                  },
                  child: Tooltip(
                    message: context.tr('Copier la référence', 'Copy reference'),
                    child: Padding(padding: const EdgeInsets.all(2), child: Icon(AppIcones.copier, size: 17, color: palette.primary)),
                  ),
                ),
              ),
          ]),
        );
    return SafeArea(
      // Défilable : le reçu reste entier sur un petit écran.
      child: SingleChildScrollView(
        padding: const EdgeInsets.fromLTRB(AppSpace.xl, 0, AppSpace.xl, AppSpace.xl),
        child: Column(mainAxisSize: MainAxisSize.min, children: [
          Container(
            width: 60,
            height: 60,
            decoration: BoxDecoration(color: fond, shape: BoxShape.circle),
            child: Icon(icone, size: 28, color: couleur),
          ),
          vGap(AppSpace.m),
          Text(op.libelle, textAlign: TextAlign.center, style: TextStyle(fontSize: 15, fontWeight: FontWeight.w600, color: palette.onSurface)),
          vGap(AppSpace.xs),
          FittedBox(
            fit: BoxFit.scaleDown,
            child: Text(
              '${credit ? '+' : '−'} ${fcfa(op.effet.abs())}',
              style: AppTexte.montant(30, couleur: op.echouee ? palette.onSurfaceVariant : palette.onSurface).copyWith(
                decoration: op.echouee ? TextDecoration.lineThrough : null,
              ),
            ),
          ),
          vGap(AppSpace.s),
          appPill(statut, color: teinte),
          vGap(AppSpace.l),
          Container(
            padding: const EdgeInsets.symmetric(horizontal: AppSpace.l, vertical: AppSpace.xs),
            decoration: BoxDecoration(color: palette.surfaceContainerLow, borderRadius: BorderRadius.circular(18)),
            child: Column(children: [
              ligne(context.tr('Date', 'Date'), '${jourRelatif(op.date)} · ${heureCourte(op.date)}'),
              if (op.operateur != null) ligne(context.tr('Opérateur', 'Provider'), libellesOperateur[op.operateur] ?? op.operateur!),
              if (op.montant != op.effet.abs()) ligne(context.tr('Montant', 'Amount'), fcfa(op.montant)),
              if (op.frais > 0) ligne(context.tr('Frais', 'Fee'), fcfa(op.frais)),
              if (op.echouee && op.motif != null) ligne(context.tr('Motif', 'Reason'), op.motif!),
              ligne(context.tr('Référence', 'Reference'), op.id, copiable: true),
            ]),
          ),
          if (op.echouee && op.effet < 0) ...[
            vGap(AppSpace.m),
            Text(context.tr('Le montant vous a été restitué.', 'The amount was returned to you.'),
                textAlign: TextAlign.center, style: TextStyle(fontSize: 12.5, color: palette.onSurfaceVariant)),
          ],
          vGap(AppSpace.m),
          // Un souci avec cette opération : réclamation au support, l'opération déjà indiquée.
          TextButton.icon(
            onPressed: () {
              final nav = Navigator.of(context);
              nav.pop();
              nav.push(MaterialPageRoute(builder: (_) => NouvelleReclamationScreen(categorie: 'OPERATION', operation: op)));
            },
            icon: const Icon(AppIcones.conseil, size: 18),
            label: Text(context.tr('Signaler un problème', 'Report a problem')),
          ),
        ]),
      ),
    );
  }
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
