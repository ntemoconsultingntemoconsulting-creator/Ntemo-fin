import 'package:flutter/material.dart';

import '../../core/app_theme.dart';
import '../../core/widgets/app_widgets.dart';
import '../../models/collecte.dart';
import '../../services/argent_client.dart';
import '../../services/client_service.dart';
import '../../services/regles.dart';
import '../identity/identity_screen.dart';
import 'collecte_detail_screen.dart';
import 'contribuer_screen.dart';
import 'nouvelle_collecte_screen.dart';

/// Collectes du client [COT-01..06] : celles qu'il gère (trésorier, validateur) ou auxquelles il a
/// contribué ; création, et contribution avec un code d'invitation.
class CollectesScreen extends StatefulWidget {
  const CollectesScreen({super.key});
  @override
  State<CollectesScreen> createState() => _CollectesScreenState();
}

class _CollectesScreenState extends State<CollectesScreen> {
  List<Collecte>? _collectes;
  String? _erreur;
  bool _demande = false;

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    // Chargé à la première visite de l'onglet (construit seulement à ce moment), une fois le compte ouvert.
    if (!_demande && ArgentPortee.of(context).compte?.ouvert == true) {
      _demande = true;
      WidgetsBinding.instance.addPostFrameCallback((_) => _charger());
    }
  }

  Future<void> _charger() async {
    try {
      final l = await ClientService.instance.collectes();
      if (mounted) {
        setState(() {
          _collectes = l;
          _erreur = null;
        });
      }
    } on ErreurApp catch (e) {
      if (mounted) setState(() => _erreur = e.message);
    }
  }

  Future<void> _ouvrir(Widget page) async {
    await Navigator.of(context).push(MaterialPageRoute(builder: (_) => page));
    // Au retour : contributions, retraits ou nouvelle collecte à prendre en compte.
    if (mounted) _charger();
  }

  @override
  Widget build(BuildContext context) {
    final compte = ArgentPortee.of(context).compte;
    const titre = 'Mes collectes';
    if (compte != null && !compte.ouvert) {
      return AppScrollPage(title: titre, children: [
        appCard(const EmptyState(
          icon: Icons.lock_outline,
          title: 'Compte pas encore ouvert',
          message: 'Vous pourrez contribuer à une collecte ou en créer une dès que votre établissement aura vérifié votre identité.',
        )),
        vGap(12),
        appButton('Vérifier mon identité', onPressed: () => _ouvrir(const IdentityScreen())),
      ]);
    }
    final l = _collectes;
    if (l == null) {
      return AppPage(
        title: titre,
        child: Center(
          child: _erreur == null
              ? const CircularProgressIndicator()
              : Padding(
                  padding: const EdgeInsets.all(16),
                  child: Column(mainAxisSize: MainAxisSize.min, children: [
                    appErreur(_erreur),
                    TextButton(onPressed: _charger, child: const Text('Réessayer')),
                  ]),
                ),
        ),
      );
    }
    final aDecider = l.fold<int>(0, (n, c) => n + c.aDecider.length);
    return AppScrollPage(
      title: titre,
      onRefresh: _charger,
      bottom: Column(mainAxisSize: MainAxisSize.min, children: [
        SizedBox(
          width: double.infinity,
          child: OutlinedButton.icon(
            onPressed: () => _ouvrir(const ContribuerScreen()),
            icon: const Icon(Icons.vpn_key_outlined, size: 18),
            label: const Text('Contribuer avec un code'),
            style: OutlinedButton.styleFrom(minimumSize: const Size.fromHeight(48)),
          ),
        ),
        vGap(8),
        appButton('Créer une collecte', onPressed: () => _ouvrir(const NouvelleCollecteScreen())),
      ]),
      children: [
        if (aDecider > 0)
          Padding(
            padding: const EdgeInsets.only(bottom: 10),
            child: appCard(Row(children: [
              const Icon(Icons.how_to_reg_outlined, color: AppColors.blue),
              const SizedBox(width: 10),
              Expanded(
                child: Text('$aDecider retrait${aDecider > 1 ? 's' : ''} à valider en tant que validateur.',
                    style: const TextStyle(color: AppColors.navy, fontWeight: FontWeight.w700, fontSize: 12)),
              ),
            ])),
          ),
        if (l.isEmpty)
          appCard(const EmptyState(
            icon: Icons.volunteer_activism_outlined,
            title: 'Aucune collecte pour l’instant',
            message: 'Une collecte rassemble l’argent de vos proches pour un mariage, un deuil, l’église ou un projet. '
                'Créez-en une, ou contribuez à celle d’un proche avec son code.',
          ))
        else
          for (final c in l) _CarteCollecte(collecte: c, onTap: () => _ouvrir(CollecteDetailScreen(collecte: c))),
        if (_erreur != null) ...[vGap(8), appErreur(_erreur)],
      ],
    );
  }
}

class _CarteCollecte extends StatelessWidget {
  final Collecte collecte;
  final VoidCallback onTap;
  const _CarteCollecte({required this.collecte, required this.onTap});

  @override
  Widget build(BuildContext context) {
    final c = collecte;
    final role = switch (c.role) { 'TRESORIER' => 'Trésorier', 'VALIDATEUR' => 'Validateur', _ => 'Contributeur' };
    final (etiquette, couleur) = c.aDecider.isNotEmpty
        ? ('Retrait à valider', AppColors.blue)
        : c.ouverte
            ? (role, AppColors.green)
            : (statutsCollecte[c.statut] ?? c.statut, AppColors.muted);
    final detail = c.total != null
        ? '${fcfa(c.total!)} collectés${c.objectif != null ? ' sur ${fcfa(c.objectif!)}' : ''}'
        : 'Vous avez donné ${fcfa(c.mesContributions)}';
    return Padding(
      padding: const EdgeInsets.only(bottom: 10),
      child: Semantics(
        button: true,
        label: '${c.titre}. $etiquette. $detail.',
        onTap: onTap,
        excludeSemantics: true,
        child: InkWell(
          borderRadius: BorderRadius.circular(16),
          onTap: onTap,
          child: appCard(Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
            Row(children: [
              const CircleAvatar(backgroundColor: Color(0xFFEAF5EF), child: Icon(Icons.volunteer_activism_outlined, color: AppColors.green)),
              const SizedBox(width: 12),
              Expanded(
                child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                  Text(c.titre, style: const TextStyle(fontWeight: FontWeight.w800, color: AppColors.navy, fontSize: 14)),
                  vGap(2),
                  Text('${categoriesCollecte[c.categorie] ?? c.categorie} · $detail', style: const TextStyle(fontSize: 11, color: AppColors.muted)),
                ]),
              ),
              appPill(etiquette, color: couleur),
            ]),
            if (c.progression != null) ...[
              vGap(10),
              ClipRRect(
                borderRadius: BorderRadius.circular(4),
                child: LinearProgressIndicator(value: c.progression! / 100, minHeight: 6, color: AppColors.green, backgroundColor: AppColors.line),
              ),
            ],
          ])),
        ),
      ),
    );
  }
}
