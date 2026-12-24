import 'package:flutter/material.dart';
import 'package:flutter/services.dart';

import '../../core/app_theme.dart';
import '../../core/widgets/app_widgets.dart';
import '../../core/widgets/argent_widgets.dart';
import '../../core/widgets/mouvement.dart';
import '../../models/collecte.dart';
import '../../services/argent_client.dart';
import '../../services/client_service.dart';
import '../../services/notifications.dart';
import '../../services/regles.dart';
import '../security/clavier_pin.dart';
import 'contribuer_screen.dart';
import 'demande_retrait_screen.dart';
import '../../core/app_icones.dart';

/// Icône de chaque catégorie de collecte.
IconData iconeCollecte(String categorie) => switch (categorie) {
  'MARIAGE' => AppIcones.coeur,
  'DEUIL' => AppIcones.deuil,
  'EGLISE' => AppIcones.religion,
  'ASSOCIATION' => AppIcones.communaute,
  'PROJET' => AppIcones.lancer,
  'URGENCE' => AppIcones.garantie,
  _ => AppIcones.collecte,
};

/// Couleur de chaque catégorie (sobre pour un deuil), assez foncée pour une icône sur fond clair.
Color couleurCollecte(String categorie) => switch (categorie) {
  'MARIAGE' => const Color(0xFFAD1457),
  'DEUIL' => const Color(0xFF455A64),
  'EGLISE' => const Color(0xFF6A3FD0),
  'ASSOCIATION' => AppColors.blue,
  'PROJET' => AppColors.green,
  'URGENCE' => AppColors.rouge,
  _ => AppColors.navy,
};

/// Teinte de l'onglet Collectes (en-tête de la liste).
const teinteCollectes = Color(0xFFAD1457);

/// Pastille de la catégorie : icône sur fond teinté.
Widget pastilleCollecte(String categorie, {double taille = 44}) =>
    TuileIcone(icone: iconeCollecte(categorie), couleur: couleurCollecte(categorie), taille: taille);

/// Une collecte vue par un membre [COT-02..06] : situation, code à partager, contributions et
/// retraits ; demande de retrait (trésorier), décision (validateur), clôture.
class CollecteDetailScreen extends StatefulWidget {
  final Collecte collecte;

  /// Juste créée : on met en avant le code à partager.
  final bool nouvelle;
  final String? message;

  /// Recharger la collecte à l'ouverture (désactivé dans les tests, sans serveur).
  final bool actualiser;
  const CollecteDetailScreen({super.key, required this.collecte, this.nouvelle = false, this.message, this.actualiser = true});

  @override
  State<CollecteDetailScreen> createState() => _CollecteDetailScreenState();
}

class _CollecteDetailScreenState extends State<CollecteDetailScreen> {
  late Collecte _c = widget.collecte;
  late String? _succes = widget.message ?? (widget.nouvelle ? 'Collecte créée. Partagez son code avec vos proches.' : null);
  String? _erreur;
  bool _occupe = false;

  @override
  void initState() {
    super.initState();
    // La liste d'où l'on vient peut dater (contributions d'autres membres, liste en cours de
    // rechargement) : la fiche se met à jour dès son ouverture.
    if (widget.actualiser && !widget.nouvelle) WidgetsBinding.instance.addPostFrameCallback((_) => _rafraichir());
    if (widget.actualiser) changementsCollectes.addListener(_rafraichir);
  }

  @override
  void dispose() {
    changementsCollectes.removeListener(_rafraichir);
    super.dispose();
  }

  Future<void> _rafraichir() async {
    try {
      final l = await ClientService.instance.collectes();
      final c = l.where((x) => x.id == _c.id).firstOrNull;
      if (c != null && mounted) setState(() => _c = c);
    } on ErreurApp catch (e) {
      if (mounted) setState(() => _erreur = e.message);
    }
  }

