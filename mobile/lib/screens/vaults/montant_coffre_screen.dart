import '../../core/preferences_app.dart';
import 'package:flutter/material.dart';

import '../../core/app_icones.dart';
import '../../core/app_theme.dart';
import '../../core/widgets/app_widgets.dart';
import '../../core/widgets/argent_widgets.dart';
import '../../core/widgets/carte_ntemo.dart';
import '../../core/widgets/mouvement.dart';
import '../../models/argent.dart';
import '../../services/argent_client.dart';
import '../../services/client_service.dart';
import '../../services/regles.dart';
import '../security/clavier_pin.dart';
import 'coffre_carte.dart';
import 'nouveau_coffre_screen.dart';

/// « Épargner » depuis l'accueil : choisir un coffre, puis le montant à y mettre de côté.
class EpargnerScreen extends StatelessWidget {
  const EpargnerScreen({super.key});
  @override
  Widget build(BuildContext context) => const MontantCoffreScreen(ajout: true);
}

/// Ajouter de l'argent à un coffre (depuis l'épargne) ou en retirer (vers l'épargne), en trois temps :
/// le montant, le récapitulatif, le résultat. Un retrait d'un coffre bloqué avant sa date est un
/// déblocage anticipé : délai et frais de l'établissement, annoncés avant de confirmer [RG-08].
/// Sans `coffreId` (ajout depuis « Épargner »), le client choisit d'abord le coffre.
class MontantCoffreScreen extends StatefulWidget {
  final String? coffreId;
  final bool ajout;
  const MontantCoffreScreen({super.key, this.coffreId, required this.ajout}) : assert(coffreId != null || ajout);
  @override
  State<MontantCoffreScreen> createState() => _MontantCoffreScreenState();
}

enum _Etape { saisie, recapitulatif, termine }

class _MontantCoffreScreenState extends State<MontantCoffreScreen> {
  final _montant = TextEditingController();
  var _etape = _Etape.saisie;
  late String? _coffreId = widget.coffreId;
  int? _valeur;
  String? _reference;
  Map<String, dynamic>? _resultat;
  bool _occupe = false;
  String? _erreur;

  bool get _ajout => widget.ajout;
  bool get _choisir => widget.coffreId == null;

  @override
  void dispose() {
    _montant.dispose();
    super.dispose();
  }

  void _continuer(CompteClient c, CoffreClient? k) {
    final m = montantSaisi(_montant.text);
    String? e;
    if (k == null) {
      e = 'Choisissez le coffre.';
    } else if (m == null || m < 100) {
      e = 'Saisissez un montant d’au moins 100 FCFA.';
    } else if (_ajout && m > c.solde) {
      e = 'Votre épargne disponible est de ${fcfa(c.solde)}.';
    } else if (!_ajout && m > k.solde) {
      e = 'Le coffre contient ${fcfa(k.solde)}.';
    } else if (!_ajout && k.retraitAnticipe && (c.conditionsCoffres ?? const ConditionsCoffres()).fraisAnticipe(m) >= m) {
      e = 'Montant trop faible : les frais de déblocage anticipé le dépassent.';
    }
    setState(() {
      _erreur = e;
      if (e != null) return;
      _valeur = m;
      // Nouvelle demande : nouvelle référence, gardée si l'on réessaie la confirmation.
      _reference = ClientService.instance.nouvelleReference();
      _etape = _Etape.recapitulatif;
    });
  }

