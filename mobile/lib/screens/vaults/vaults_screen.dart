import 'dart:math' as math;

import '../../core/preferences_app.dart';
import 'package:flutter/material.dart';

import '../../core/app_icones.dart';
import '../../core/app_theme.dart';
import '../../core/widgets/app_widgets.dart';
import '../../core/widgets/illustrations.dart';
import '../../core/widgets/argent_widgets.dart';
import '../../core/widgets/mouvement.dart';
import '../../core/widgets/module_accueil.dart';
import '../../models/argent.dart';
import '../../services/argent_client.dart';
import '../../services/regles.dart';
import '../identity/identity_screen.dart';
import 'coffre_carte.dart';
import 'coffre_screen.dart';
import 'montant_coffre_screen.dart';
import 'nouveau_coffre_screen.dart';
import 'rejoindre_coffre_screen.dart';

/// Coffres d'épargne par objectif [COF-01..04] : total épargné, un coffre par projet, création.
class VaultsScreen extends StatelessWidget {
  /// Onglet : retour à l'accueil (ouvert par-dessus un autre écran, le retour est automatique).
  final VoidCallback? retour;
  const VaultsScreen({super.key, this.retour});

  @override
  Widget build(BuildContext context) {
    final argent = ArgentPortee.of(context);
    final c = argent.compte;
    void ouvrir(Widget page) => Navigator.of(context).push(MaterialPageRoute(builder: (_) => page));
    final titre = context.tr('Mes coffres', 'My vaults');
    // Onglet ou écran ouvert depuis l'accueil : même en-tête, avec la flèche de retour.
    Widget page(List<Widget> enfants, {bool creer = false, String? sousTitre}) => PageOnglet(
          titre: titre,
          sousTitre: sousTitre,
          retour: retour,
          onRefresh: argent.rafraichir,
          actionIcone: creer ? AppIcones.ajouter : null,
          actionLibelle: 'Créer un coffre',
          onAction: creer ? () => ouvrir(const NouveauCoffreScreen()) : null,
          children: enfants,
        );

    if (c == null) {
      return page([
        Padding(
          padding: const EdgeInsets.only(top: 80),
          child: Center(child: argent.erreur == null ? const CircularProgressIndicator() : appErreur(argent.erreur)),
        ),
      ]);
    }
    if (!c.ouvert) {
      return page([
        ModuleCompteFerme(
          icone: AppIcones.coffre,
          description: context.tr('Vérifiez votre identité pour créer des coffres et épargner pour vos projets.', 'Verify your identity to create vaults and save toward your goals.'),
          ouvrirIdentite: () => ouvrir(const IdentityScreen()),
        ),
      ]);
    }

    final coffres = c.listeCoffres;
    final rejoints = c.coffresRejoints;
    final limite = c.conditionsCoffres?.limite;
    final bloques = coffres.where((k) => k.bloque && !k.libre).length;
    var rang = 0;
    Widget bloc(Widget enfant) => Apparition(rang: rang++, child: enfant);

    // Rejoindre le coffre partagé d'un proche avec son code [COF-05].
    Widget rejoindre() => LigneMenu(
          icone: AppIcones.communaute,
          titre: context.tr('Rejoindre un coffre partagé', 'Join a shared vault'),
          detail: context.tr('Avec le code reçu d’un proche', 'With a code from someone you know'),
          onTap: () => ouvrir(const RejoindreCoffreScreen()),
        );
    Widget partagesAvecMoi() => Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
          sectionTitle(context.tr('Partagés avec moi', 'Shared with me')),
          for (final k in rejoints) ...[
            _LigneRejoint(coffre: k, onTap: () => ouvrir(CoffreScreen(coffreId: k.id))),
            vGap(AppSpace.s),
          ],
        ]);

    // Aucun coffre : pas de « 0 FCFA », mais l'envie de commencer et un projet à choisir.
    if (coffres.isEmpty && rejoints.isEmpty) {
      return page(creer: false, [
        bloc(const Center(child: IllustrationAccueil(sujet: SujetIllustration.epargne))),
        bloc(Text(
          context.tr('Épargnez pour vos projets', 'Save for your goals'),
          style: AppTexte.titreEcran.copyWith(fontSize: 24, color: Theme.of(context).colorScheme.onSurface),
        )),
        vGap(AppSpace.s),
        bloc(Text(
          context.tr(
            'Un coffre met de côté l’argent d’un projet. Fixez un objectif, suivez votre progression, et bloquez-le si vous voulez ne pas y toucher.',
            'A vault sets money aside for a goal. Set a target, track your progress, and lock it if you don’t want to touch it.',
          ),
          style: TextStyle(fontSize: 14, height: 1.45, color: Theme.of(context).colorScheme.onSurfaceVariant),
        )),
        if (c.peutCreerCoffre) ...[
          bloc(sectionTitle(context.tr('Choisissez un projet', 'Pick a goal'))),
          bloc(_Suggestions(ouvrir: ouvrir)),
          vGap(AppSpace.xl),
          bloc(appButton(context.tr('Créer mon premier coffre', 'Create my first vault'), onPressed: () => ouvrir(const NouveauCoffreScreen()))),
        ] else ...[
          vGap(AppSpace.l),
          bloc(NoteInfo(icone: AppIcones.info, texte: 'Votre offre ne permet pas encore de créer un coffre.')),
        ],
        vGap(AppSpace.l),
        bloc(rejoindre()),
        if (argent.erreur != null) ...[vGap(AppSpace.s), appErreur(argent.erreur)],
      ]);
    }

    // Seulement des coffres partagés par des proches : les montrer, et proposer de créer le sien.
    if (coffres.isEmpty) {
      return page(creer: c.peutCreerCoffre, [
        if (c.peutCreerCoffre) bloc(CarteAjout(texte: context.tr('Créer mon premier coffre', 'Create my first vault'), onTap: () => ouvrir(const NouveauCoffreScreen()))),
        bloc(partagesAvecMoi()),
        vGap(AppSpace.s),
        bloc(rejoindre()),
        if (argent.erreur != null) ...[vGap(AppSpace.s), appErreur(argent.erreur)],
      ]);
    }

    final nb = '${coffres.length} coffre${coffres.length > 1 ? 's' : ''}';
    final objectifs = coffres.fold<int>(0, (t, k) => t + (k.objectif ?? 0));
    final dansObjectifs = coffres.where((k) => k.objectif != null).fold<int>(0, (t, k) => t + math.min(k.solde, k.objectif!));
    final echeances = coffres.map((k) => k.dateCible).whereType<DateTime>().toList()..sort();
    return page(
      creer: c.peutCreerCoffre,
      sousTitre: limite == null ? nb : '$nb sur $limite permis par votre offre',
      [
      // Les chiffres d'ensemble seulement à partir de deux coffres : avec un seul, ils répéteraient la carte.
      if (coffres.length > 1) ...[
        bloc(Row(children: [
          Expanded(child: _Chiffre(libelle: context.tr('Épargné', 'Saved'), valeur: fcfa(c.coffres), icone: AppIcones.coffre)),
          const SizedBox(width: AppSpace.s),
          Expanded(
            child: _Chiffre(
              libelle: context.tr('Objectifs', 'Goals'),
              valeur: objectifs == 0 ? '—' : '${(dansObjectifs * 100 / objectifs).floor()} %',
              icone: AppIcones.conseil,
            ),
          ),
          const SizedBox(width: AppSpace.s),
          Expanded(
            child: _Chiffre(
              libelle: context.tr('Prochaine échéance', 'Next deadline'),
              valeur: echeances.isEmpty ? '—' : jourLisible(echeances.first),
              icone: AppIcones.calendrier,
            ),
          ),
        ])),
        vGap(AppSpace.l),
      ],
      bloc(_Carrousel(coffres: coffres, ouvrir: ouvrir)),
      vGap(AppSpace.l),
      if (c.peutCreerCoffre)
        bloc(CarteAjout(texte: context.tr('Nouveau coffre', "New vault"), onTap: () => ouvrir(const NouveauCoffreScreen())))
      else
        bloc(NoteInfo(icone: AppIcones.info, texte: 'Votre offre permet $limite coffres à la fois. Clôturez un coffre vide pour en créer un autre.')),
      if (rejoints.isNotEmpty) bloc(partagesAvecMoi()) else vGap(AppSpace.l),
      bloc(rejoindre()),
      if (bloques > 0) ...[
        vGap(AppSpace.l),
        bloc(NoteInfo(
          icone: AppIcones.cadenas,
          texte: context.tr('Un coffre bloqué peut être débloqué avant son échéance : après un délai, et avec les frais de votre établissement.', "You can unlock a vault early after a waiting period and subject to your institution’s fees."),
        )),
      ],
      if (argent.erreur != null) ...[vGap(AppSpace.s), appErreur(argent.erreur)],
    ]);
  }
}

