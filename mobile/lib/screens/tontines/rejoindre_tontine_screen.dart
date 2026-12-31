import '../../core/preferences_app.dart';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';

import '../../core/app_theme.dart';
import '../../core/widgets/app_widgets.dart';
import '../../core/widgets/argent_widgets.dart';
import '../../core/widgets/mouvement.dart';
import '../../models/tontine.dart';
import '../../services/client_service.dart';
import '../../services/regles.dart';
import '../../services/tontines_suivi.dart';
import 'tontine_detail_screen.dart';
import '../../core/app_icones.dart';

/// Adhésion par code [TON-03] : le client saisit le code reçu, lit le règlement, l'accepte, puis
/// attend que le créateur valide sa demande.
class RejoindreTontineScreen extends StatefulWidget {
  const RejoindreTontineScreen({super.key});
  @override
  State<RejoindreTontineScreen> createState() => _RejoindreTontineScreenState();
}

class _RejoindreTontineScreenState extends State<RejoindreTontineScreen> {
  final _code = TextEditingController();
  ApercuTontine? _apercu;
  bool _accepte = false;
  bool _occupe = false;
  String? _erreur;

  @override
  void dispose() {
    _code.dispose();
    super.dispose();
  }

  Future<void> _chercher() async {
    final code = _code.text.replaceAll(RegExp(r'[\s-]'), '').toUpperCase();
    if (code.length != 8) {
      setState(() => _erreur = 'Le code compte 8 caractères (lettres et chiffres).');
      return;
    }
    setState(() {
      _erreur = null;
      _occupe = true;
      _apercu = null;
      _accepte = false;
    });
    try {
      final a = await ClientService.instance.apercuTontine(code);
      if (mounted) setState(() => _apercu = a);
    } on ErreurApp catch (e) {
      if (mounted) setState(() => _erreur = e.message);
    } finally {
      if (mounted) setState(() => _occupe = false);
    }
  }

  Future<void> _rejoindre() async {
    final a = _apercu!;
    setState(() {
      _erreur = null;
      _occupe = true;
    });
    final suivi = TontinesPortee.of(context);
    final nav = Navigator.of(context);
    try {
      final t = await ClientService.instance.rejoindreTontine(_code.text.replaceAll(RegExp(r'[\s-]'), '').toUpperCase());
      suivi.remplacer(t);
      nav.pushReplacement(MaterialPageRoute(builder: (_) => TontineDetailScreen(tontineId: a.id)));
    } on ErreurApp catch (e) {
      if (mounted) setState(() => _erreur = e.message);
    } finally {
      if (mounted) setState(() => _occupe = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final a = _apercu;
    final dejaLa = a != null && (a.dejaMembre || a.demandeEnAttente);
    Widget? bas;
    if (a == null) {
      bas = appButton(_occupe ? 'Recherche…' : 'Voir la tontine', onPressed: _occupe ? null : _chercher);
    } else if (dejaLa) {
      bas = appButton('Ouvrir la tontine', onPressed: () => Navigator.of(context).pushReplacement(
            MaterialPageRoute(builder: (_) => TontineDetailScreen(tontineId: a.id)),
          ));
    } else if (a.ouverte) {
      bas = appButton(_occupe ? 'Envoi…' : 'Demander à rejoindre', onPressed: _occupe || !_accepte ? null : _rejoindre);
    }
    return AppScrollPage(
      title: context.tr('Rejoindre une tontine', "Join a tontine"),
      // L'erreur juste au-dessus du bouton : toujours visible.
      bottom: Column(mainAxisSize: MainAxisSize.min, children: [
        appErreur(_erreur),
        ?bas,
      ]),
      children: [
        appCard(Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
          Row(children: [
            TuileIcone(icone: AppIcones.cle, taille: 38),
            SizedBox(width: AppSpace.m),
            Expanded(
              child: Text('Le code reçu de la personne qui organise la tontine.',
                  style: TextStyle(fontSize: 13, color: Theme.of(context).colorScheme.onSurfaceVariant, height: 1.4)),
            ),
          ]),
          vGap(AppSpace.l),
          MergeSemantics(
            child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              appLabel('Code d’invitation'),
              TextField(
                key: const Key('champ-code-tontine'),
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
        if (a != null) ...[
          vGap(AppSpace.l),
          Apparition(child: CarteApercuTontine(apercu: a)),
          vGap(AppSpace.m),
          Apparition(rang: 1, child: ReglementTontine(apercu: a)),
          vGap(AppSpace.m),
          if (dejaLa)
            EncadreInfo(
              icone: AppIcones.info,
              texte: a.dejaMembre ? 'Vous êtes déjà membre de cette tontine.' : 'Votre demande est déjà envoyée : le créateur doit l’accepter.',
            )
          else if (!a.ouverte)
            Text('Cette tontine n’accepte plus de nouveaux membres.', style: TextStyle(fontSize: 13, color: Theme.of(context).colorScheme.error, fontWeight: FontWeight.w700))
          else
            AccordReglement(valeur: _accepte, onChanged: (v) => setState(() => _accepte = v)),
        ],
      ],
    );
  }
}

/// Case « J'ai lu le règlement et je l'accepte », dans une carte.
class AccordReglement extends StatelessWidget {
  final bool valeur;
  final ValueChanged<bool> onChanged;
  const AccordReglement({super.key, required this.valeur, required this.onChanged});

  @override
  Widget build(BuildContext context) => appCard(
        MergeSemantics(
          child: CheckboxListTile(
            key: const Key('accepte-reglement'),
            contentPadding: EdgeInsets.zero,
            controlAffinity: ListTileControlAffinity.leading,
            value: valeur,
            activeColor: AppColors.green,
            shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12)),
            onChanged: (v) => onChanged(v == true),
            title: Text('J’ai lu le règlement et je l’accepte.', style: TextStyle(fontSize: 14, fontWeight: FontWeight.w600, color: Theme.of(context).colorScheme.onSurface)),
          ),
        ),
        padding: const EdgeInsets.symmetric(horizontal: AppSpace.s, vertical: AppSpace.xs),
        color: valeur ? Theme.of(context).colorScheme.secondaryContainer : Colors.white,
      );
}

/// La tontine telle qu'on la découvre avant d'y entrer : organisateur, cotisation, membres, cagnotte.
class CarteApercuTontine extends StatelessWidget {
  final ApercuTontine apercu;
  const CarteApercuTontine({super.key, required this.apercu});

  @override
  Widget build(BuildContext context) {
    final a = apercu;
    return appCard(Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
      Row(children: [
        const TuileIcone(icone: AppIcones.tontine, taille: 46),
        const SizedBox(width: AppSpace.m),
        Expanded(
          child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
            Text(a.nom, style: TextStyle(fontSize: 17, fontWeight: FontWeight.w700, color: Theme.of(context).colorScheme.onSurface)),
            Text('Organisée par ${a.createurNom}', style: TextStyle(fontSize: 12.5, color: Theme.of(context).colorScheme.onSurfaceVariant)),
          ]),
        ),
      ]),
      if (a.description != null) ...[vGap(AppSpace.m), Text(a.description!, style: TextStyle(fontSize: 13.5, color: Theme.of(context).colorScheme.onSurface, height: 1.4))],
      vGap(AppSpace.l),
      Text('Cagnotte de chaque tour', style: TextStyle(fontSize: 12.5, color: Theme.of(context).colorScheme.onSurfaceVariant)),
      Text(fcfa(a.cagnotte), style: AppTexte.montant(24)),
      vGap(AppSpace.s),
      BarreProgression(valeur: a.nbMembres == 0 ? 0 : a.nbInscrits / a.nbMembres, couleur: AppColors.blue),
      Divider(height: 26, color: Theme.of(context).colorScheme.outlineVariant),
      infoRow('Cotisation', '${fcfa(a.cotisation)} · ${frequencesTontine[a.frequence]?.toLowerCase() ?? ''}'),
      infoRow('Membres', '${a.nbInscrits} sur ${a.nbMembres}'),
      infoRow('Ordre de passage', a.modeOrdre == 'TIRAGE' ? 'Tirage au sort' : 'Ordre d’arrivée'),
    ]));
  }
}

