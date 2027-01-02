import 'package:flutter/material.dart';

import '../../core/app_icones.dart';
import '../../core/app_theme.dart';
import '../../core/preferences_app.dart';
import '../../core/widgets/app_widgets.dart';
import '../../core/widgets/argent_widgets.dart';
import '../../core/widgets/carte_ntemo.dart';
import '../../core/widgets/module_accueil.dart';
import '../../core/widgets/mouvement.dart';
import '../../models/argent.dart';
import '../../services/argent_client.dart';
import '../../services/client_service.dart';
import '../../services/regles.dart';
import 'coffre_carte.dart';
import 'coffre_screen.dart';
import 'partage_coffre.dart';

/// Rejoindre le coffre partagé d'un proche avec son code [COF-05] : on voit le coffre et les règles
/// du partage, puis on le rejoint pour y verser depuis son épargne.
class RejoindreCoffreScreen extends StatefulWidget {
  /// Remplace le serveur dans les tests.
  @visibleForTesting
  static ClientService? serviceDeTest;
  const RejoindreCoffreScreen({super.key});
  @override
  State<RejoindreCoffreScreen> createState() => _RejoindreCoffreScreenState();
}

class _RejoindreCoffreScreenState extends State<RejoindreCoffreScreen> {
  ClientService get _service => RejoindreCoffreScreen.serviceDeTest ?? ClientService.instance;
  final _code = TextEditingController();
  ApercuCoffrePartage? _apercu;
  bool _occupe = false;
  String? _erreur;

  @override
  void dispose() {
    _code.dispose();
    super.dispose();
  }

  String get _saisi => ChampCode.nettoyer(_code.text);

  Future<void> _chercher() async {
    if (_saisi.length != 8) {
      setState(() => _erreur = 'Le code compte 8 caractères (lettres et chiffres).');
      return;
    }
    setState(() {
      _erreur = null;
      _occupe = true;
      _apercu = null;
    });
    try {
      final a = await _service.apercuCoffrePartage(_saisi);
      if (mounted) setState(() => _apercu = a);
    } on ErreurApp catch (e) {
      if (mounted) setState(() => _erreur = e.message);
    } finally {
      if (mounted) setState(() => _occupe = false);
    }
  }

  Future<void> _rejoindre() async {
    setState(() {
      _erreur = null;
      _occupe = true;
    });
    final argent = ArgentPortee.of(context);
    final nav = Navigator.of(context);
    try {
      final id = await _service.rejoindreCoffre(_saisi);
      await argent.rafraichir();
      nav.pushReplacement(MaterialPageRoute(builder: (_) => CoffreScreen(coffreId: id, nouveau: true)));
    } on ErreurApp catch (e) {
      if (mounted) setState(() => _erreur = e.message);
    } finally {
      if (mounted) setState(() => _occupe = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final a = _apercu;
    final deja = a != null && ArgentPortee.of(context).compte?.coffre(a.id) != null;
    Widget? bas;
    if (a == null) {
      bas = appButton(_occupe ? 'Recherche…' : 'Voir le coffre', onPressed: _occupe ? null : _chercher);
    } else if (deja || a.leMien) {
      bas = appButton('Ouvrir le coffre', onPressed: () => Navigator.of(context).pushReplacement(MaterialPageRoute(builder: (_) => CoffreScreen(coffreId: a.id))));
    } else if (a.places > 0) {
      bas = appButton(_occupe ? 'Un instant…' : 'Rejoindre ce coffre', onPressed: _occupe ? null : _rejoindre);
    }
    return AppScrollPage(
      title: context.tr('Rejoindre un coffre', 'Join a vault'),
      bottom: Column(mainAxisSize: MainAxisSize.min, children: [appErreur(_erreur), ?bas]),
      children: [
        if (a == null) ...[
          vGap(AppSpace.s),
          const EnteteCode(
            icone: AppIcones.coffre,
            titre: 'Entrez le code du coffre',
            texte: 'Un proche vous l’a envoyé pour que vous épargniez avec lui, pour un mariage, des études, un projet commun…',
          ),
          vGap(AppSpace.xl),
        ],
        ChampCode(
          cle: const Key('champ-code-coffre'),
          controller: _code,
          libelle: 'Code du coffre',
          onChanged: (_) {
            if (_apercu != null) setState(() => _apercu = null);
          },
          onSubmitted: (_) => _chercher(),
        ),
        if (a == null) ...[
          vGap(AppSpace.xl),
          const EtapesAccueil(couleur: AppColors.blue, etapes: [
            (icone: AppIcones.cle, texte: 'Saisissez le code reçu'),
            (icone: AppIcones.coffre, texte: 'Découvrez le coffre et ses règles'),
            (icone: AppIcones.epargner, texte: 'Versez depuis votre épargne, quand vous voulez'),
          ]),
        ],
        if (a != null) ...[
          vGap(AppSpace.l),
          Apparition(child: _Apercu(apercu: a)),
          vGap(AppSpace.m),
          Apparition(
            rang: 1,
            child: Container(
              padding: const EdgeInsets.all(AppSpace.l),
              decoration: BoxDecoration(color: Theme.of(context).colorScheme.surfaceContainerLow, borderRadius: BorderRadius.circular(18)),
              child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                Text('Comment ça marche', style: TextStyle(fontSize: 14.5, fontWeight: FontWeight.w800, color: Theme.of(context).colorScheme.onSurface)),
                vGap(AppSpace.s),
                const ReglesPartage(),
              ]),
            ),
          ),
          vGap(AppSpace.m),
          if (a.leMien)
            const EncadreInfo(icone: AppIcones.info, texte: 'C’est votre propre coffre : vous y versez déjà depuis votre épargne.')
          else if (deja)
            const EncadreInfo(icone: AppIcones.info, texte: 'Vous participez déjà à ce coffre.')
          else if (a.places == 0)
            Text('Ce coffre n’a plus de place pour un nouveau participant.', style: TextStyle(fontSize: 13, color: Theme.of(context).colorScheme.error, fontWeight: FontWeight.w700)),
        ],
      ],
    );
  }
}