/// Projets proposés pour un premier coffre : un geste, et le formulaire est déjà rempli.
class _Suggestions extends StatelessWidget {
  final void Function(Widget) ouvrir;
  const _Suggestions({required this.ouvrir});

  @override
  Widget build(BuildContext context) => Wrap(
    spacing: AppSpace.s,
    runSpacing: AppSpace.s,
    children: [
      for (final cat in ['MAISON', 'ETUDES', 'VOYAGE', 'URGENCE', 'COMMERCE', 'FETE', 'VEHICULE'])
        Pression(
          onTap: () => ouvrir(NouveauCoffreScreen(categorie: cat)),
          child: Material(
            color: Theme.of(context).colorScheme.surfaceContainerLow,
            borderRadius: BorderRadius.circular(24),
            child: InkWell(
              borderRadius: BorderRadius.circular(24),
              onTap: () => ouvrir(NouveauCoffreScreen(categorie: cat)),
              child: Padding(
                padding: const EdgeInsets.fromLTRB(6, 6, 14, 6),
                child: Row(mainAxisSize: MainAxisSize.min, children: [
                  Container(
                    width: 30,
                    height: 30,
                    decoration: BoxDecoration(shape: BoxShape.circle, gradient: LinearGradient(colors: degradeCoffre(cat).reversed.toList())),
                    child: Icon(iconeCoffre(cat), size: 16, color: Colors.white),
                  ),
                  const SizedBox(width: 8),
                  Flexible(child: Text(categoriesCoffre[cat]!, maxLines: 1, overflow: TextOverflow.ellipsis, style: TextStyle(fontSize: 13.5, fontWeight: FontWeight.w600, color: Theme.of(context).colorScheme.onSurface))),
                ]),
              ),
            ),
          ),
        ),
    ],
  );
}

