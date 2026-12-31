import '../../core/preferences_app.dart';
import 'package:flutter/material.dart';

import '../../core/app_theme.dart';
import '../../core/widgets/app_widgets.dart';
import '../../core/widgets/argent_widgets.dart';
import '../../core/widgets/carte_ntemo.dart';
import '../../core/widgets/module_accueil.dart';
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
        if (a == null) ...[
          vGap(AppSpace.s),
          const EnteteCode(
            icone: AppIcones.tontine,
            titre: 'Entrez le code d’invitation',
            texte: 'La personne qui organise la tontine vous l’a envoyé, par SMS ou sur WhatsApp.',
          ),
          vGap(AppSpace.xl),
        ],
        ChampCode(
          cle: const Key('champ-code-tontine'),
          controller: _code,
          libelle: 'Code d’invitation',
          onChanged: (_) {
            if (_apercu != null) setState(() => _apercu = null);
          },
          onSubmitted: (_) => _chercher(),
        ),
        if (a == null) ...[
          vGap(AppSpace.xl),
          const EtapesAccueil(couleur: AppColors.blue, etapes: [
            (icone: AppIcones.cle, texte: 'Saisissez le code reçu'),
            (icone: AppIcones.document, texte: 'Lisez le règlement de la tontine'),
            (icone: AppIcones.enAttente, texte: 'L’organisateur valide votre demande'),
          ]),
        ],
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
            Apparition(rang: 2, child: AccordReglement(valeur: _accepte, onChanged: (v) => setState(() => _accepte = v))),
        ],
      ],
    );
  }
}

/// Case « J'ai lu le règlement et je l'accepte » : le bloc devient vert une fois cochée.
class AccordReglement extends StatelessWidget {
  final bool valeur;
  final ValueChanged<bool> onChanged;
  const AccordReglement({super.key, required this.valeur, required this.onChanged});

  @override
  Widget build(BuildContext context) {
    final palette = Theme.of(context).colorScheme;
    return Material(
      color: valeur ? AppColors.green.withValues(alpha: .1) : palette.surfaceContainerLow,
      shape: RoundedRectangleBorder(
        borderRadius: BorderRadius.circular(18),
        side: BorderSide(color: valeur ? AppColors.green : Colors.transparent, width: 1.6),
      ),
      clipBehavior: Clip.antiAlias,
      child: MergeSemantics(
        child: CheckboxListTile(
          key: const Key('accepte-reglement'),
          contentPadding: const EdgeInsets.symmetric(horizontal: AppSpace.s, vertical: AppSpace.xs),
          controlAffinity: ListTileControlAffinity.leading,
          value: valeur,
          activeColor: AppColors.green,
          shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12)),
          onChanged: (v) => onChanged(v == true),
          title: Text('J’ai lu le règlement et je l’accepte.', style: TextStyle(fontSize: 14, fontWeight: FontWeight.w700, color: palette.onSurface)),
        ),
      ),
    );
  }
}

/// La tontine telle qu'on la découvre avant d'y entrer : une carte NTÊMO Fin (nom, organisateur,
/// cagnotte, places prises), puis trois repères (cotisation, membres, ordre de passage).
class CarteApercuTontine extends StatelessWidget {
  final ApercuTontine apercu;
  const CarteApercuTontine({super.key, required this.apercu});