/// Le coffre tel qu'on le découvre avant de le rejoindre : sa carte, puis trois repères.
class _Apercu extends StatelessWidget {
  final ApercuCoffrePartage apercu;
  const _Apercu({required this.apercu});

  @override
  Widget build(BuildContext context) {
    final a = apercu;
    final palette = Theme.of(context).colorScheme;
    Widget repere(IconData icone, String valeur, String libelle) => Expanded(
          child: Container(
            padding: const EdgeInsets.all(AppSpace.m),
            decoration: BoxDecoration(color: palette.surfaceContainerLow, borderRadius: BorderRadius.circular(18)),
            child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              Icon(icone, size: 18, color: couleurCoffre(a.categorie)),
              vGap(AppSpace.s),
              FittedBox(
                fit: BoxFit.scaleDown,
                alignment: Alignment.centerLeft,
                child: Text(valeur, style: TextStyle(fontSize: 15, fontWeight: FontWeight.w800, color: palette.onSurface)),
              ),
              Text(libelle, maxLines: 1, overflow: TextOverflow.ellipsis, style: TextStyle(fontSize: 11.5, color: palette.onSurfaceVariant)),
            ]),
          ),
        );
    return Column(children: [
      Container(
        width: double.infinity,
        padding: const EdgeInsets.all(AppSpace.l),
        decoration: BoxDecoration(
          borderRadius: BorderRadius.circular(22),
          gradient: LinearGradient(colors: degradeCoffre(a.categorie)),
        ),
        child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
          Row(children: [
            Icon(iconeCoffre(a.categorie), color: Colors.white, size: 20),
            const SizedBox(width: 8),
            Expanded(child: Text(categoriesCoffre[a.categorie] ?? 'Coffre', style: const TextStyle(color: blanc85, fontSize: 12.5, fontWeight: FontWeight.w600))),
          ]),
          vGap(AppSpace.m),
          Text(a.nom, maxLines: 2, overflow: TextOverflow.ellipsis, style: const TextStyle(color: Colors.white, fontSize: 19, fontWeight: FontWeight.w800)),
          Text('Coffre ${deNom(a.proprietaire)}', style: const TextStyle(color: blanc85, fontSize: 12.5)),
        ]),
      ),
      vGap(AppSpace.m),
      Row(children: [
        repere(AppIcones.conseil, a.objectif == null ? 'Aucun' : fcfa(a.objectif!), 'Objectif'),
        const SizedBox(width: AppSpace.s),
        repere(a.bloque ? AppIcones.cadenas : AppIcones.calendrier, a.dateCible == null ? 'Libre' : jourLisible(a.dateCible!), a.bloque ? 'Bloqué jusqu’au' : 'Échéance'),
        const SizedBox(width: AppSpace.s),
        repere(AppIcones.communaute, '${a.participants}', a.participants > 1 ? 'Participants' : 'Participant'),
      ]),
    ]);
  }
}
