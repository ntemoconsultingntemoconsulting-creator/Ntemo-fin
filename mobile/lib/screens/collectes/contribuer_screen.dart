import '../../core/preferences_app.dart';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';

import '../../core/app_theme.dart';
import '../../core/app_icones.dart';
import '../../core/widgets/app_widgets.dart';
import '../../core/widgets/argent_widgets.dart';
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
    final solde = ArgentPortee.of(context).compte?.solde;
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
      appCard(
        SwitchListTile(
          contentPadding: EdgeInsets.zero,
          value: _anonyme,
          onChanged: (v) => setState(() => _anonyme = v),
          activeThumbColor: AppColors.green,
          secondary: const TuileIcone(icone: AppIcones.masquer, taille: 38),
          title: const Text('Contribuer anonymement', style: TextStyle(fontSize: 14, fontWeight: FontWeight.w600)),
          subtitle: const Text('Votre nom n’est pas montré aux autres membres (l’établissement le voit).', style: TextStyle(fontSize: 12)),
        ),
        padding: const EdgeInsets.symmetric(horizontal: AppSpace.l, vertical: AppSpace.xs),
      ),
    ]);
  }

  /// La collecte retrouvée avec le code, avant de contribuer.
  Widget _apercuCarte(ApercuCollecte a) => appCard(Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
        Row(children: [
          pastilleCollecte(a.categorie),
          const SizedBox(width: AppSpace.m),
          Expanded(
            child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              Text(a.titre, style: const TextStyle(fontSize: 17, fontWeight: FontWeight.w700, color: AppColors.ink)),
              Text('${categoriesCollecte[a.categorie] ?? a.categorie} · organisée par ${a.createurNom}',
                  style: const TextStyle(fontSize: 12.5, color: AppColors.muted)),
            ]),
          ),
        ]),
        if (a.description != null) ...[vGap(AppSpace.m), Text(a.description!, style: const TextStyle(fontSize: 13.5, color: AppColors.ink, height: 1.4))],
        if (a.total != null && a.objectif != null) ...[
          vGap(AppSpace.l),
          BarreProgression(valeur: a.total! / a.objectif!, couleur: couleurCollecte(a.categorie)),
        ],
        const Divider(height: 26, color: AppColors.line),
        if (a.total != null) infoRow('Déjà collecté', a.objectif != null ? '${fcfa(a.total!)} sur ${fcfa(a.objectif!)}' : fcfa(a.total!)),
        if (a.total == null && a.objectif != null) infoRow('Objectif', fcfa(a.objectif!)),
        if (a.dateCloture != null) infoRow('Clôture', jourLisible(a.dateCloture!)),
        infoRow('Trésorier', a.tresorier),
        if (!a.ouverte) ...[
          vGap(AppSpace.s),
          const Text('Cette collecte ne reçoit plus de contributions.', style: TextStyle(fontSize: 13, color: AppColors.rouge, fontWeight: FontWeight.w700)),
        ],
      ]));

  @override
  Widget build(BuildContext context) {
    final a = _apercu;
    final avecCode = widget.collecte == null;
    final pret = !avecCode || (a != null && a.ouverte);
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
        if (avecCode) ...[
          appCard(Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
            Row(children: [
              TuileIcone(icone: AppIcones.cle, taille: 38),
              SizedBox(width: AppSpace.m),
              Expanded(
                child: Text('Le code reçu de la personne qui organise la collecte.',
                    style: TextStyle(fontSize: 13, color: Theme.of(context).colorScheme.onSurfaceVariant, height: 1.4)),
              ),
            ]),
            vGap(AppSpace.l),
            MergeSemantics(
              child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                appLabel('Code de la collecte'),
                TextField(
                  controller: _code,
                  textCapitalization: TextCapitalization.characters,
                  inputFormatters: [
                    FilteringTextInputFormatter.allow(RegExp(r'[A-Za-z0-9 -]')),
                    LengthLimitingTextInputFormatter(10),
                    TextInputFormatter.withFunction((_, v) => v.copyWith(text: v.text.toUpperCase())),
                  ],
                  decoration: appInputDecoration('Ex. : K7MP2QXA'),
                  style: TextStyle(fontSize: 20, letterSpacing: 4, fontWeight: FontWeight.w800, color: Theme.of(context).colorScheme.primary),
                  onChanged: (_) {
                    if (_apercu != null) setState(() => _apercu = null);
                  },
                  onSubmitted: (_) => _chercher(),
                ),
              ]),
            ),
          ])),
          vGap(AppSpace.l),
        ],
        if (a != null) Apparition(child: _apercuCarte(a)),
        if (widget.collecte != null)
          appCard(Row(children: [
            pastilleCollecte(widget.collecte!.categorie),
            const SizedBox(width: AppSpace.m),
            Expanded(
              child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                Text('Pour la collecte', style: TextStyle(fontSize: 12.5, color: Theme.of(context).colorScheme.onSurfaceVariant)),
                Text(widget.collecte!.titre, style: TextStyle(fontSize: 16, fontWeight: FontWeight.w700, color: Theme.of(context).colorScheme.onSurface)),
              ]),
            ),
          ])),
        if (pret) ...[vGap(AppSpace.l), _saisieMontant()],
      ],
    );
  }
}