/// Les coffres en cartes qui défilent (comme un portefeuille), et sous la carte choisie :
/// où en est le projet, et les gestes (ajouter, retirer, détails).
class _Carrousel extends StatefulWidget {
  final List<CoffreClient> coffres;
  final void Function(Widget) ouvrir;
  const _Carrousel({required this.coffres, required this.ouvrir});

  @override
  State<_Carrousel> createState() => _CarrouselState();
}

class _CarrouselState extends State<_Carrousel> {
  late final PageController _pages = PageController(viewportFraction: widget.coffres.length > 1 ? .88 : 1);
  int _choisi = 0;

  @override
  void dispose() {
    _pages.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final coffres = widget.coffres;
    final choisi = coffres[_choisi.clamp(0, coffres.length - 1)];
    final echelle = MediaQuery.textScalerOf(context).scale(1);
    return LayoutBuilder(builder: (context, c) {
      final largeurCarte = c.maxWidth * (coffres.length > 1 ? .88 : 1) - (coffres.length > 1 ? 12 : 0);
      // Hauteur d'une carte bancaire (au moins celle de son contenu), agrandie avec la taille du texte ;
      // en plus, la marge sous la carte et la place de son ombre.
      final hauteur = math.max((largeurCarte / 1.586).clamp(0.0, 230.0), 200.0) * math.max(1.0, echelle) + AppSpace.l + 12;
      return Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
        SizedBox(
          height: hauteur,
          child: PageView.builder(
            controller: _pages,
            padEnds: false,
            clipBehavior: Clip.none,
            itemCount: coffres.length,
            onPageChanged: (i) => setState(() => _choisi = i),
            itemBuilder: (_, i) => Padding(
              padding: EdgeInsets.only(right: coffres.length > 1 ? 12 : 0),
              child: Align(
                alignment: Alignment.topCenter,
                child: AnimatedScale(
                  scale: i == _choisi || Mouvement.reduit(context) ? 1 : .94,
                  duration: Mouvement.moyen,
                  curve: Mouvement.pose,
                  // Jamais de débordement : la carte rétrécit un peu plutôt que d'être coupée.
                  child: FittedBox(
                    fit: BoxFit.scaleDown,
                    alignment: Alignment.topCenter,
                    child: SizedBox(
                      width: largeurCarte,
                      child: CoffreCarte(coffre: coffres[i], onTap: () => widget.ouvrir(CoffreScreen(coffreId: coffres[i].id))),
                    ),
                  ),
                ),
              ),
            ),
          ),
        ),
        if (coffres.length > 1)
          ExcludeSemantics(
            child: Row(mainAxisAlignment: MainAxisAlignment.center, children: [
              for (var i = 0; i < coffres.length; i++)
                AnimatedContainer(
                  duration: Mouvement.court,
                  margin: const EdgeInsets.symmetric(horizontal: 3),
                  width: i == _choisi ? 20 : 7,
                  height: 7,
                  decoration: BoxDecoration(
                    color: i == _choisi ? Theme.of(context).colorScheme.primary : Theme.of(context).colorScheme.outlineVariant,
                    borderRadius: BorderRadius.circular(4),
                  ),
                ),
            ]),
          ),
        vGap(AppSpace.l),
        AnimatedSwitcher(
          duration: Mouvement.moyen,
          child: _Projet(key: ValueKey(choisi.id), coffre: choisi, ouvrir: widget.ouvrir),
        ),
      ]);
    });
  }
}

