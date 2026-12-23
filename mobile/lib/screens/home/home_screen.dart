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
import '../notifications/notifications_screen.dart';
import '../tontines/invitation_tontine_screen.dart';
import '../tontines/tontine_detail_screen.dart';
import '../../services/tontines_suivi.dart';
import '../identity/identity_screen.dart';
import '../../services/session.dart';

class HomeScreen extends StatefulWidget {
  const HomeScreen({super.key});
  @override
  State<HomeScreen> createState() => _HomeScreenState();
}

class _HomeScreenState extends State<HomeScreen> {
  /// Montants masqués (dans un lieu public, par exemple). Le choix vaut pour la session.
  bool _masque = false;

  void _open(BuildContext context, Widget page) => Navigator.push(context, MaterialPageRoute(builder: (_) => page));

  @override
  Widget build(BuildContext context) {
    final session = SessionClient.of(context);
    final f = session.fiche;
    final argent = ArgentPortee.of(context);
    final c = argent.compte;
    final ouvert = c?.ouvert == true;
    String montant(int Function(CompteClient) lire) => !ouvert
        ? '— FCFA'
        : _masque
        ? '••••• FCFA'
        : fcfa(lire(c!));
    return Scaffold(
      body: RefreshIndicator(
        onRefresh: argent.rafraichir,
        child: ListView(
          physics: const AlwaysScrollableScrollPhysics(),
          padding: const EdgeInsets.fromLTRB(16, 16, 16, 28),
          children: [
            Row(
              children: [
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(
                        'Bonjour ${f.prenoms.split(' ').first}',
                        style: const TextStyle(fontSize: 24, color: AppColors.navy, fontWeight: FontWeight.w800),
                      ),
                      const Text('Votre épargne, vos projets, notre priorité.', style: TextStyle(color: AppColors.muted, fontSize: 13)),
                    ],
                  ),
                ),
                const ClocheNotifications(),
                const SizedBox(width: 8),
                IconButton(
                  tooltip: _masque ? 'Afficher les montants' : 'Masquer les montants',
                  onPressed: () => setState(() => _masque = !_masque),
                  style: IconButton.styleFrom(
                    backgroundColor: Colors.white,
                    side: const BorderSide(color: AppColors.line),
                  ),
                  icon: Icon(_masque ? Icons.visibility_off_outlined : Icons.visibility_outlined, color: AppColors.navy),
                ),
              ],
            ),
            vGap(16),
            _CarteSolde(
              total: montant((x) => x.total),
              disponible: montant((x) => x.solde),
              coffres: montant((x) => x.coffres),
              mention: f.numeroCompte == null
                  ? 'Fonds détenus par votre établissement financier.'
                  : 'Compte d’épargne n° ${f.numeroCompte}, détenu par votre établissement.',
              onDeposer: () => _open(context, const SaveScreen()),
              onRetirer: () => _open(context, const WithdrawScreen()),
            ),
            if (f.niveauKyc < 2) ...[vGap(12), _bandeauIdentite(context, session)],
            ..._invitations(context),
            if (ouvert) ...[
              sectionTitle('Dernières opérations', action: 'Tout voir', onAction: () => _open(context, const HistoriqueScreen())),
              appCard(
                c!.operations.isEmpty
                    ? const EmptyState(
                        icon: Icons.receipt_long_outlined,
                        title: 'Aucune opération',
                        message: 'Faites votre premier dépôt avec « Déposer ».',
                      )
                    : Column(
                        children: [
                          for (final (i, op) in c.operations.take(3).indexed) ...[
                            if (i > 0) const Divider(height: 1, color: AppColors.line),
                            LigneOperation(op: op),
                          ],
                        ],
                      ),
              ),
            ],
            if (argent.erreur != null) ...[vGap(8), appErreur(argent.erreur)],
            sectionTitle('Mes coffres', action: 'Tout voir', onAction: () => _open(context, const VaultsScreen())),
            if (c != null && c.listeCoffres.isNotEmpty)
              for (final k in c.listeCoffres.take(2))
                CoffreCarte(
                  coffre: k,
                  onTap: () => _open(context, CoffreScreen(coffreId: k.id)),
                )
            else
              appCard(
                EmptyState(
                  icon: Icons.savings_outlined,
                  title: 'Aucun coffre pour l’instant',
                  message: c?.ouvert == true
                      ? 'Mettez de côté pour un projet : maison, études, voyage… Ouvrez « Mes coffres » pour en créer un.'
                      : 'Vous pourrez créer des coffres dès que votre compte d’épargne sera ouvert.',
                ),
              ),
            sectionTitle('Prochaine cotisation'),
            _prochaineCotisation(context),
          ],
        ),
      ),
    );
  }

  /// Invitations à des tontines reçues par numéro : en évidence, juste sous le solde.
  List<Widget> _invitations(BuildContext context) {
    final invitations = TontinesPortee.maybeOf(context)?.donnees?.invitations ?? const [];
    if (invitations.isEmpty) return const [];
    return [
      sectionTitle(invitations.length == 1 ? 'Invitation à une tontine' : 'Invitations à des tontines (${invitations.length})'),
      for (final i in invitations.take(2)) CarteInvitation(invitation: i, onTap: () => _open(context, InvitationTontineScreen(invitation: i))),
      if (invitations.length > 2)
        Text('Et ${invitations.length - 2} autre${invitations.length > 3 ? 's' : ''} dans l’onglet Tontines.',
            style: const TextStyle(fontSize: 12, color: AppColors.muted)),
    ];
  }

  /// Cotisation de tontine la plus proche (ou en retard), avec accès direct à la tontine.
  Widget _prochaineCotisation(BuildContext context) {
    final p = TontinesPortee.maybeOf(context)?.donnees?.prochaineCotisation;
    if (p == null) {
      return appCard(
        const EmptyState(
          icon: Icons.event_available_outlined,
          title: 'Aucune cotisation à venir',
          message: 'Les cotisations de vos tontines en cours apparaîtront ici.',
        ),
      );
    }
    final enRetard = p.cotisation.statut == 'EN_RETARD';
    return appCard(
      Row(
        children: [
          Icon(enRetard ? Icons.warning_amber_rounded : Icons.event_outlined, color: enRetard ? const Color(0xFFB42318) : AppColors.blue),
          const SizedBox(width: 10),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  '${fcfa(p.tontine.cotisation)} · ${p.tontine.nom}',
                  style: const TextStyle(fontWeight: FontWeight.w800, color: AppColors.navy),
                ),
                Text(
                  enRetard
                      ? 'Tour ${p.cotisation.tour} en retard : payez au plus vite.'
                      : 'Tour ${p.cotisation.tour}, le ${jourLisible(p.cotisation.jour)}',
                  style: TextStyle(fontSize: 11, color: enRetard ? const Color(0xFFB42318) : AppColors.muted),
                ),
              ],
            ),
          ),
          TextButton(
            onPressed: () => _open(context, TontineDetailScreen(tontineId: p.tontine.id)),
            child: Text(p.cotisation.payable ? 'Payer' : 'Voir'),
          ),
        ],
      ),
    );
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
        : ('Ouvrez votre compte d’épargne', 'Choisissez votre établissement, puis envoyez votre pièce d’identité et un selfie.', 'Ouvrir');
    return appCard(
      Row(
        children: [
          const Icon(Icons.verified_user_outlined, color: AppColors.blue),
          const SizedBox(width: 10),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  titre,
                  style: const TextStyle(fontWeight: FontWeight.w800, color: AppColors.navy),
                ),
                Text(texte, style: const TextStyle(fontSize: 11, color: AppColors.muted)),
              ],
            ),
          ),
          TextButton(onPressed: () => _open(context, const IdentityScreen()), child: Text(action)),
        ],
      ),
      color: const Color(0xFFEAF0F8),
    );
  }
}