  Future<void> _confirmer() async {
    // Retrait : code PIN demandé avant l'envoi [CPT-03]. Versement dans le coffre d'un proche aussi :
    // l'argent ne revient plus au client, comme pour une contribution à une collecte [COF-05].
    final partage = ArgentPortee.of(context).compte?.coffre(_coffreId!)?.estParticipant ?? false;
    final pin = !_ajout || partage;
    final preuve = !pin
        ? null
        : await demanderPin(
            context,
            titre: _ajout ? 'Versement de ${fcfa(_valeur!)}' : 'Retrait de ${fcfa(_valeur!)}',
            detail: 'Saisissez votre code PIN pour confirmer.',
          );
    if (pin && preuve == null) return;
    if (!mounted) return;
    setState(() {
      _occupe = true;
      _erreur = null;
    });
    final service = ClientService.instance;
    final argent = ArgentPortee.of(context);
    try {
      if (_ajout) {
        await service.alimenterCoffre(reference: _reference!, coffreId: _coffreId!, montant: _valeur!, preuve: preuve);
        _resultat = {'statut': 'REUSSIE'};
      } else {
        _resultat = await service.retirerCoffre(reference: _reference!, coffreId: _coffreId!, montant: _valeur!, preuve: preuve!);
      }
      await argent.rafraichir();
      if (mounted) setState(() => _etape = _Etape.termine);
    } on ErreurApp catch (e) {
      if (mounted) setState(() => _erreur = e.message);
    } finally {
      if (mounted) setState(() => _occupe = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final c = ArgentPortee.of(context).compte;
    final titre = _choisir ? context.tr('Épargner', "Save") : (_ajout ? 'Ajouter au coffre' : 'Retirer du coffre');
    if (_etape == _Etape.termine) return _termine(titre);
    if (c == null) return AppPage(title: titre, child: const Center(child: CircularProgressIndicator()));
    final coffres = c.listeCoffres;
    // Un seul coffre : il est choisi d'office.
    if (_choisir && _coffreId == null && coffres.length == 1) _coffreId = coffres.first.id;
    final k = _coffreId == null ? null : c.coffre(_coffreId!);
    if (_choisir && coffres.isEmpty) return _sansCoffre(titre, c);
    if (!_choisir && k == null) {
      return AppPage(title: titre, child: const EmptyState(icon: AppIcones.cadenas, title: 'Coffre introuvable', message: 'Il a peut-être été clôturé.'));
    }
    return _etape == _Etape.saisie ? _saisie(titre, c, k) : _recapitulatif(titre, c, k!);
  }

  Widget _sansCoffre(String titre, CompteClient c) => AppScrollPage(
    title: titre,
    children: [
      appCard(const EmptyState(
        icon: AppIcones.epargner,
        title: 'Créez d’abord un coffre',
        message: 'Un coffre met de côté l’argent d’un projet : maison, études, voyage… Vous y versez ensuite ce que vous voulez, quand vous voulez.',
      )),
      vGap(AppSpace.l),
      if (c.peutCreerCoffre)
        appButton('Créer un coffre',
            onPressed: () => Navigator.of(context).pushReplacement(MaterialPageRoute(builder: (_) => const NouveauCoffreScreen()))),
    ],
  );

  Widget _saisie(String titre, CompteClient c, CoffreClient? k) {
    final cond = c.conditionsCoffres ?? const ConditionsCoffres();
    final maxi = _ajout ? c.solde : k!.solde;
    var rang = 0;
    Widget bloc(Widget enfant) => Apparition(rang: rang++, child: enfant);
    return AppScrollPage(
      title: titre,
      bottom: appButton('Continuer', onPressed: () => _continuer(c, k)),
      children: [
        bloc(_EtapesCoffre(etape: 0, teinte: _ajout ? AppColors.green : AppColors.blue)),
        vGap(AppSpace.l),
        bloc(_CarteSource(
          couleurs: _ajout ? CarteNtemo.depuis(AppColors.green) : degradeCoffre(k!.categorie),
          icone: _ajout ? AppIcones.portefeuille : iconeCoffre(k!.categorie),
          entete: _ajout ? 'Mon épargne' : 'Coffre « ${k!.nom} »',
          libelle: _choisir ? 'Pris sur votre épargne disponible' : (_ajout ? 'Épargne disponible' : 'Dans le coffre'),
          montant: maxi,
        )),
        if (_choisir) ...[
          bloc(sectionTitle('Vers quel coffre ?')),
          for (final x in c.listeCoffres)
            bloc(Padding(
              padding: const EdgeInsets.only(bottom: AppSpace.s + 2),
              child: _ChoixCoffre(coffre: x, choisi: x.id == _coffreId, onTap: () => setState(() => _coffreId = x.id)),
            )),
          if (c.peutCreerCoffre)
            Align(
              alignment: Alignment.centerLeft,
              child: TextButton.icon(
                onPressed: () => Navigator.of(context).push(MaterialPageRoute(builder: (_) => const NouveauCoffreScreen())),
                icon: const Icon(AppIcones.ajouter, size: 18),
                label: const Text('Nouveau coffre'),
              ),
            ),
          vGap(AppSpace.s),
        ] else
          vGap(AppSpace.xl),
        bloc(SaisieMontant(
          controller: _montant,
          champ: const Key('champ-montant-coffre'),
          libelle: _ajout ? 'Montant à mettre de côté' : 'Montant à retirer',
          montants: const [2000, 5000, 10000, 20000],
          maxi: maxi,
        )),
        if (_erreur != null) ...[vGap(AppSpace.m), appErreur(_erreur)],
        vGap(AppSpace.l),
        bloc(NoteInfo(
          icone: _ajout ? AppIcones.info : (k!.retraitAnticipe ? AppIcones.cadenas : AppIcones.info),
          texte: _ajout
              ? 'L’argent passe de votre épargne au coffre, sans frais. Il reste détenu par votre établissement.'
                  '${k != null && k.retraitAnticipe ? ' Ce coffre est bloqué jusqu’au ${jourLisible(k.dateCible!)} : un retrait avant cette date coûte des frais de déblocage anticipé.' : ''}'
              : k!.retraitAnticipe
                  ? 'Ce coffre est bloqué jusqu’au ${jourLisible(k.dateCible!)}. Un retrait avant cette date est versé sur votre épargne '
                      'après ${cond.delaiJours} jour${cond.delaiJours > 1 ? 's' : ''}${cond.fraisPct > 0 ? ', avec ${pourcentage(cond.fraisPct)} de frais' : ', sans frais'}.'
                  : 'L’argent revient sur votre épargne tout de suite, sans frais.',
        )),
      ],
    );
  }

  Widget _recapitulatif(String titre, CompteClient c, CoffreClient k) {
    final cond = c.conditionsCoffres ?? const ConditionsCoffres();
    final m = _valeur!;
    final anticipe = !_ajout && k.retraitAnticipe;
    final frais = anticipe ? cond.fraisAnticipe(m) : 0;
    final dispo = DateTime.now().add(Duration(days: cond.delaiJours));
    return AppScrollPage(
      title: titre,
      bottom: Column(mainAxisSize: MainAxisSize.min, children: [
        appErreur(_erreur),
        appButton(_occupe ? 'Envoi…' : (anticipe ? 'Demander le déblocage' : 'Confirmer'), onPressed: _occupe ? null : _confirmer),
        TextButton(onPressed: _occupe ? null : () => setState(() => _etape = _Etape.saisie), child: const Text('Modifier le montant')),
      ]),
      children: [
        Apparition(child: _EtapesCoffre(etape: 1, teinte: _ajout ? AppColors.green : AppColors.blue)),
        vGap(AppSpace.xl),
        Apparition(
          child: Column(children: [
            Text(_ajout ? 'Vers « ${k.nom} »' : 'Depuis « ${k.nom} »',
                textAlign: TextAlign.center, style: TextStyle(fontSize: 13, color: Theme.of(context).colorScheme.onSurfaceVariant)),
            vGap(AppSpace.xs),
            FittedBox(fit: BoxFit.scaleDown, child: Text(fcfa(m), style: AppTexte.montant(36))),
            vGap(AppSpace.l),
            _FluxCoffre(coffre: k, ajout: _ajout),
            vGap(AppSpace.l),
          ]),
        ),
        Apparition(
          rang: 1,
          child: CarteRecapitulatif(lignes: _ajout
              ? [
                  ligneRecap('Depuis', 'Votre épargne'),
                  ligneRecap('Vers', 'Coffre « ${k.nom} »'),
                  ligneRecap('Frais', 'Gratuit'),
                  ligneRecap('Mis de côté', fcfa(m), total: true),
                ]
              : [
                  ligneRecap('Retiré du coffre', fcfa(m)),
                  ligneRecap(anticipe ? 'Frais de déblocage anticipé' : 'Frais', frais == 0 ? 'Gratuit' : fcfa(frais)),
                  ligneRecap('Disponible', anticipe && cond.delaiJours > 0 ? 'le ${jourLisible(dispo)}' : 'Tout de suite'),
                  ligneRecap('Versé sur votre épargne', fcfa(m - frais), total: true),
                ]),
        ),
        if (anticipe) ...[
          vGap(AppSpace.l),
          Apparition(
            rang: 2,
            child: EncadreInfo(
              icone: AppIcones.horloge,
              texte: cond.delaiJours > 0
                  ? 'L’argent reste dans le coffre pendant ${cond.delaiJours} jour${cond.delaiJours > 1 ? 's' : ''}. '
                      'Jusque-là, vous pouvez annuler gratuitement depuis la page du coffre.'
                  : 'Le déblocage est immédiat.',
            ),
          ),
        ],
      ],
    );
  }

  Widget _termine(String titre) {
    final r = _resultat ?? const {};
    final enDelai = r['statut'] == 'EN_DELAI';
    final dispo = DateTime.tryParse(r['disponible_le'] as String? ?? '')?.toLocal();
    final net = (r['net'] as num?)?.toInt() ?? _valeur!;
    final (icone, titreResultat, texte) = _ajout
        ? (AppIcones.succesPlein, 'Argent mis de côté', '${fcfa(_valeur!)} sont dans votre coffre.')
        : enDelai
            ? (AppIcones.enAttente, 'Déblocage demandé',
                '${fcfa(net)} seront versés sur votre épargne le ${dispo == null ? '' : jourLisible(dispo)}. Vous pouvez annuler d’ici là.')
            : (AppIcones.succesPlein, 'Retrait effectué', '${fcfa(net)} sont revenus sur votre épargne.');
    final couleur = enDelai ? AppColors.blue : AppColors.green;
    return AppScrollPage(
      title: titre,
      bottom: appButton('Terminé', onPressed: () => Navigator.of(context).pop()),
      children: [
        _EtapesCoffre(etape: 2, termine: !enDelai, teinte: _ajout ? AppColors.green : AppColors.blue),
        vGap(AppSpace.xxl),
        Apparition(
          child: Column(children: [
            Container(
              width: 104,
              height: 104,
              decoration: BoxDecoration(color: couleur.withValues(alpha: .08), shape: BoxShape.circle),
              alignment: Alignment.center,
              child: Container(
                width: 76,
                height: 76,
                decoration: BoxDecoration(color: couleur.withValues(alpha: .16), shape: BoxShape.circle),
                child: Icon(icone, size: 40, color: couleur),
              ),
            ),
            vGap(AppSpace.l),
            Text(titreResultat,
                textAlign: TextAlign.center,
                style: TextStyle(fontSize: 21, fontWeight: FontWeight.w800, color: Theme.of(context).colorScheme.onSurface, letterSpacing: -.3)),
            vGap(AppSpace.s),
            Padding(
              padding: const EdgeInsets.symmetric(horizontal: AppSpace.l),
              child: Text(texte,
                  textAlign: TextAlign.center, style: TextStyle(fontSize: 14, color: Theme.of(context).colorScheme.onSurfaceVariant, height: 1.45)),
            ),
          ]),
        ),
      ],
    );
  }
}

/// D'où vient l'argent (épargne disponible ou coffre) : une carte NTÊMO Fin avec le montant.
class _CarteSource extends StatelessWidget {
  final List<Color> couleurs;
  final IconData icone;
  final String entete;
  final String libelle;
  final int montant;
  const _CarteSource({required this.couleurs, required this.icone, required this.entete, required this.libelle, required this.montant});

  @override
  Widget build(BuildContext context) => CarteNtemo(
    couleurs: couleurs,
    proportions: false,
    entete: EnteteCarte(icone: icone, texte: entete),
    child: Padding(
      padding: const EdgeInsets.only(top: AppSpace.l),
      child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
        Text(libelle, style: const TextStyle(color: blanc85, fontSize: 12.5)),
        FittedBox(
          fit: BoxFit.scaleDown,
          alignment: Alignment.centerLeft,
          child: MontantAnime(valeur: montant, style: AppTexte.montant(28, couleur: Colors.white)),
        ),
      ]),
    ),
  );
}