/// Où en est le coffre choisi, en une phrase, et ses trois gestes.
class _Projet extends StatelessWidget {
  final CoffreClient coffre;
  final void Function(Widget) ouvrir;
  const _Projet({super.key, required this.coffre, required this.ouvrir});

  @override
  Widget build(BuildContext context) {
    final k = coffre;
    final palette = Theme.of(context).colorScheme;
    final conseil = k.objectif == null || k.dateCible == null || k.demande != null || k.objectifAtteint
        ? null
        : epargneMensuelleConseillee(k.objectif! - k.solde, k.dateCible!, DateTime.now());
    final (titre, phrase) = k.demande != null
        ? ('Déblocage en cours', 'L’argent arrive sur votre épargne le ${jourLisible(k.demande!.disponibleLe)}.')
        : k.solde == 0
            ? ('Coffre vide', 'Mettez-y une première somme pour lancer votre projet.')
            : k.objectifAtteint
                ? ('Objectif atteint, bravo !', 'Continuez d’épargner, ou retirez votre argent quand vous voulez.')
                : conseil != null
                    ? ('Sur la bonne voie', 'Mettez de côté environ ${fcfa(conseil)} par mois pour atteindre votre objectif à temps.')
                    : k.objectif != null
                        ? ('Encore ${fcfa(k.objectif! - k.solde)}', 'pour atteindre votre objectif.')
                        : ('Épargne libre', 'Ajoutez de l’argent quand vous voulez : chaque somme vous rapproche de votre projet.');
    final retirer = k.solde > 0 && k.demande == null;
    final couleur = k.objectifAtteint ? vertReussite : couleurCoffre(k.categorie);
    return appCard(Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
      Row(children: [
        _Anneau(valeur: k.progression, couleur: couleur, icone: iconeCoffre(k.categorie)),
        const SizedBox(width: 14),
        Expanded(
          child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
            Text(titre, style: TextStyle(fontSize: 15.5, fontWeight: FontWeight.w800, color: palette.onSurface)),
            vGap(2),
            Text(phrase, style: TextStyle(fontSize: 13, height: 1.4, color: palette.onSurfaceVariant)),
          ]),
        ),
      ]),
      vGap(AppSpace.l),
      // Les trois repères du projet, côte à côte.
      Container(
        padding: const EdgeInsets.symmetric(vertical: 12, horizontal: 6),
        decoration: BoxDecoration(color: palette.surface, borderRadius: BorderRadius.circular(16)),
        child: IntrinsicHeight(
          child: Row(children: [
            Expanded(child: _Repere(libelle: 'Objectif', valeur: k.objectif == null ? 'Aucun' : fcfa(k.objectif!))),
            VerticalDivider(width: 1, color: palette.outlineVariant),
            Expanded(
              child: _Repere(
                libelle: 'Reste',
                valeur: k.objectif == null ? '—' : k.objectifAtteint ? '0' : fcfa(k.objectif! - k.solde),
              ),
            ),
            VerticalDivider(width: 1, color: palette.outlineVariant),
            Expanded(child: _Repere(libelle: k.bloque && !k.libre ? 'Bloqué jusqu’au' : 'Échéance', valeur: k.dateCible == null ? 'Libre' : jourLisible(k.dateCible!))),
          ]),
        ),
      ),
      vGap(AppSpace.l),
      Row(children: [
        Expanded(
          child: _Geste(
            icone: AppIcones.ajouter,
            libelle: context.tr('Ajouter', 'Add'),
            principal: true,
            onTap: () => ouvrir(MontantCoffreScreen(coffreId: k.id, ajout: true)),
          ),
        ),
        const SizedBox(width: AppSpace.s),
        Expanded(
          child: _Geste(
            icone: AppIcones.depot,
            libelle: context.tr('Retirer', 'Withdraw'),
            onTap: retirer ? () => ouvrir(MontantCoffreScreen(coffreId: k.id, ajout: false)) : null,
          ),
        ),
        const SizedBox(width: AppSpace.s),
        Expanded(
          child: _Geste(
            icone: AppIcones.info,
            libelle: context.tr('Détails', 'Details'),
            onTap: () => ouvrir(CoffreScreen(coffreId: k.id)),
          ),
        ),
      ]),
    ]));
  }
}

