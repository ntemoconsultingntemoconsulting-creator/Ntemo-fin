import 'package:flutter/material.dart';
import '../../core/app_theme.dart';
import '../../core/widgets/app_widgets.dart';
import '../savings/save_screen.dart';
import '../withdrawals/withdraw_screen.dart';
import '../argent/historique_screen.dart';
import '../argent/ligne_operation.dart';
import '../../models/argent.dart';
import '../../services/argent_client.dart';
import '../../services/regles.dart';
import '../vaults/coffre_carte.dart';
import '../vaults/coffre_screen.dart';
import '../vaults/vaults_screen.dart';
import '../tontines/tontine_screen.dart';
import '../tontines/tontine_detail_screen.dart';
import '../../services/tontines_suivi.dart';
import '../identity/identity_screen.dart';
import '../../services/session.dart';

class HomeScreen extends StatelessWidget {
  const HomeScreen({super.key});

  void _open(BuildContext context, Widget page) =>
    Navigator.push(context, MaterialPageRoute(builder: (_) => page));

  @override
  Widget build(BuildContext context) {
    final session = SessionClient.of(context);
    final f = session.fiche;
    final argent = ArgentPortee.of(context);
    final c = argent.compte;
    final ouvert = c?.ouvert == true;
    String montant(int Function(CompteClient) lire) => ouvert ? fcfa(lire(c!)) : '— FCFA';
    return AppScrollPage(
    title: 'Accueil',
    onRefresh: argent.rafraichir,
    children: [
      Text('Bonjour ${f.prenoms.split(' ').first}', style: const TextStyle(
        fontSize: 22, color: AppColors.navy, fontWeight: FontWeight.w800,
      )),
      const Text('Votre épargne, vos projets, notre priorité.',
        style: TextStyle(color: AppColors.muted, fontSize: 12)),
      vGap(16),
      appCard(Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
        const Text('Solde total épargné', style: TextStyle(color: Colors.white70, fontSize: 12)),
        Text(montant((x) => x.total), style: const TextStyle(
          color: Colors.white, fontSize: 28, fontWeight: FontWeight.w800,
        )),
        vGap(12),
        Row(children: [
          Expanded(child: _BalancePlaceholder(label: 'Disponible', valeur: montant((x) => x.solde))),
          Expanded(child: _BalancePlaceholder(label: 'Dans les coffres', valeur: montant((x) => x.coffres))),
        ]),
        vGap(8),
        Text(f.numeroCompte == null
            ? 'Fonds détenus par votre établissement financier.'
            : 'Compte d’épargne n° ${f.numeroCompte}, détenu par votre établissement.',
          style: const TextStyle(color: Colors.white70, fontSize: 10)),
      ]), color: AppColors.navy),
      if (f.niveauKyc < 2) ...[
        vGap(12),
        _bandeauIdentite(context, session),
      ],
      sectionTitle('Accès rapides'),
      Row(children: [
        _quick(context, Icons.south_west, 'Déposer', const SaveScreen()),
        _quick(context, Icons.north_east, 'Retirer', const WithdrawScreen()),
        _quick(context, Icons.lock_outline, 'Coffre', const VaultsScreen()),
        _quick(context, Icons.groups_outlined, 'Tontine', const TontineScreen()),
      ]),
      if (ouvert) ...[
        sectionTitle('Dernières opérations'),
        appCard(c!.operations.isEmpty
            ? const EmptyState(
                icon: Icons.receipt_long_outlined,
                title: 'Aucune opération',
                message: 'Faites votre premier dépôt avec « Déposer ».',
              )
            : Column(children: [
                for (final (i, op) in c.operations.take(3).indexed) ...[
                  if (i > 0) const Divider(height: 1, color: AppColors.line),
                  LigneOperation(op: op),
                ],
                Align(
                  alignment: Alignment.centerRight,
                  child: TextButton(onPressed: () => _open(context, const HistoriqueScreen()), child: const Text('Tout l’historique')),
                ),
              ])),
      ],
      if (argent.erreur != null) ...[vGap(8), appErreur(argent.erreur)],
      sectionTitle('Mes coffres', action: 'Voir tout', onAction: () => _open(context, const VaultsScreen())),
      if (c != null && c.listeCoffres.isNotEmpty)
        for (final k in c.listeCoffres.take(2)) CoffreCarte(coffre: k, onTap: () => _open(context, CoffreScreen(coffreId: k.id)))
      else
        appCard(EmptyState(
          icon: Icons.lock_outline,
          title: 'Aucun coffre pour l’instant',
          message: c?.ouvert == true
              ? 'Mettez de côté pour un projet : maison, études, voyage… Ouvrez « Mes coffres » pour en créer un.'
              : 'Vous pourrez créer des coffres dès que votre compte d’épargne sera ouvert.',
        )),
      sectionTitle('Prochaine cotisation'),
      _prochaineCotisation(context),
    ],
  );
  }

  /// Cotisation de tontine la plus proche (ou en retard), avec accès direct à la tontine.
  Widget _prochaineCotisation(BuildContext context) {
    final p = TontinesPortee.maybeOf(context)?.donnees?.prochaineCotisation;
    if (p == null) {
      return appCard(const EmptyState(
        icon: Icons.event_available_outlined,
        title: 'Aucune cotisation à venir',
        message: 'Les cotisations de vos tontines en cours apparaîtront ici.',
      ));
    }
    final enRetard = p.cotisation.statut == 'EN_RETARD';
    return appCard(Row(children: [
      Icon(enRetard ? Icons.warning_amber_rounded : Icons.event_outlined, color: enRetard ? const Color(0xFFB42318) : AppColors.blue),
      const SizedBox(width: 10),
      Expanded(child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
        Text('${fcfa(p.tontine.cotisation)} · ${p.tontine.nom}', style: const TextStyle(fontWeight: FontWeight.w800, color: AppColors.navy)),
        Text(enRetard ? 'Tour ${p.cotisation.tour} en retard : payez au plus vite.' : 'Tour ${p.cotisation.tour}, le ${jourLisible(p.cotisation.jour)}',
          style: TextStyle(fontSize: 11, color: enRetard ? const Color(0xFFB42318) : AppColors.muted)),
      ])),
      TextButton(
        onPressed: () => _open(context, TontineDetailScreen(tontineId: p.tontine.id)),
        child: Text(p.cotisation.payable ? 'Payer' : 'Voir'),
      ),
    ]));
  }

  /// Tant que l'identité n'est pas vérifiée, le compte d'épargne n'est pas ouvert : on le dit.
  Widget _bandeauIdentite(BuildContext context, SessionClient session) {
    final d = session.dernierDossier;
    final (titre, texte, action) = session.dossierEnExamen
        ? ('Dossier en cours d’examen', 'Votre établissement vérifie votre identité.', 'Voir')
        : d != null && d.statut == 'A_COMPLETER'
            ? ('Dossier à compléter', d.motif ?? 'Votre établissement demande un complément.', 'Compléter')
            : d != null && d.statut == 'REFUSE'
                ? ('Dossier refusé', d.motif ?? 'Envoyez un nouveau dossier.', 'Recommencer')
                : ('Vérifiez votre identité', 'Pièce d’identité et selfie : votre compte d’épargne sera ouvert par votre établissement.', 'Commencer');
    return appCard(Row(children: [
      const Icon(Icons.verified_user_outlined, color: AppColors.blue),
      const SizedBox(width: 10),
      Expanded(child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
        Text(titre, style: const TextStyle(fontWeight: FontWeight.w800, color: AppColors.navy)),
        Text(texte, style: const TextStyle(fontSize: 11, color: AppColors.muted)),
      ])),
      TextButton(onPressed: () => _open(context, const IdentityScreen()), child: Text(action)),
    ]), color: const Color(0xFFEAF0F8));
  }

  Widget _quick(BuildContext context, IconData icon, String title, Widget page) =>
    Expanded(child: InkWell(
      onTap: () => _open(context, page),
      child: Column(children: [
        CircleAvatar(radius: 24, backgroundColor: const Color(0xFFE5F5EC),
          child: Icon(icon, color: AppColors.green)),
        vGap(5),
        Text(title, style: const TextStyle(fontSize: 10, fontWeight: FontWeight.w600)),
      ]),
    ));
}

class _BalancePlaceholder extends StatelessWidget {
  final String label;
  final String valeur;
  const _BalancePlaceholder({required this.label, required this.valeur});
  @override
  Widget build(BuildContext context) => Column(
    crossAxisAlignment: CrossAxisAlignment.start,
    children: [
      Text(label, style: const TextStyle(color: Colors.white70, fontSize: 11)),
      Text(valeur, style: const TextStyle(
        color: Colors.white, fontSize: 15, fontWeight: FontWeight.w700,
      )),
    ],
  );
}