/// Les trois temps de l'opération : montant, vérification, terminé.
class _EtapesCoffre extends StatelessWidget {
  final int etape;
  final bool termine;
  final Color teinte;
  const _EtapesCoffre({required this.etape, required this.teinte, this.termine = false});

  @override
  Widget build(BuildContext context) {
    final palette = Theme.of(context).colorScheme;
    const libelles = ['Montant', 'Vérification', 'Terminé'];
    bool fait(int i) => i < etape || (i == etape && termine);
    return Semantics(
      label: 'Étape ${etape + 1} sur 3 : ${libelles[etape]}',
      excludeSemantics: true,
      child: Row(children: [
        for (var i = 0; i < 3; i++) ...[
          if (i > 0) const SizedBox(width: 6),
          Expanded(
            child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              AnimatedContainer(
                duration: Mouvement.moyen,
                height: 5,
                decoration: BoxDecoration(
                  color: fait(i) ? teinte : i == etape ? teinte.withValues(alpha: .55) : palette.surfaceContainerHigh,
                  borderRadius: BorderRadius.circular(3),
                ),
              ),
              const SizedBox(height: 6),
              Row(children: [
                if (fait(i)) ...[Icon(AppIcones.coche, size: 12, color: teinte), const SizedBox(width: 3)],
                Flexible(
                  child: Text(
                    libelles[i],
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                    style: TextStyle(
                      fontSize: 11.5,
                      fontWeight: i == etape ? FontWeight.w800 : FontWeight.w500,
                      color: i <= etape ? palette.onSurface : palette.onSurfaceVariant,
                    ),
                  ),
                ),
              ]),
            ]),
          ),
        ],
      ]),
    );
  }
}