  @override
  Widget build(BuildContext context) {
    final a = apercu;
    final palette = Theme.of(context).colorScheme;
    final frequence = frequencesTontine[a.frequence]?.toLowerCase() ?? '';
    Widget repere(IconData icone, String valeur, String libelle) => Expanded(
          child: Container(
            padding: const EdgeInsets.all(AppSpace.m),
            decoration: BoxDecoration(color: palette.surfaceContainerLow, borderRadius: BorderRadius.circular(18)),
            child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              Icon(icone, size: 18, color: AppColors.blue),
              vGap(AppSpace.s),
              FittedBox(
                fit: BoxFit.scaleDown,
                alignment: Alignment.centerLeft,
                child: Text(valeur, style: TextStyle(fontSize: 15, fontWeight: FontWeight.w800, color: palette.onSurface, fontFeatures: const [FontFeature.tabularFigures()])),
              ),
              Text(libelle, maxLines: 1, overflow: TextOverflow.ellipsis, style: TextStyle(fontSize: 11.5, color: palette.onSurfaceVariant)),
            ]),
          ),
        );
    return Column(children: [
      CarteNtemo(
        couleurs: CarteNtemo.bleu,
        entete: const EnteteCarte(icone: AppIcones.tontine, texte: 'Tontine'),
        child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
          Text(a.nom, maxLines: 2, overflow: TextOverflow.ellipsis, style: const TextStyle(color: Colors.white, fontSize: 17, fontWeight: FontWeight.w700)),
          Text('Organisée par ${a.createurNom}', style: const TextStyle(color: blanc85, fontSize: 12.5)),
          vGap(AppSpace.m),
          const Text('Cagnotte de chaque tour', style: TextStyle(color: blanc85, fontSize: 12)),
          FittedBox(
            fit: BoxFit.scaleDown,
            alignment: Alignment.centerLeft,
            child: Text(fcfa(a.cagnotte), style: AppTexte.montant(28, couleur: Colors.white)),
          ),
          vGap(AppSpace.m),
          Row(children: [
            Expanded(child: BarreProgression(valeur: a.nbMembres == 0 ? 0 : a.nbInscrits / a.nbMembres, couleur: Colors.white, fond: Colors.white24)),
            const SizedBox(width: AppSpace.m),
            Text('${a.nbInscrits}/${a.nbMembres} places', style: const TextStyle(color: Colors.white, fontSize: 12, fontWeight: FontWeight.w800)),
          ]),
        ]),
      ),
      if (a.description != null) ...[
        vGap(AppSpace.m),
        Container(
          width: double.infinity,
          padding: const EdgeInsets.all(AppSpace.l),
          decoration: BoxDecoration(color: palette.surfaceContainerLow, borderRadius: BorderRadius.circular(18)),
          child: Text(a.description!, style: TextStyle(fontSize: 13.5, color: palette.onSurface, height: 1.4)),
        ),
      ],
      vGap(AppSpace.m),
      Row(children: [
        repere(AppIcones.epargner, fcfa(a.cotisation), frequence.isEmpty ? 'Cotisation' : frequence),
        const SizedBox(width: AppSpace.s),
        repere(AppIcones.communaute, '${a.nbInscrits} sur ${a.nbMembres}', 'Membres'),
        const SizedBox(width: AppSpace.s),
        repere(a.modeOrdre == 'TIRAGE' ? AppIcones.automatique : AppIcones.suivant, a.modeOrdre == 'TIRAGE' ? 'Tirage' : 'Arrivée', 'Ordre'),
      ]),
    ]);
  }
}

/// Règlement de la tontine, à lire avant d'accepter [TON-09] : une règle par ligne, avec son icône.
class ReglementTontine extends StatelessWidget {
  final ApercuTontine apercu;
  const ReglementTontine({super.key, required this.apercu});

  @override
  Widget build(BuildContext context) {
    final a = apercu;
    final palette = Theme.of(context).colorScheme;
    final frequence = frequencesTontine[a.frequence]?.toLowerCase() ?? '';
    Widget regle(IconData icone, String texte) => Padding(
          padding: const EdgeInsets.only(bottom: AppSpace.m),
          child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
            Container(
              width: 30,
              height: 30,
              decoration: BoxDecoration(color: palette.surface, shape: BoxShape.circle),
              child: Icon(icone, size: 15, color: AppColors.blue),
            ),
            const SizedBox(width: AppSpace.m),
            Expanded(
              child: Padding(
                padding: const EdgeInsets.only(top: 5),
                child: Text(texte, style: TextStyle(fontSize: 13, color: palette.onSurface, height: 1.4)),
              ),
            ),
          ]),
        );
    return Container(
      width: double.infinity,
      padding: const EdgeInsets.fromLTRB(AppSpace.l, AppSpace.l, AppSpace.l, AppSpace.xs),
      decoration: BoxDecoration(color: palette.surfaceContainerLow, borderRadius: BorderRadius.circular(22)),
      child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
        Row(children: [
          const TuileIcone(icone: AppIcones.document, taille: 36),
          const SizedBox(width: AppSpace.m),
          Text('Règlement', style: TextStyle(fontWeight: FontWeight.w800, fontSize: 15.5, color: palette.onSurface)),
        ]),
        vGap(AppSpace.l),
        regle(AppIcones.epargner, 'Je cotise ${fcfa(a.cotisation)} à chaque tour, $frequence, pendant ${a.nbMembres} tours, depuis mon épargne NTÊMO.'),
        regle(AppIcones.garantie, 'Je verse une garantie de ${fcfa(a.garantie)} avant le démarrage. Elle m’est rendue en fin de cycle.'),
        regle(AppIcones.horloge, 'Si je ne cotise pas ${a.delaiGraceJours} jour${a.delaiGraceJours > 1 ? 's' : ''} après la date du tour, '
            'ma garantie paie à ma place et je devrai la reconstituer.'),
        regle(AppIcones.attention, 'Chaque retard coûte ${fcfa(a.penaliteRetard)}, retenus sur ma garantie en fin de cycle.'),
        regle(AppIcones.etablissement, 'Mon établissement prélève ${pourcentage(a.tauxCommission)} de chaque cagnotte versée.'),
        regle(AppIcones.cadenas, 'Une fois la tontine démarrée, je ne peux plus la quitter avant la fin du cycle.'),
      ]),
    );
  }
}
