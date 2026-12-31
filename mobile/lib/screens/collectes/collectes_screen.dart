import '../../core/preferences_app.dart';
import 'package:flutter/material.dart';

import '../../core/app_theme.dart';
import '../../core/widgets/app_widgets.dart';
import '../../core/widgets/carte_ntemo.dart';
import '../../core/widgets/argent_widgets.dart';
import '../../core/widgets/mouvement.dart';
import '../../core/widgets/module_accueil.dart';
import '../../models/collecte.dart';
import '../../services/argent_client.dart';
import '../../services/client_service.dart';
import '../../services/notifications.dart';
import '../../services/regles.dart';
import '../identity/identity_screen.dart';
import 'collecte_detail_screen.dart';
import 'contribuer_screen.dart';
import 'nouvelle_collecte_screen.dart';
import '../../core/app_icones.dart';

/// Collectes du client [COT-01..06] : celles qu'il gère (trésorier, validateur) ou auxquelles il a
/// contribué ; création, et contribution avec un code d'invitation.
class CollectesScreen extends StatefulWidget {
  /// Onglet : retour à l'accueil.
  final VoidCallback? retour;
  const CollectesScreen({super.key, this.retour});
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
    if (mounted && _demande) _charger();
  }

  @override
  Widget build(BuildContext context) {
    final compte = ArgentPortee.of(context).compte;
    final titre = context.tr('Mes collectes', "My fundraisers");
    if (compte != null && !compte.ouvert) {
      return PageOnglet(titre: titre, retour: widget.retour, children: [
        ModuleCompteFerme(
          icone: AppIcones.collecte,
          description: context.tr('Vérifiez votre identité pour lancer une collecte ou contribuer au projet d’un proche.', 'Verify your identity to start a fundraiser or contribute to someone’s project.'),
          ouvrirIdentite: () => _ouvrir(const IdentityScreen()),
        ),
      ]);
    }
    final l = _collectes;
    if (l == null) {
      return PageOnglet(titre: titre, retour: widget.retour, children: [
        Padding(
          padding: const EdgeInsets.only(top: 80),
          child: Center(
            child: _erreur == null
                ? const CircularProgressIndicator()
                : Column(mainAxisSize: MainAxisSize.min, children: [
                    appErreur(_erreur),
                    TextButton(onPressed: _charger, child: Text(context.tr('Réessayer', "Try again"))),
                  ]),
          ),
        ),
      ]);
    }
    final aDecider = l.fold<int>(0, (n, c) => n + c.aDecider.length);
    final geres = l.where((c) => c.responsable).length;
    final dons = l.fold<int>(0, (n, c) => n + c.mesContributions);
    var rang = 0;
    Widget bloc(Widget enfant) => Apparition(rang: rang++, child: enfant);
    return PageOnglet(
      retour: widget.retour,
      titre: titre,
      onRefresh: _charger,
      children: [
        if (l.isNotEmpty) ...[
          bloc(CarteNtemo(
            couleurs: CarteNtemo.depuis(teinteCollectes),
            entete: const EnteteCarte(icone: AppIcones.collecte, texte: 'Mes dons'),
            child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              FittedBox(
                fit: BoxFit.scaleDown,
                alignment: Alignment.centerLeft,
                child: MontantAnime(valeur: dons, style: AppTexte.montant(32, couleur: Colors.white)),
              ),
              vGap(AppSpace.xs),
              Text(
                '${l.length} collecte${l.length > 1 ? 's' : ''}${geres > 0 ? ' · $geres que vous gérez' : ''}',
                style: const TextStyle(color: Colors.white, fontSize: 13, fontWeight: FontWeight.w600),
              ),
            ]),
          )),
          vGap(AppSpace.l),
        ],
        bloc(IntrinsicHeight(child: Row(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
          Expanded(child: CarteAction(icone: AppIcones.cle, libelle: context.tr('Contribuer avec un code', 'Contribute with a code'), onTap: () => _ouvrir(const ContribuerScreen()))),
          const SizedBox(width: AppSpace.m),
          Expanded(child: CarteAction(icone: AppIcones.ajouter, libelle: context.tr('Créer une collecte', "Start a fundraiser"), principal: true, onTap: () => _ouvrir(const NouvelleCollecteScreen()))),
        ]))),
        if (aDecider > 0) ...[
          vGap(AppSpace.l),
          bloc(EncadreInfo(
            icone: AppIcones.inscription,
            texte: '$aDecider retrait${aDecider > 1 ? 's' : ''} à valider en tant que validateur.',
          )),
        ],
        if (l.isEmpty) ...[
          vGap(AppSpace.l),
          bloc(CarteAccueilModule(
            icone: AppIcones.collecte,
            titre: context.tr('Aucune collecte pour l’instant', "No fundraisers yet"),
            description: 'Une collecte rassemble l’argent de vos proches pour un mariage, un deuil, l’église ou un projet. '
                'Créez-en une, ou contribuez à celle d’un proche avec son code.',
          )),
        ] else ...[
          bloc(sectionTitle(context.tr('Vos projets', 'Your projects'))),
          for (final c in l) bloc(_CarteCollecte(collecte: c, onTap: () => _ouvrir(CollecteDetailScreen(collecte: c)))),
        ],
        if (_erreur != null) ...[vGap(AppSpace.s), appErreur(_erreur)],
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
            : (statutsCollecte[c.statut] ?? c.statut, Theme.of(context).colorScheme.onSurfaceVariant);
    final detail = c.total != null
        ? '${fcfa(c.total!)} collectés${c.objectif != null ? ' sur ${fcfa(c.objectif!)}' : ''}'
        : 'Vous avez donné ${fcfa(c.mesContributions)}';
    final teinte = couleurCollecte(c.categorie);
    return Padding(
      padding: const EdgeInsets.only(bottom: AppSpace.m),
      child: CarteTouchable(
        annonce: '${c.titre}. $etiquette. $detail.',
        onTap: onTap,
        child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
          Row(children: [
            pastilleCollecte(c.categorie),
            const SizedBox(width: AppSpace.m),
            Expanded(
              child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                Text(c.titre,
                    maxLines: 2,
                    overflow: TextOverflow.ellipsis,
                    style: TextStyle(fontWeight: FontWeight.w700, color: Theme.of(context).colorScheme.onSurface, fontSize: 15.5)),
                vGap(AppSpace.xs),
                Wrap(spacing: AppSpace.s, runSpacing: AppSpace.xs, crossAxisAlignment: WrapCrossAlignment.center, children: [
                  Text(categoriesCollecte[c.categorie] ?? c.categorie, style: TextStyle(fontSize: 12.5, color: Theme.of(context).colorScheme.onSurfaceVariant)),
                  appPill(etiquette, color: couleur),
                ]),
              ]),
            ),
            Icon(AppIcones.suivant, color: Theme.of(context).colorScheme.onSurfaceVariant, size: 20),
          ]),
          vGap(AppSpace.l),
          Row(crossAxisAlignment: CrossAxisAlignment.end, children: [
            Expanded(
              child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                Text(c.total != null ? 'Collecté' : 'Vous avez donné', style: TextStyle(fontSize: 12, color: Theme.of(context).colorScheme.onSurfaceVariant)),
                vGap(2),
                Text(fcfa(c.total ?? c.mesContributions), style: AppTexte.montant(19)),
              ]),
            ),
            if (c.total != null && c.objectif != null)
              Text('sur ${fcfa(c.objectif!)}', style: TextStyle(fontSize: 12, color: Theme.of(context).colorScheme.onSurfaceVariant))
            else if (c.dateCloture != null && c.ouverte)
              Text('Clôture le ${jourLisible(c.dateCloture!)}', style: TextStyle(fontSize: 12, color: Theme.of(context).colorScheme.onSurfaceVariant)),
          ]),
          if (c.progression != null) ...[
            vGap(AppSpace.m),
            Row(children: [
              Expanded(child: BarreProgression(valeur: c.progression! / 100, couleur: teinte)),
              const SizedBox(width: AppSpace.m),
              Text('${c.progression!.floor()} %', style: TextStyle(fontSize: 12, fontWeight: FontWeight.w800, color: teinte)),
            ]),
          ],
        ]),
      ),
    );
  }
}