/// Le trajet de l'argent : de l'épargne vers le coffre, ou l'inverse.
class _FluxCoffre extends StatelessWidget {
  final CoffreClient coffre;
  final bool ajout;
  const _FluxCoffre({required this.coffre, required this.ajout});

  @override
  Widget build(BuildContext context) {
    final palette = Theme.of(context).colorScheme;
    Widget noeud(Widget pastille, String titre, String role) => Expanded(
          child: Column(children: [
            Text(role, style: TextStyle(fontSize: 11, fontWeight: FontWeight.w700, letterSpacing: .5, color: palette.onSurfaceVariant)),
            vGap(AppSpace.s),
            pastille,
            vGap(AppSpace.s),
            Text(titre, textAlign: TextAlign.center, maxLines: 2, overflow: TextOverflow.ellipsis,
                style: TextStyle(fontSize: 13, fontWeight: FontWeight.w700, color: palette.onSurface)),
          ]),
        );
    final epargne = noeud(
      Container(
        width: 48,
        height: 48,
        decoration: const BoxDecoration(
          shape: BoxShape.circle,
          gradient: LinearGradient(begin: Alignment.topLeft, end: Alignment.bottomRight, colors: [Color(0xFF2E9A4A), Color(0xFF0B5A2B)]),
        ),
        child: const Icon(AppIcones.portefeuille, color: Colors.white, size: 22),
      ),
      'Mon épargne',
      ajout ? 'DEPUIS' : 'VERS',
    );
    final teinte = degradeCoffre(coffre.categorie);
    final leCoffre = noeud(
      Container(
        width: 48,
        height: 48,
        decoration: BoxDecoration(
          shape: BoxShape.circle,
          gradient: LinearGradient(begin: Alignment.topLeft, end: Alignment.bottomRight, colors: [teinte.last, teinte.first]),
        ),
        child: Icon(iconeCoffre(coffre.categorie), color: Colors.white, size: 22),
      ),
      'Coffre',
      ajout ? 'VERS' : 'DEPUIS',
    );
    return Semantics(
      label: ajout ? 'Depuis votre épargne vers le coffre ${coffre.nom}' : 'Depuis le coffre ${coffre.nom} vers votre épargne',
      excludeSemantics: true,
      child: Container(
        padding: const EdgeInsets.symmetric(horizontal: AppSpace.m, vertical: AppSpace.l),
        decoration: BoxDecoration(color: palette.surfaceContainerLow, borderRadius: BorderRadius.circular(20)),
        child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
          ajout ? epargne : leCoffre,
          Padding(
            padding: const EdgeInsets.only(top: 32),
            child: Container(
              width: 34,
              height: 34,
              decoration: BoxDecoration(color: palette.surface, shape: BoxShape.circle),
              child: Icon(AppIcones.continuer, size: 17, color: ajout ? AppColors.green : AppColors.blue),
            ),
          ),
          ajout ? leCoffre : epargne,
        ]),
      ),
    );
  }
}