/// Carte du solde : dégradé de la marque, total, disponible et coffres, puis les deux actions du
/// quotidien.
class _CarteSolde extends StatelessWidget {
  final String total;
  final String disponible;
  final String coffres;
  final String mention;
  final VoidCallback onDeposer;
  final VoidCallback onRetirer;
  const _CarteSolde({
    required this.total,
    required this.disponible,
    required this.coffres,
    required this.mention,
    required this.onDeposer,
    required this.onRetirer,
  });

  @override
  Widget build(BuildContext context) => Container(
    decoration: BoxDecoration(
      borderRadius: BorderRadius.circular(24),
      gradient: const LinearGradient(
        begin: Alignment.topLeft,
        end: Alignment.bottomRight,
        colors: [AppColors.navy, AppColors.blue, Color(0xFF1C6FE0)],
      ),
      boxShadow: const [BoxShadow(color: Color(0x330045BE), blurRadius: 24, offset: Offset(0, 10))],
    ),
    clipBehavior: Clip.antiAlias,
    child: Stack(
      children: [
        // Cercles décoratifs, comme l'en-tête des écrans de connexion.
        Positioned(right: -40, top: -50, child: _cercle(150, .07)),
        Positioned(right: 40, bottom: -70, child: _cercle(130, .05)),
        Padding(
          padding: const EdgeInsets.fromLTRB(20, 20, 20, 18),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              const Text('Solde total épargné', style: TextStyle(color: Colors.white70, fontSize: 13)),
              vGap(2),
              FittedBox(
                fit: BoxFit.scaleDown,
                alignment: Alignment.centerLeft,
                child: Text(
                  total,
                  style: const TextStyle(color: Colors.white, fontSize: 32, fontWeight: FontWeight.w800),
                ),
              ),
              vGap(14),
              Row(
                children: [
                  Expanded(
                    child: _BalancePlaceholder(label: 'Disponible', valeur: disponible),
                  ),
                  Container(width: 1, height: 34, color: Colors.white24),
                  const SizedBox(width: 14),
                  Expanded(
                    child: _BalancePlaceholder(label: 'Dans les coffres', valeur: coffres),
                  ),
                ],
              ),
              vGap(18),
              Row(
                children: [
                  Expanded(
                    child: FilledButton.icon(
                      style: FilledButton.styleFrom(backgroundColor: Colors.white, foregroundColor: AppColors.blue),
                      onPressed: onDeposer,
                      icon: const Icon(Icons.south_west_rounded, size: 20),
                      label: const Text('Déposer'),
                    ),
                  ),
                  const SizedBox(width: 10),
                  Expanded(
                    child: OutlinedButton.icon(
                      style: OutlinedButton.styleFrom(
                        foregroundColor: Colors.white,
                        side: const BorderSide(color: Colors.white54),
                      ),
                      onPressed: onRetirer,
                      icon: const Icon(Icons.north_east_rounded, size: 20),
                      label: const Text('Retirer'),
                    ),
                  ),
                ],
              ),
              vGap(12),
              Text(mention, style: const TextStyle(color: Colors.white70, fontSize: 11)),
            ],
          ),
        ),
      ],
    ),
  );

  static Widget _cercle(double taille, double opacite) => Container(
    width: taille,
    height: taille,
    decoration: BoxDecoration(
      shape: BoxShape.circle,
      color: Colors.white.withValues(alpha: opacite),
    ),
  );
}

class _BalancePlaceholder extends StatelessWidget {
  final String label;
  final String valeur;
  const _BalancePlaceholder({required this.label, required this.valeur});
  @override
  Widget build(BuildContext context) => Column(
    crossAxisAlignment: CrossAxisAlignment.start,
    children: [
      Text(label, style: const TextStyle(color: Colors.white70, fontSize: 12)),
      Text(
        valeur,
        style: const TextStyle(color: Colors.white, fontSize: 16, fontWeight: FontWeight.w800),
      ),
    ],
  );
}
