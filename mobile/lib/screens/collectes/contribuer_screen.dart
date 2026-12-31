import '../../core/preferences_app.dart';
import 'package:flutter/material.dart';

import '../../core/app_theme.dart';
import '../../core/app_icones.dart';
import '../../core/widgets/app_widgets.dart';
import '../../core/widgets/argent_widgets.dart';
import '../../core/widgets/carte_ntemo.dart';
import '../../core/widgets/module_accueil.dart';
import '../../core/widgets/mouvement.dart';
import '../../models/collecte.dart';
import '../../services/argent_client.dart';
import '../../services/client_service.dart';
import '../../services/regles.dart';
import '../security/clavier_pin.dart';
import 'collecte_detail_screen.dart';

/// Contribution depuis l'épargne [COT-02]. Sans [collecte] : le client saisit d'abord le code reçu
/// et voit la collecte. Le code PIN est demandé avant l'envoi.
class ContribuerScreen extends StatefulWidget {
  final Collecte? collecte;
  const ContribuerScreen({super.key, this.collecte});
  @override
  State<ContribuerScreen> createState() => _ContribuerScreenState();
}

class _ContribuerScreenState extends State<ContribuerScreen> {
  final _code = TextEditingController();
  final _montant = TextEditingController();
  ApercuCollecte? _apercu;
  bool _anonyme = false;
  bool _occupe = false;
  String? _erreur;
  String? _reference;
  // Montant pour lequel [_reference] a été tirée : un autre montant, une autre contribution.
  int? _montantReference;

  String get _codeSaisi => _code.text.replaceAll(RegExp(r'[\s-]'), '').toUpperCase();
  String get _titre => widget.collecte?.titre ?? _apercu?.titre ?? '';

  @override
  void dispose() {
    _code.dispose();
    _montant.dispose();
    super.dispose();
  }

  Future<void> _chercher() async {
    if (_codeSaisi.length != 8) {
      setState(() => _erreur = 'Le code compte 8 caractères (lettres et chiffres).');
      return;
    }
    setState(() {
      _erreur = null;
      _occupe = true;
      _apercu = null;
    });
    try {
      final a = await ClientService.instance.apercuCollecte(_codeSaisi);
      if (mounted) setState(() => _apercu = a);
    } on ErreurApp catch (e) {
      if (mounted) setState(() => _erreur = e.message);
    } finally {
      if (mounted) setState(() => _occupe = false);
    }
  }

  Future<void> _contribuer() async {
    final m = montantSaisi(_montant.text);
    final solde = ArgentPortee.of(context).compte?.solde;
    if (m == null || m < 100) return setState(() => _erreur = 'Montant : 100 FCFA au moins.');
    if (solde != null && m > solde) return setState(() => _erreur = 'Solde insuffisant : vous avez ${fcfa(solde)} disponibles.');
    setState(() => _erreur = null);
    final preuve = await demanderPin(context, titre: 'Contribution de ${fcfa(m)}', detail: 'Pour « $_titre ». Saisissez votre code PIN pour confirmer.');
    if (preuve == null || !mounted) return;
    setState(() => _occupe = true);
    // Même référence si l'on réessaie le même montant : jamais deux contributions pour un double appui.
    if (_montantReference != m) _reference = null;
    _montantReference = m;
    _reference ??= ClientService.instance.nouvelleReference();
    final argent = ArgentPortee.of(context);
    final nav = Navigator.of(context);
    try {
      final c = await ClientService.instance.contribuer(
        reference: _reference!,
        code: widget.collecte == null ? _codeSaisi : null,
        collecteId: widget.collecte?.id,
        montant: m,
        anonyme: _anonyme,
        preuve: preuve,
      );
      argent.rafraichir();
      if (widget.collecte != null) {
        nav.pop(c);
      } else {
        nav.pushReplacement(MaterialPageRoute(builder: (_) => CollecteDetailScreen(collecte: c, message: 'Merci ! Votre contribution de ${fcfa(m)} est enregistrée.')));
      }
    } on ErreurApp catch (e) {
      if (mounted) setState(() => _erreur = e.message);
    } finally {
      if (mounted) setState(() => _occupe = false);
    }
  }