/// Règlement de la tontine, à lire avant d'accepter [TON-09].
class ReglementTontine extends StatelessWidget {
  final ApercuTontine apercu;
  const ReglementTontine({super.key, required this.apercu});

  @override
  Widget build(BuildContext context) {
    final a = apercu;
    final frequence = frequencesTontine[a.frequence]?.toLowerCase() ?? '';
    return appCard(Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
      Row(children: [
        TuileIcone(icone: AppIcones.document, taille: 36),
        SizedBox(width: AppSpace.m),
        Text('Règlement', style: TextStyle(fontWeight: FontWeight.w700, fontSize: 15.5, color: Theme.of(context).colorScheme.onSurface)),
      ]),
      vGap(AppSpace.m),
      _regle('Je cotise ${fcfa(a.cotisation)} à chaque tour, $frequence, pendant ${a.nbMembres} tours, depuis mon épargne NTÊMO.'),
      _regle('Je verse une garantie de ${fcfa(a.garantie)} avant le démarrage. Elle m’est rendue en fin de cycle.'),
      _regle('Si je ne cotise pas ${a.delaiGraceJours} jour${a.delaiGraceJours > 1 ? 's' : ''} après la date du tour, '
          'ma garantie paie à ma place et je devrai la reconstituer.'),
      _regle('Chaque retard coûte ${fcfa(a.penaliteRetard)}, retenus sur ma garantie en fin de cycle.'),
      _regle('Mon établissement prélève ${pourcentage(a.tauxCommission)} de chaque cagnotte versée.'),
      _regle('Une fois la tontine démarrée, je ne peux plus la quitter avant la fin du cycle.'),
    ]));
  }

  static Widget _regle(String texte) => Padding(
        padding: const EdgeInsets.only(bottom: AppSpace.s + 2),
        child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
          const Padding(padding: EdgeInsets.only(top: 1), child: Icon(AppIcones.succes, size: 17, color: AppColors.green)),
          const SizedBox(width: AppSpace.s + 2),
          Expanded(child: Text(texte, style: const TextStyle(fontSize: 13, color: AppColors.ink, height: 1.4))),
        ]),
      );
}
