import 'package:flutter/material.dart';

import '../../core/app_theme.dart';
import '../../core/widgets/app_widgets.dart';
import '../../models/collecte.dart';
import '../../services/argent_client.dart';
import '../../services/client_service.dart';
import '../../services/notifications.dart';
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
  void initState() {
    super.initState();
    // Notification de collecte (contribution, retrait…) : la liste se recharge seule.
    changementsCollectes.addListener(_surNotification);
  }

  void _surNotification() {
    if (_demande) _charger();
  }

  @override
  void dispose() {
    changementsCollectes.removeListener(_surNotification);
    super.dispose();
  }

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
    final geres = l.where((c) => c.responsable).length;
    final dons = l.fold<int>(0, (n, c) => n + c.mesContributions);
    return AppScrollPage(
      title: titre,
      onRefresh: _charger,
      bottom: Column(mainAxisSize: MainAxisSize.min, children: [
        appButtonContour('Contribuer avec un code', icone: Icons.vpn_key_outlined, onPressed: () => _ouvrir(const ContribuerScreen())),
        vGap(10),
        appButton('Créer une collecte', onPressed: () => _ouvrir(const NouvelleCollecteScreen())),
      ]),
      children: [
        if (l.isNotEmpty) ...[
          CarteDegrade(
            couleurs: const [Color(0xFF7A0E3C), Color(0xFFAD1457), Color(0xFFD0457E)],
            child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              const Row(children: [
                Icon(Icons.volunteer_activism_outlined, color: Colors.white70, size: 18),
                SizedBox(width: 6),
                Text('Mes dons', style: TextStyle(color: Colors.white70, fontSize: 13)),
              ]),
              vGap(4),
              FittedBox(
                fit: BoxFit.scaleDown,
                alignment: Alignment.centerLeft,
                child: Text(fcfa(dons), style: const TextStyle(color: Colors.white, fontSize: 30, fontWeight: FontWeight.w800)),
              ),
              Text(
                '${l.length} collecte${l.length > 1 ? 's' : ''}${geres > 0 ? ' · $geres que vous gérez' : ''}',
                style: const TextStyle(color: Colors.white, fontSize: 13, fontWeight: FontWeight.w600),
              ),
            ]),
          ),
          vGap(12),
        ],
        if (aDecider > 0)
          Padding(
            padding: const EdgeInsets.only(bottom: 12),
            child: appCard(
              Row(children: [
                Container(
                  width: 40,
                  height: 40,
                  decoration: BoxDecoration(color: AppColors.blue.withValues(alpha: .12), borderRadius: BorderRadius.circular(13)),
                  child: const Icon(Icons.how_to_reg_outlined, color: AppColors.blue, size: 22),
                ),
                const SizedBox(width: 12),
                Expanded(
                  child: Text('$aDecider retrait${aDecider > 1 ? 's' : ''} à valider en tant que validateur.',
                      style: const TextStyle(color: AppColors.ink, fontWeight: FontWeight.w700, fontSize: 13)),
                ),
              ]),
              color: AppColors.bleuClair,
            ),
          ),
        if (l.isEmpty)
          appCard(const EmptyState(
            icon: Icons.volunteer_activism_outlined,
            title: 'Aucune collecte pour l’instant',
            message: 'Une collecte rassemble l’argent de vos proches pour un mariage, un deuil, l’église ou un projet. '
                'Créez-en une, ou contribuez à celle d’un proche avec son code.',
          ))
        else ...[
          sectionTitle('Mes collectes'),
          for (final c in l) _CarteCollecte(collecte: c, onTap: () => _ouvrir(CollecteDetailScreen(collecte: c))),
        ],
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
    final teinte = couleurCollecte(c.categorie);
    return Padding(
      padding: const EdgeInsets.only(bottom: 12),
      child: Semantics(
        button: true,
        label: '${c.titre}. $etiquette. $detail.',
        onTap: onTap,
        excludeSemantics: true,
        child: Material(
          color: Colors.white,
          shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(20), side: const BorderSide(color: AppColors.line)),
          child: InkWell(
            borderRadius: BorderRadius.circular(20),
            onTap: onTap,
            child: Padding(
              padding: const EdgeInsets.all(16),
              child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                Row(children: [
                  pastilleCollecte(c.categorie),
                  const SizedBox(width: 12),
                  Expanded(
                    child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                      Text(c.titre,
                          maxLines: 1,
                          overflow: TextOverflow.ellipsis,
                          style: const TextStyle(fontWeight: FontWeight.w800, color: AppColors.ink, fontSize: 15)),
                      vGap(2),
                      Text('${categoriesCollecte[c.categorie] ?? c.categorie} · $detail',
                          maxLines: 2, style: const TextStyle(fontSize: 12, color: AppColors.muted)),
                    ]),
                  ),
                  const Icon(Icons.chevron_right_rounded, color: AppColors.muted),
                ]),
                vGap(12),
                Row(children: [
                  appPill(etiquette, color: couleur),
                  const SizedBox(width: 10),
                  if (c.progression != null) ...[
                    Expanded(
                      child: ClipRRect(
                        borderRadius: BorderRadius.circular(6),
                        child: LinearProgressIndicator(
                          value: (c.progression! / 100).clamp(0.0, 1.0),
                          minHeight: 6,
                          color: teinte,
                          backgroundColor: AppColors.line,
                        ),
                      ),
                    ),
                    const SizedBox(width: 10),
                    Text('${c.progression!.floor()} %', style: TextStyle(fontSize: 12, fontWeight: FontWeight.w800, color: teinte)),
                  ] else if (c.dateCloture != null && c.ouverte)
                    Expanded(
                      child: Text('Clôture le ${jourLisible(c.dateCloture!)}',
                          textAlign: TextAlign.right, style: const TextStyle(fontSize: 12, color: AppColors.muted)),
                    ),
                ]),
              ]),
            ),
          ),
        ),
      ),
    );
  }
}