  Future<void> _agir(Future<Collecte> Function() action, String succes) async {
    setState(() {
      _occupe = true;
      _erreur = null;
      _succes = null;
    });
    final argent = ArgentPortee.of(context);
    try {
      final c = await action();
      argent.rafraichir();
      if (mounted) {
        setState(() {
          _c = c;
          _succes = succes;
        });
      }
    } on ErreurApp catch (e) {
      if (mounted) setState(() => _erreur = e.message);
    } finally {
      if (mounted) setState(() => _occupe = false);
    }
  }

  Future<void> _ouvrirPourResultat(Widget page, String succes) async {
    final c = await Navigator.of(context).push<Collecte>(MaterialPageRoute(builder: (_) => page));
    if (c != null && mounted) {
      setState(() {
        _c = c;
        _succes = succes;
        _erreur = null;
      });
    }
  }

  Future<void> _approuver(RetraitCollecte r) async {
    final preuve = await demanderPin(context,
        titre: 'Approuver ${fcfa(r.montant)}', detail: 'Pour ${r.beneficiaire} : « ${r.motif} ». Saisissez votre code PIN pour confirmer.');
    if (preuve == null || !mounted) return;
    await _agir(
      () => ClientService.instance.approuverRetrait(collecteId: _c.id, retraitId: r.id, preuve: preuve),
      'Retrait approuvé.',
    );
  }

  Future<void> _refuser(RetraitCollecte r) async {
    final motif = TextEditingController();
    final ok = await showDialog<bool>(
      context: context,
      builder: (c) => AlertDialog(
        title: const Text('Refuser ce retrait ?'),
        content: TextField(controller: motif, autofocus: true, maxLength: 200, decoration: const InputDecoration(labelText: 'Pourquoi ?')),
        actions: [
          TextButton(onPressed: () => Navigator.pop(c, false), child: const Text('Annuler')),
          FilledButton(onPressed: () => Navigator.pop(c, true), child: const Text('Refuser')),
        ],
      ),
    );
    final texte = motif.text.trim();
    motif.dispose();
    if (ok != true) return;
    await _agir(() => ClientService.instance.refuserRetrait(collecteId: _c.id, retraitId: r.id, motif: texte), 'Retrait refusé : le trésorier est prévenu.');
  }

  Future<void> _cloturer() async {
    final ok = await showDialog<bool>(
      context: context,
      builder: (c) => AlertDialog(
        title: const Text('Clore la collecte ?'),
        content: const Text('Elle ne recevra plus de contributions. Vous pourrez encore retirer l’argent qui reste, avec l’accord du validateur.'),
        actions: [
          TextButton(onPressed: () => Navigator.pop(c, false), child: const Text('Annuler')),
          FilledButton(onPressed: () => Navigator.pop(c, true), child: const Text('Clore')),
        ],
      ),
    );
    if (ok == true) await _agir(() => ClientService.instance.cloturerCollecte(_c.id), 'Collecte close.');
  }

  String _date(DateTime? d) => d == null ? '' : jourLisible(d);