/// Anneau de progression vers l'objectif, qui se remplit ; sans objectif, l'icône du projet.
class _Anneau extends StatelessWidget {
  final double? valeur;
  final Color couleur;
  final IconData icone;
  const _Anneau({required this.valeur, required this.couleur, required this.icone});

  @override
  Widget build(BuildContext context) {
    final palette = Theme.of(context).colorScheme;
    return ExcludeSemantics(
      child: SizedBox.square(
        dimension: 60,
        child: TweenAnimationBuilder<double>(
          tween: Tween(begin: 0, end: valeur ?? 0),
          duration: Mouvement.reduit(context) ? Duration.zero : Mouvement.long,
          curve: Mouvement.pose,
          builder: (_, v, _) => Stack(alignment: Alignment.center, children: [
            Positioned.fill(
              child: CircularProgressIndicator(
                value: valeur == null ? 0 : v,
                strokeWidth: 6,
                strokeCap: StrokeCap.round,
                color: couleur,
                backgroundColor: palette.surface,
              ),
            ),
            valeur == null
                ? Icon(icone, color: couleur, size: 24)
                : Text('${(v * 100).floor()} %', style: TextStyle(fontSize: 13, fontWeight: FontWeight.w800, color: palette.onSurface)),
          ]),
        ),
      ),
    );
  }
}

/// Un repère du projet : libellé en petit, valeur en gras.
class _Repere extends StatelessWidget {
  final String libelle;
  final String valeur;
  const _Repere({required this.libelle, required this.valeur});

  @override
  Widget build(BuildContext context) {
    final palette = Theme.of(context).colorScheme;
    return Column(mainAxisAlignment: MainAxisAlignment.center, children: [
      Text(libelle, textAlign: TextAlign.center, style: TextStyle(fontSize: 11, color: palette.onSurfaceVariant)),
      vGap(3),
      FittedBox(
        fit: BoxFit.scaleDown,
        child: Text(valeur, style: AppTexte.montant(13.5, couleur: palette.onSurface)),
      ),
    ]);
  }
}

/// Chiffre d'ensemble des coffres, dans une petite carte claire.
class _Chiffre extends StatelessWidget {
  final String libelle;
  final String valeur;
  final IconData icone;
  const _Chiffre({required this.libelle, required this.valeur, required this.icone});