/// Coffre proposé au choix : pastille, nom, progression, bouton radio.
class _ChoixCoffre extends StatelessWidget {
  final CoffreClient coffre;
  final bool choisi;
  final VoidCallback onTap;
  const _ChoixCoffre({required this.coffre, required this.choisi, required this.onTap});

  @override
  Widget build(BuildContext context) {
    final palette = Theme.of(context).colorScheme;
    final k = coffre;
    final p = k.progression;
    final teinte = couleurCoffre(k.categorie);
    final detail = k.bloque && !k.libre
        ? 'Bloqué jusqu’au ${jourLisible(k.dateCible!)}'
        : k.objectif != null
            ? '${fcfa(k.solde)} sur ${fcfa(k.objectif!)}${p != null ? ' · ${(p * 100).floor()} %' : ''}'
            : fcfa(k.solde);
    return Semantics(
      inMutuallyExclusiveGroup: true,
      checked: choisi,
      button: true,
      label: 'Coffre ${k.nom}, $detail',
      excludeSemantics: true,
      onTap: onTap,
      child: Pression(
        onTap: onTap,
        child: AnimatedContainer(
          duration: Mouvement.court,
          decoration: BoxDecoration(
            color: choisi ? teinte.withValues(alpha: .08) : palette.surfaceContainerLow,
            borderRadius: BorderRadius.circular(20),
            border: Border.all(color: choisi ? teinte : Colors.transparent, width: 2),
          ),
          child: Material(
            type: MaterialType.transparency,
            child: InkWell(
              borderRadius: BorderRadius.circular(20),
              onTap: onTap,
              child: Padding(
                padding: const EdgeInsets.all(14),
                child: Row(children: [
                  PastilleCoffre(categorie: k.categorie, taille: 44),
                  const SizedBox(width: AppSpace.m),
                  Expanded(
                    child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                      Row(children: [
                        Expanded(
                          child: Text(k.nom,
                              maxLines: 1,
                              overflow: TextOverflow.ellipsis,
                              style: TextStyle(fontSize: 15, fontWeight: FontWeight.w700, color: palette.onSurface)),
                        ),
                        if (k.bloque && !k.libre) Icon(AppIcones.cadenas, size: 14, color: palette.onSurfaceVariant),
                      ]),
                      vGap(2),
                      Text(detail, style: TextStyle(fontSize: 12, color: palette.onSurfaceVariant)),
                      if (p != null) ...[
                        vGap(AppSpace.s),
                        BarreObjectif(valeur: p, couleur: teinte, fond: palette.surfaceContainerHigh),
                      ],
                    ]),
                  ),
                  const SizedBox(width: AppSpace.m),
                  AnimatedContainer(
                    duration: Mouvement.court,
                    width: 24,
                    height: 24,
                    decoration: BoxDecoration(
                      shape: BoxShape.circle,
                      color: choisi ? teinte : Colors.transparent,
                      border: Border.all(color: choisi ? teinte : palette.outlineVariant, width: 2),
                    ),
                    alignment: Alignment.center,
                    child: AnimatedScale(
                      scale: choisi ? 1 : 0,
                      duration: Mouvement.court,
                      child: const Icon(AppIcones.coche, size: 14, color: Colors.white),
                    ),
                  ),
                ]),
              ),
            ),
          ),
        ),
      ),
    );
  }
}