  Widget _situation() {
    final c = _c;
    final role = switch (c.role) { 'TRESORIER' => 'Vous êtes le trésorier', 'VALIDATEUR' => 'Vous êtes le validateur', _ => 'Vous avez contribué' };
    final teinte = c.ouverte ? couleurCollecte(c.categorie) : const Color(0xFF5A6478);
    return CarteDegrade(
      couleurs: degradeDe(teinte),
      child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
        Row(children: [
          TuileIcone(icone: iconeCollecte(c.categorie), couleur: Colors.white, fond: Colors.white.withValues(alpha: .18), taille: 42),
          const SizedBox(width: AppSpace.m),
          Expanded(
            child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              Text(categoriesCollecte[c.categorie] ?? c.categorie, style: const TextStyle(color: Colors.white70, fontSize: 12.5)),
              Text(c.titre, style: const TextStyle(color: Colors.white, fontSize: 17, fontWeight: FontWeight.w700)),
            ]),
          ),
          appPill(statutsCollecte[c.statut] ?? c.statut, color: Colors.white, background: Colors.white24),
        ]),
        vGap(AppSpace.xl),
        FittedBox(
          fit: BoxFit.scaleDown,
          alignment: Alignment.centerLeft,
          child: MontantAnime(valeur: c.total ?? c.mesContributions, style: AppTexte.montant(32, couleur: Colors.white)),
        ),
        Text(
          c.total != null
              ? 'collectés${c.objectif != null ? ' sur ${fcfa(c.objectif!)}' : ''} · ${c.nbContributeurs} contributeur${c.nbContributeurs > 1 ? 's' : ''}'
              : 'donnés par vous (le total n’est pas affiché)',
          style: const TextStyle(color: Colors.white70, fontSize: 13),
        ),
        if (c.progression != null) ...[
          vGap(AppSpace.l),
          Row(children: [
            Expanded(child: BarreProgression(valeur: c.progression! / 100, couleur: Colors.white, fond: Colors.white24)),
            const SizedBox(width: AppSpace.m),
            Text('${c.progression} %', style: const TextStyle(color: Colors.white, fontSize: 13, fontWeight: FontWeight.w800)),
          ]),
        ],
        vGap(AppSpace.l),
        Text(
          '$role${c.dateCloture != null ? ' · clôture le ${_date(c.dateCloture)}' : ''}',
          style: const TextStyle(color: Colors.white, fontSize: 12.5, fontWeight: FontWeight.w600),
        ),
      ]),
    );
  }

  /// Titre d'une carte : tuile d'icône et libellé.
  Widget _titreCarte(IconData icone, String texte, {Color couleur = AppColors.blue}) => Row(children: [
        TuileIcone(icone: icone, couleur: couleur, taille: 34),
        const SizedBox(width: AppSpace.m),
        Expanded(child: Text(texte, style: const TextStyle(fontWeight: FontWeight.w700, fontSize: 15, color: AppColors.ink))),
      ]);

  Widget _code() => appCard(Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
        _titreCarte(AppIcones.cle, 'Code à partager'),
        vGap(AppSpace.m),
        Container(
          padding: const EdgeInsets.fromLTRB(18, 8, 8, 8),
          decoration: BoxDecoration(color: AppColors.bleuClair, borderRadius: BorderRadius.circular(16)),
          child: Row(children: [
            Expanded(
              child: Text(_c.codeInvitation,
                  style: const TextStyle(fontSize: 24, letterSpacing: 4, fontWeight: FontWeight.w800, color: AppColors.navy)),
            ),
            FilledButton.icon(
              style: FilledButton.styleFrom(minimumSize: const Size(0, 40), padding: const EdgeInsets.symmetric(horizontal: 14)),
              icon: const Icon(AppIcones.copier, size: 18),
              label: const Text('Copier', semanticsLabel: 'Copier le message à partager'),
              onPressed: () async {
                await Clipboard.setData(ClipboardData(
                    text: 'Participez à la collecte « ${_c.titre} » sur NTÊMO Fin : ouvrez Collectes > Contribuer avec un code, puis saisissez ${_c.codeInvitation}.'));
                if (mounted) setState(() => _succes = 'Message copié : collez-le dans un SMS ou sur WhatsApp.');
              },
            ),
          ]),
        ),
        vGap(AppSpace.s),
        const Text('Vos proches le saisissent dans « Contribuer avec un code ».', style: TextStyle(fontSize: 12.5, color: AppColors.muted)),
      ]));

  Widget _aDecider(RetraitCollecte r) => Container(
        padding: const EdgeInsets.all(AppSpace.l),
        decoration: BoxDecoration(
          color: Colors.white,
          borderRadius: BorderRadius.circular(22),
          border: Border.all(color: AppColors.blue.withValues(alpha: .35), width: 1.5),
          boxShadow: AppOmbres.carte,
        ),
        child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
          _titreCarte(AppIcones.inscription, 'Retrait à valider'),
          vGap(AppSpace.m),
          infoRow('Montant pour ${r.beneficiaire}', fcfa(r.montant)),
          infoRow('Commission', fcfa(r.commission)),
          infoRow('Motif', r.motif),
          vGap(AppSpace.m),
          Row(children: [
            Expanded(child: appButtonContour('Refuser', onPressed: _occupe ? null : () => _refuser(r))),
            const SizedBox(width: AppSpace.m),
            Expanded(child: appButton('Approuver', onPressed: _occupe ? null : () => _approuver(r))),
          ]),
        ]),
      );

  Widget _retrait(RetraitCollecte r, {required bool dernier}) {
    final (couleur, icone) = switch (r.statut) {
      'EXECUTE' => (AppColors.green, AppIcones.succes),
      'REJETE' => (AppColors.rouge, AppIcones.fermer),
      _ => (AppColors.blue, AppIcones.historique),
    };
    return Padding(
      padding: EdgeInsets.only(bottom: dernier ? 0 : AppSpace.l),
      child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
        TuileIcone(icone: icone, couleur: couleur, taille: 36),
        const SizedBox(width: AppSpace.m),
        Expanded(
          child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
            Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
              Expanded(child: Text(r.motif, style: const TextStyle(fontSize: 14, fontWeight: FontWeight.w600, color: AppColors.ink))),
              const SizedBox(width: AppSpace.s),
              Text(fcfa(r.montant), style: AppTexte.montant(14)),
            ]),
            vGap(2),
            Text(
              '${_date(r.date)} · pour ${r.beneficiaire} · commission ${fcfa(r.commission)}'
              '${r.validations.isEmpty ? '' : ' · validé par ${r.validations.map((v) => v.nom).join(' et ')}'}',
              style: const TextStyle(fontSize: 12, color: AppColors.muted, height: 1.35),
            ),
            vGap(AppSpace.xs + 2),
            appPill(statutsRetrait[r.statut] ?? r.statut, color: couleur),
            if (r.motifRejet != null) ...[vGap(AppSpace.xs), Text(r.motifRejet!, style: const TextStyle(fontSize: 12, color: AppColors.rouge))],
          ]),
        ),
      ]),
    );
  }

  Widget _contribution(ContributionCollecte x) {
    final nom = x.moi ? 'Vous' : x.nom;
    final initiale = x.anonyme && !x.moi ? '?' : nom.characters.first.toUpperCase();
    return Padding(
      padding: const EdgeInsets.symmetric(vertical: 6),
      child: Row(children: [
        Container(
          width: 34,
          height: 34,
          alignment: Alignment.center,
          decoration: BoxDecoration(color: x.moi ? AppColors.bleuClair : AppColors.background, shape: BoxShape.circle),
          child: ExcludeSemantics(
            child: Text(initiale, style: TextStyle(fontSize: 13, fontWeight: FontWeight.w700, color: x.moi ? AppColors.blue : AppColors.muted)),
          ),
        ),
        const SizedBox(width: AppSpace.m),
        Expanded(
          child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
            Text('$nom${x.moi && x.anonyme ? ' (anonyme)' : ''}', style: const TextStyle(fontSize: 14, fontWeight: FontWeight.w600, color: AppColors.ink)),
            if (x.date != null) Text(_date(x.date), style: const TextStyle(fontSize: 12, color: AppColors.muted)),
          ]),
        ),
        Text(fcfa(x.montant), style: AppTexte.montant(14)),
      ]),
    );
  }

  @override
  Widget build(BuildContext context) {
    final c = _c;
    final enCours = c.estTresorier ? c.retraitEnCours : null;
    return AppScrollPage(
      title: 'Collecte',
      onRefresh: _rafraichir,
      bottom: c.ouverte
          ? appButton('Contribuer', onPressed: _occupe ? null : () => _ouvrirPourResultat(ContribuerScreen(collecte: c), 'Merci ! Votre contribution est enregistrée.'))
          : null,
      children: [
        Apparition(child: _situation()),
        vGap(AppSpace.l),
        if (_succes != null)
          Padding(
            padding: const EdgeInsets.only(bottom: AppSpace.l),
            child: Semantics(
              liveRegion: true,
              child: Container(
                padding: const EdgeInsets.all(AppSpace.m),
                decoration: BoxDecoration(color: AppColors.vertClair, borderRadius: BorderRadius.circular(18)),
                child: Row(children: [
                  const TuileIcone(icone: AppIcones.succes, couleur: AppColors.green, fond: Colors.white, taille: 34),
                  const SizedBox(width: AppSpace.m),
                  Expanded(child: Text(_succes!, style: const TextStyle(color: AppColors.green, fontWeight: FontWeight.w700, fontSize: 13.5))),
                ]),
              ),
            ),
          ),
        appErreur(_erreur),
        if (c.description != null) ...[
          Text(c.description!, style: const TextStyle(fontSize: 14, color: AppColors.ink, height: 1.45)),
          vGap(AppSpace.l),
        ],
        for (final r in c.aDecider) ...[_aDecider(r), vGap(AppSpace.m)],
        if (c.ouverte) ...[_code(), vGap(AppSpace.m)],
        if (c.responsable)
          appCard(Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
            _titreCarte(AppIcones.coffre, 'Gestion de la collecte'),
            vGap(AppSpace.s),
            infoRow('Disponible', fcfa(c.solde ?? 0)),
            infoRow('Trésorier', c.tresorier),
            infoRow('Validateur', c.validateur),
            infoRow('Commission sur les retraits', pourcentage(c.tauxCommission.toDouble())),
            if (enCours != null) ...[
              vGap(AppSpace.s),
              NoteInfo(
                icone: AppIcones.historique,
                texte: enCours.statut == 'VALIDE'
                    ? 'Retrait de ${fcfa(enCours.montant)} approuvé par le validateur : l’établissement doit encore le valider.'
                    : 'Retrait de ${fcfa(enCours.montant)} envoyé : ${c.validateur} doit l’approuver.',
              ),
            ],
            if (c.peutRetirer) ...[
              vGap(AppSpace.m),
              appButtonContour(
                'Demander un retrait',
                icone: AppIcones.retrait,
                onPressed: _occupe ? null : () => _ouvrirPourResultat(DemandeRetraitScreen(collecte: c), 'Demande envoyée à ${c.validateur}.'),
              ),
            ],
          ]))
        else
          appCard(Column(children: [
            infoRow('Organisée par', c.createurNom),
            infoRow('Vous avez donné', fcfa(c.mesContributions)),
          ])),
        sectionTitle('Retraits'),
        appCard(c.retraits.isEmpty
            ? const Text('Aucun retrait pour l’instant. Chaque retrait est approuvé par le trésorier et le validateur.',
                style: TextStyle(fontSize: 12.5, color: AppColors.muted, height: 1.4))
            : Column(children: [for (final (i, r) in c.retraits.indexed) _retrait(r, dernier: i == c.retraits.length - 1)])),
        sectionTitle('Contributions'),
        appCard(c.contributions.isEmpty
            ? const Text('Aucune contribution pour l’instant.', style: TextStyle(fontSize: 12.5, color: AppColors.muted))
            : Column(children: [for (final x in c.contributions) _contribution(x)])),
        if (c.peutCloturer) ...[
          vGap(AppSpace.m),
          Center(
            child: TextButton.icon(
              style: TextButton.styleFrom(foregroundColor: AppColors.rouge),
              onPressed: _occupe ? null : _cloturer,
              icon: const Icon(AppIcones.cadenas, size: 18),
              label: const Text('Clore la collecte'),
            ),
          ),
        ],
      ],
    );
  }
}