  Widget _saisieMontant() {
    final palette = Theme.of(context).colorScheme;
    final solde = ArgentPortee.of(context).compte?.solde;
    final teinte = couleurCollecte(widget.collecte?.categorie ?? _apercu?.categorie ?? '');
    return Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
      SaisieMontant(
        controller: _montant,
        libelle: 'Montant de votre contribution',
        semantique: 'Montant de votre contribution, en FCFA',
        montants: const [2000, 5000, 10000, 25000],
      ),
      if (solde != null) ...[
        vGap(AppSpace.s),
        NoteInfo(icone: AppIcones.epargner, texte: 'Disponible sur votre épargne : ${fcfa(solde)}'),
      ],
      vGap(AppSpace.m),
      Material(
        color: _anonyme ? teinte.withValues(alpha: .08) : palette.surfaceContainerLow,
        shape: RoundedRectangleBorder(
          borderRadius: BorderRadius.circular(18),
          side: BorderSide(color: _anonyme ? teinte.withValues(alpha: .5) : Colors.transparent, width: 1.4),
        ),
        clipBehavior: Clip.antiAlias,
        child: SwitchListTile(
          contentPadding: const EdgeInsets.symmetric(horizontal: AppSpace.m, vertical: AppSpace.xs),
          value: _anonyme,
          onChanged: (v) => setState(() => _anonyme = v),
          activeThumbColor: Colors.white,
          activeTrackColor: teinte,
          secondary: TuileIcone(icone: _anonyme ? AppIcones.masquer : AppIcones.voir, couleur: teinte, taille: 38),
          title: Text('Contribuer anonymement', style: TextStyle(fontSize: 14, fontWeight: FontWeight.w600, color: palette.onSurface)),
          subtitle: Text('Votre nom n’est pas montré aux autres membres (l’établissement le voit).',
              style: TextStyle(fontSize: 12, color: palette.onSurfaceVariant)),
        ),
      ),
    ]);
  }

  /// La collecte retrouvée avec le code, sur une carte NTÊMO Fin à la couleur de son occasion.
  Widget _apercuCarte(ApercuCollecte a) {
    final teinte = a.ouverte ? couleurCollecte(a.categorie) : const Color(0xFF5A6478);
    final progression = a.total != null && a.objectif != null && a.objectif! > 0 ? (a.total! / a.objectif!).clamp(0.0, 1.0) : null;
    return CarteNtemo(
      couleurs: a.ouverte ? CarteNtemo.depuis(teinte) : CarteNtemo.ardoise,
      entete: EnteteCarte(icone: iconeCollecte(a.categorie), texte: categoriesCollecte[a.categorie] ?? a.categorie),
      child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
        Text(a.titre, maxLines: 2, overflow: TextOverflow.ellipsis, style: const TextStyle(color: Colors.white, fontSize: 17, fontWeight: FontWeight.w700)),
        Text('Organisée par ${a.createurNom} · trésorier ${a.tresorier}', style: const TextStyle(color: blanc85, fontSize: 12.5)),
        if (a.description != null) ...[
          vGap(AppSpace.s),
          Text(a.description!, maxLines: 3, overflow: TextOverflow.ellipsis, style: const TextStyle(color: Colors.white, fontSize: 13, height: 1.35)),
        ],
        vGap(AppSpace.m),
        if (a.total != null) ...[
          FittedBox(
            fit: BoxFit.scaleDown,
            alignment: Alignment.centerLeft,
            child: Text(fcfa(a.total!), style: AppTexte.montant(28, couleur: Colors.white)),
          ),
          Text(a.objectif != null ? 'déjà collectés sur ${fcfa(a.objectif!)}' : 'déjà collectés', style: const TextStyle(color: blanc85, fontSize: 12.5)),
        ] else if (a.objectif != null) ...[
          Text(fcfa(a.objectif!), style: AppTexte.montant(24, couleur: Colors.white)),
          const Text('objectif (le total n’est pas affiché)', style: TextStyle(color: blanc85, fontSize: 12.5)),
        ],
        if (progression != null) ...[
          vGap(AppSpace.m),
          Row(children: [
            Expanded(child: BarreProgression(valeur: progression, couleur: Colors.white, fond: Colors.white24)),
            const SizedBox(width: AppSpace.m),
            Text('${(progression * 100).floor()} %', style: const TextStyle(color: Colors.white, fontSize: 12, fontWeight: FontWeight.w800)),
          ]),
        ],
        vGap(AppSpace.m),
        Text(
          !a.ouverte
              ? 'Cette collecte ne reçoit plus de contributions.'
              : a.dateCloture != null
                  ? 'Clôture le ${jourLisible(a.dateCloture!)}'
                  : 'Ouverte',
          style: const TextStyle(color: Colors.white, fontSize: 12.5, fontWeight: FontWeight.w700),
        ),
      ]),
    );
  }

  @override
  Widget build(BuildContext context) {
    final a = _apercu;
    final avecCode = widget.collecte == null;
    final pret = !avecCode || (a != null && a.ouverte);
    final palette = Theme.of(context).colorScheme;
    final c = widget.collecte;
    return AppScrollPage(
      title: context.tr('Contribuer', "Contribute"),
      // L'erreur juste au-dessus du bouton : toujours visible.
      bottom: Column(mainAxisSize: MainAxisSize.min, children: [
        appErreur(_erreur),
        if (!avecCode || a != null) ...[
          if (pret) appButton(_occupe ? 'Envoi…' : context.tr('Contribuer', "Contribute"), onPressed: _occupe ? null : _contribuer),
        ] else
          appButton(_occupe ? 'Recherche…' : 'Voir la collecte', onPressed: _occupe ? null : _chercher),
      ]),
      children: [
        if (avecCode && a == null) ...[
          vGap(AppSpace.s),
          const EnteteCode(
            icone: AppIcones.collecte,
            couleur: teinteCollectes,
            titre: 'Entrez le code de la collecte',
            texte: 'La personne qui organise la collecte vous l’a envoyé, par SMS ou sur WhatsApp.',
          ),
          vGap(AppSpace.xl),
        ],
        if (avecCode) ...[
          ChampCode(
            controller: _code,
            libelle: 'Code de la collecte',
            couleur: teinteCollectes,
            onChanged: (_) {
              if (_apercu != null) setState(() => _apercu = null);
            },
            onSubmitted: (_) => _chercher(),
          ),
          vGap(AppSpace.l),
        ],
        if (avecCode && a == null)
          const EtapesAccueil(couleur: teinteCollectes, etapes: [
            (icone: AppIcones.cle, texte: 'Saisissez le code reçu'),
            (icone: AppIcones.voir, texte: 'Vérifiez la collecte et son organisateur'),
            (icone: AppIcones.pin, texte: 'Donnez depuis votre épargne, avec votre code PIN'),
          ]),
        if (a != null) Apparition(child: _apercuCarte(a)),
        if (c != null)
          Container(
            padding: const EdgeInsets.all(AppSpace.l),
            decoration: BoxDecoration(
              borderRadius: BorderRadius.circular(20),
              gradient: LinearGradient(
                begin: Alignment.topLeft,
                end: Alignment.bottomRight,
                colors: [couleurCollecte(c.categorie).withValues(alpha: .14), couleurCollecte(c.categorie).withValues(alpha: .04)],
              ),
            ),
            child: Row(children: [
              pastilleCollecte(c.categorie, taille: 48),
              const SizedBox(width: AppSpace.m),
              Expanded(
                child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                  Text('Pour la collecte', style: TextStyle(fontSize: 12.5, color: palette.onSurfaceVariant)),
                  Text(c.titre, style: TextStyle(fontSize: 16.5, fontWeight: FontWeight.w800, color: palette.onSurface)),
                  if (c.total != null && c.objectif != null) ...[
                    vGap(AppSpace.s),
                    BarreProgression(valeur: (c.total! / c.objectif!).clamp(0.0, 1.0), couleur: couleurCollecte(c.categorie), fond: palette.surfaceContainerHigh),
                  ],
                ]),
              ),
            ]),
          ),
        if (pret) ...[vGap(AppSpace.l), _saisieMontant()],
      ],
    );
  }
}