  @override
  Widget build(BuildContext context) {
    final palette = Theme.of(context).colorScheme;
    return Container(
      padding: const EdgeInsets.fromLTRB(12, 12, 10, 12),
      decoration: BoxDecoration(color: palette.surfaceContainerLow, borderRadius: BorderRadius.circular(18)),
      child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
        Icon(icone, size: 18, color: palette.primary),
        vGap(8),
        FittedBox(
          fit: BoxFit.scaleDown,
          alignment: Alignment.centerLeft,
          child: Text(valeur, style: AppTexte.montant(15, couleur: palette.onSurface)),
        ),
        vGap(2),
        Text(libelle, maxLines: 1, overflow: TextOverflow.ellipsis, style: TextStyle(fontSize: 11, color: palette.onSurfaceVariant)),
      ]),
    );
  }
}

/// Geste rond avec son libellé dessous.
class _Geste extends StatelessWidget {
  final IconData icone;
  final String libelle;
  final VoidCallback? onTap;
  final bool principal;
  const _Geste({required this.icone, required this.libelle, required this.onTap, this.principal = false});

  @override
  Widget build(BuildContext context) {
    final palette = Theme.of(context).colorScheme;
    final actif = onTap != null;
    return Semantics(
      button: true,
      enabled: actif,
      label: libelle,
      excludeSemantics: true,
      onTap: onTap,
      child: Pression(
        onTap: onTap,
        child: GestureDetector(
          behavior: HitTestBehavior.opaque,
          onTap: onTap,
          child: Opacity(
            opacity: actif ? 1 : .45,
            child: Column(children: [
              Container(
                width: 48,
                height: 48,
                decoration: BoxDecoration(
                  shape: BoxShape.circle,
                  gradient: principal ? const LinearGradient(colors: [Color(0xFF4F86F7), AppColors.blue]) : null,
                  color: principal ? null : palette.surface,
                ),
                child: Icon(icone, size: 22, color: principal ? Colors.white : palette.primary),
              ),
              vGap(6),
              Text(libelle, style: TextStyle(fontSize: 12.5, fontWeight: FontWeight.w600, color: palette.onSurface)),
            ]),
          ),
        ),
      ),
    );
  }
}

/// Coffre partagé d'un proche, en une ligne : nom, à qui il est, ce que j'ai versé, montant total.
class _LigneRejoint extends StatelessWidget {
  final CoffreClient coffre;
  final VoidCallback onTap;
  const _LigneRejoint({required this.coffre, required this.onTap});

  @override
  Widget build(BuildContext context) {
    final k = coffre;
    final palette = Theme.of(context).colorScheme;
    return Semantics(
      button: true,
      label: '${annonceCoffre(k)}, vous avez versé ${fcfa(k.moiVerse)}',
      excludeSemantics: true,
      onTap: onTap,
      child: Material(
        color: palette.surfaceContainerLow,
        borderRadius: BorderRadius.circular(20),
        clipBehavior: Clip.antiAlias,
        child: InkWell(
          onTap: onTap,
          child: Padding(
            padding: const EdgeInsets.all(AppSpace.m),
            child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
              Row(children: [
                PastilleCoffre(categorie: k.categorie, taille: 42),
                const SizedBox(width: AppSpace.m),
                Expanded(
                  child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                    Text(k.nom, maxLines: 1, overflow: TextOverflow.ellipsis, style: TextStyle(fontSize: 14.5, fontWeight: FontWeight.w800, color: palette.onSurface)),
                    Text('Coffre ${deNom(k.proprietaire ?? 'un proche')}', maxLines: 1, overflow: TextOverflow.ellipsis, style: TextStyle(fontSize: 12, color: palette.onSurfaceVariant)),
                  ]),
                ),
                const SizedBox(width: AppSpace.s),
                Text(fcfa(k.solde), style: AppTexte.montant(14, couleur: palette.onSurface)),
              ]),
              if (k.progression != null) ...[
                vGap(AppSpace.s),
                BarreObjectif(valeur: k.progression!, couleur: couleurCoffre(k.categorie), fond: palette.surfaceContainerHighest),
              ],
              vGap(6),
              Text(
                k.moiVerse == 0 ? 'Vous n’y avez encore rien versé.' : 'Vous avez versé ${fcfa(k.moiVerse)}.',
                style: TextStyle(fontSize: 12, color: palette.onSurfaceVariant),
              ),
            ]),
          ),
        ),
      ),
    );
  }
}
