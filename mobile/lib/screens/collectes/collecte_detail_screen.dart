import '../../core/preferences_app.dart';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';

import '../../core/app_theme.dart';
import '../../core/widgets/app_widgets.dart';
import '../../core/widgets/carte_ntemo.dart';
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
import '../../core/widgets/bouton_whatsapp.dart';
import '../../services/partage_whatsapp.dart';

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
    return CarteNtemo(
      couleurs: c.ouverte ? CarteNtemo.depuis(teinte) : CarteNtemo.ardoise,
      entete: EnteteCarte(icone: iconeCollecte(c.categorie), texte: categoriesCollecte[c.categorie] ?? c.categorie),
      child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
        Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
          Expanded(child: Text(c.titre, style: const TextStyle(color: Colors.white, fontSize: 17, fontWeight: FontWeight.w700))),
          const SizedBox(width: AppSpace.s),
          appPill(statutsCollecte[c.statut] ?? c.statut, color: Colors.white, background: Colors.white24),
        ]),
        vGap(AppSpace.l),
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

  ColorScheme get _palette => Theme.of(context).colorScheme;
  Color get _teinte => _c.ouverte ? couleurCollecte(_c.categorie) : const Color(0xFF5A6478);

  /// Titre d'un groupe : tuile d'icône et libellé.
  Widget _titreCarte(IconData icone, String texte, {Color? couleur}) => Row(children: [
        TuileIcone(icone: icone, couleur: couleur ?? _teinte, taille: 34),
        const SizedBox(width: AppSpace.m),
        Expanded(child: Text(texte, style: TextStyle(fontWeight: FontWeight.w700, fontSize: 15, color: _palette.onSurface))),
      ]);

  /// Bloc clair qui regroupe une rubrique de la page.
  Widget _groupe(List<Widget> enfants, {Color? fond, BoxBorder? bordure}) => Container(
        width: double.infinity,
        padding: const EdgeInsets.all(AppSpace.l),
        decoration: BoxDecoration(color: fond ?? _palette.surfaceContainerLow, borderRadius: BorderRadius.circular(22), border: bordure),
        child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: enfants),
      );

  /// Ligne d'information : icône, libellé à gauche, valeur à droite.
  Widget _ligne(IconData icone, String libelle, String valeur, {bool fort = false}) => Padding(
        padding: const EdgeInsets.symmetric(vertical: 7),
        child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
          Icon(icone, size: 17, color: _palette.onSurfaceVariant),
          const SizedBox(width: AppSpace.m),
          Expanded(flex: 5, child: Text(libelle, style: TextStyle(fontSize: 13.5, color: _palette.onSurfaceVariant))),
          const SizedBox(width: AppSpace.s),
          Expanded(
            flex: 6,
            child: Text(
              valeur,
              textAlign: TextAlign.right,
              style: fort ? AppTexte.montant(16) : TextStyle(fontSize: 13.5, fontWeight: FontWeight.w700, color: _palette.onSurface),
            ),
          ),
        ]),
      );

  /// Trois repères sous la carte : contributeurs, reste à réunir, jours restants.
  Widget _reperes() {
    final c = _c;
    final reste = c.total != null && c.objectif != null ? (c.objectif! - c.total!).clamp(0, c.objectif!) : null;
    final jours = c.dateCloture == null ? null : DateUtils.dateOnly(c.dateCloture!).difference(DateUtils.dateOnly(DateTime.now())).inDays;
    final reperes = <(IconData, String, String)>[
      (AppIcones.communaute, '${c.nbContributeurs}', c.nbContributeurs > 1 ? 'contributeurs' : 'contributeur'),
      if (reste != null) (AppIcones.lancer, reste == 0 ? 'Atteint' : fcfa(reste), reste == 0 ? 'objectif' : 'à réunir'),
      if (jours != null && c.ouverte) (AppIcones.horloge, jours <= 0 ? 'Auj.' : '$jours j', jours <= 0 ? 'dernier jour' : 'restants'),
    ];
    return Row(children: [
      for (final (i, (icone, valeur, libelle)) in reperes.indexed) ...[
        if (i > 0) const SizedBox(width: AppSpace.s),
        Expanded(
          child: Container(
            padding: const EdgeInsets.symmetric(horizontal: AppSpace.m, vertical: AppSpace.m),
            decoration: BoxDecoration(color: _palette.surfaceContainerLow, borderRadius: BorderRadius.circular(18)),
            child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              Icon(icone, size: 18, color: _teinte),
              vGap(AppSpace.s),
              FittedBox(
                fit: BoxFit.scaleDown,
                alignment: Alignment.centerLeft,
                child: Text(valeur, style: TextStyle(fontSize: 15.5, fontWeight: FontWeight.w800, color: _palette.onSurface, fontFeatures: const [FontFeature.tabularFigures()])),
              ),
              Text(libelle, maxLines: 1, overflow: TextOverflow.ellipsis, style: TextStyle(fontSize: 11.5, color: _palette.onSurfaceVariant)),
            ]),
          ),
        ),
      ],
    ]);
  }

  Widget _code() => _groupe([
        _titreCarte(AppIcones.cle, 'Code à partager'),
        vGap(AppSpace.m),
        Container(
          padding: const EdgeInsets.fromLTRB(18, 10, 8, 10),
          decoration: BoxDecoration(
            color: _palette.surface,
            borderRadius: BorderRadius.circular(16),
            border: Border.all(color: _teinte.withValues(alpha: .35), width: 1.5),
          ),
          child: Row(children: [
            Expanded(
              child: FittedBox(
                fit: BoxFit.scaleDown,
                alignment: Alignment.centerLeft,
                child: Text(_c.codeInvitation, style: TextStyle(fontSize: 24, letterSpacing: 4, fontWeight: FontWeight.w800, color: _palette.onSurface)),
              ),
            ),
            FilledButton.tonalIcon(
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
        vGap(AppSpace.m),
        BoutonWhatsApp(message: messageCollecte(_c), onRetour: (m) => setState(() => _succes = m)),
        vGap(AppSpace.s),
        Text('Vos proches le saisissent dans « Contribuer avec un code ».', style: TextStyle(fontSize: 12.5, color: _palette.onSurfaceVariant)),
      ]);

  Widget _aDecider(RetraitCollecte r) => _groupe(
        fond: AppColors.blue.withValues(alpha: .06),
        bordure: Border.all(color: AppColors.blue.withValues(alpha: .35), width: 1.5),
        [
          _titreCarte(AppIcones.inscription, 'Retrait à valider', couleur: AppColors.blue),
          vGap(AppSpace.m),
          Center(child: Text(fcfa(r.montant), style: AppTexte.montant(28))),
          Center(child: Text('pour ${r.beneficiaire}', style: TextStyle(fontSize: 13, color: _palette.onSurfaceVariant))),
          vGap(AppSpace.m),
          _ligne(AppIcones.document, 'Motif', r.motif),
          _ligne(AppIcones.echange, 'Commission', fcfa(r.commission)),
          vGap(AppSpace.m),
          Row(children: [
            Expanded(child: appButtonContour('Refuser', onPressed: _occupe ? null : () => _refuser(r))),
            const SizedBox(width: AppSpace.m),
            Expanded(child: appButton('Approuver', onPressed: _occupe ? null : () => _approuver(r))),
          ]),
        ],
      );

  /// Un retrait sur la frise : pastille d'état, reliée au suivant par un trait.
  Widget _retrait(RetraitCollecte r, {required bool dernier}) {
    final (couleur, icone) = switch (r.statut) {
      'EXECUTE' => (AppColors.green, AppIcones.succes),
      'REJETE' => (AppColors.rouge, AppIcones.fermer),
      _ => (AppColors.blue, AppIcones.historique),
    };
    return IntrinsicHeight(
      child: Row(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
        Column(children: [
          Container(
            width: 34,
            height: 34,
            decoration: BoxDecoration(color: couleur.withValues(alpha: .14), shape: BoxShape.circle),
            child: Icon(icone, size: 17, color: couleur),
          ),
          if (!dernier) Expanded(child: Container(width: 2, margin: const EdgeInsets.symmetric(vertical: 4), color: _palette.outlineVariant)),
        ]),
        const SizedBox(width: AppSpace.m),
        Expanded(
          child: Padding(
            padding: EdgeInsets.only(bottom: dernier ? 0 : AppSpace.l, top: 6),
            child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
                Expanded(child: Text(r.motif, style: TextStyle(fontSize: 14, fontWeight: FontWeight.w600, color: _palette.onSurface))),
                const SizedBox(width: AppSpace.s),
                Flexible(child: FittedBox(fit: BoxFit.scaleDown, alignment: Alignment.topRight, child: Text(fcfa(r.montant), style: AppTexte.montant(14)))),
              ]),
              vGap(2),
              Text(
                '${_date(r.date)} · pour ${r.beneficiaire} · commission ${fcfa(r.commission)}'
                '${r.validations.isEmpty ? '' : ' · validé par ${r.validations.map((v) => v.nom).join(' et ')}'}',
                style: TextStyle(fontSize: 12, color: _palette.onSurfaceVariant, height: 1.35),
              ),
              vGap(AppSpace.xs + 2),
              appPill(statutsRetrait[r.statut] ?? r.statut, color: couleur),
              if (r.motifRejet != null) ...[vGap(AppSpace.xs), Text(r.motifRejet!, style: const TextStyle(fontSize: 12, color: AppColors.rouge))],
            ]),
          ),
        ),
      ]),
    );
  }

  static const _teintesContributeurs = [Color(0xFF2F66D6), Color(0xFF1E8E5A), Color(0xFFE0782B), Color(0xFF6A3FD0), Color(0xFFAD1457), Color(0xFF0E7C86)];

  Widget _contribution(ContributionCollecte x, int rang) {
    final nom = x.moi ? 'Vous' : x.nom;
    final masque = x.anonyme && !x.moi;
    final mots = nom.trim().split(RegExp(r'\s+')).where((m) => m.isNotEmpty).toList();
    final initiales = masque || mots.isEmpty ? '?' : (mots.first.characters.first + (mots.length > 1 ? mots.last.characters.first : '')).toUpperCase();
    final teinte = masque ? _palette.onSurfaceVariant : _teintesContributeurs[rang % _teintesContributeurs.length];
    return Padding(
      padding: const EdgeInsets.symmetric(vertical: 7),
      child: Row(children: [
        Container(
          width: 38,
          height: 38,
          alignment: Alignment.center,
          decoration: BoxDecoration(color: x.moi ? _teinte : teinte.withValues(alpha: .15), shape: BoxShape.circle),
          child: ExcludeSemantics(
            child: masque
                ? Icon(AppIcones.masquer, size: 17, color: teinte)
                : Text(initiales, style: TextStyle(fontSize: 13, fontWeight: FontWeight.w800, color: x.moi ? Colors.white : teinte)),
          ),
        ),
        const SizedBox(width: AppSpace.m),
        Expanded(
          child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
            Text('$nom${x.moi && x.anonyme ? ' (anonyme)' : ''}', style: TextStyle(fontSize: 14, fontWeight: FontWeight.w600, color: _palette.onSurface)),
            if (x.date != null) Text(_date(x.date), style: TextStyle(fontSize: 12, color: _palette.onSurfaceVariant)),
          ]),
        ),
        const SizedBox(width: AppSpace.s),
        Flexible(child: FittedBox(fit: BoxFit.scaleDown, alignment: Alignment.centerRight, child: Text('+ ${fcfa(x.montant)}', style: AppTexte.montant(14, couleur: AppColors.green)))),
      ]),
    );
  }

  Widget _vide(IconData icone, String texte) => Row(children: [
        Icon(icone, size: 20, color: _palette.onSurfaceVariant),
        const SizedBox(width: AppSpace.m),
        Expanded(child: Text(texte, style: TextStyle(fontSize: 12.5, color: _palette.onSurfaceVariant, height: 1.4))),
      ]);

  @override
  Widget build(BuildContext context) {
    final c = _c;
    final enCours = c.estTresorier ? c.retraitEnCours : null;
    var rang = 0;
    Widget bloc(Widget enfant) => Apparition(rang: rang++, child: enfant);
    return AppScrollPage(
      title: context.tr('Collecte', "Fundraiser"),
      onRefresh: _rafraichir,
      bottom: c.ouverte
          ? appButton(context.tr('Contribuer', "Contribute"), onPressed: _occupe ? null : () => _ouvrirPourResultat(ContribuerScreen(collecte: c), 'Merci ! Votre contribution est enregistrée.'))
          : null,
      children: [
        bloc(_situation()),
        if (c.total != null) ...[vGap(AppSpace.m), bloc(_reperes())],
        vGap(AppSpace.l),
        if (_succes != null)
          Padding(
            padding: const EdgeInsets.only(bottom: AppSpace.l),
            child: BandeauSucces(texte: _succes!),
          ),
        appErreur(_erreur),
        if (c.description != null) ...[
          bloc(_groupe([
            _titreCarte(AppIcones.document, 'À propos'),
            vGap(AppSpace.m),
            Text(c.description!, style: TextStyle(fontSize: 14, color: _palette.onSurface, height: 1.45)),
          ])),
          vGap(AppSpace.m),
        ],
        for (final r in c.aDecider) ...[bloc(_aDecider(r)), vGap(AppSpace.m)],
        if (c.ouverte) ...[bloc(_code()), vGap(AppSpace.m)],
        if (c.responsable)
          bloc(_groupe([
            _titreCarte(AppIcones.coffre, 'Gestion de la collecte'),
            vGap(AppSpace.s),
            _ligne(AppIcones.portefeuille, context.tr('Disponible', "Available"), fcfa(c.solde ?? 0), fort: true),
            _ligne(AppIcones.profil, 'Trésorier', c.tresorier),
            _ligne(AppIcones.securite, 'Validateur', c.validateur),
            _ligne(AppIcones.echange, 'Commission sur les retraits', pourcentage(c.tauxCommission.toDouble())),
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
                context.tr('Demander un retrait', "Request a withdrawal"),
                icone: AppIcones.retrait,
                onPressed: _occupe ? null : () => _ouvrirPourResultat(DemandeRetraitScreen(collecte: c), 'Demande envoyée à ${c.validateur}.'),
              ),
            ],
          ]))
        else
          bloc(_groupe([
            _ligne(AppIcones.profil, 'Organisée par', c.createurNom),
            _ligne(AppIcones.coeur, 'Vous avez donné', fcfa(c.mesContributions), fort: true),
          ])),
        sectionTitle(context.tr('Retraits', "Withdrawals")),
        bloc(_groupe([
          if (c.retraits.isEmpty)
            _vide(AppIcones.retrait, 'Aucun retrait pour l’instant. Chaque retrait est approuvé par le trésorier et le validateur.')
          else
            for (final (i, r) in c.retraits.indexed) _retrait(r, dernier: i == c.retraits.length - 1),
        ])),
        sectionTitle('Contributions${c.contributions.isEmpty ? '' : ' · ${c.contributions.length}'}'),
        bloc(_groupe([
          if (c.contributions.isEmpty)
            _vide(AppIcones.coeur, 'Aucune contribution pour l’instant.')
          else
            for (final (i, x) in c.contributions.indexed) _contribution(x, i),
        ])),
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
