import '../../core/preferences_app.dart';
import 'package:flutter/material.dart';

import '../../core/app_theme.dart';
import '../../core/widgets/app_widgets.dart';
import '../../core/widgets/carte_ntemo.dart';
import '../../core/widgets/illustrations.dart';
import '../../core/widgets/argent_widgets.dart';
import '../../core/widgets/mouvement.dart';
import '../../core/widgets/module_accueil.dart';
import '../../models/tontine.dart';
import '../../services/argent_client.dart';
import '../../services/regles.dart';
import '../../services/tontines_suivi.dart';
import '../identity/identity_screen.dart';
import 'invitation_tontine_screen.dart';
import 'nouvelle_tontine_screen.dart';
import 'rejoindre_tontine_screen.dart';
import 'tontine_detail_screen.dart';
import '../../core/app_icones.dart';

/// Tontines du client [TON-01..09] : celles dont il est membre ou qu'il a demandé à rejoindre,
/// création (selon son offre) et adhésion par code d'invitation.
class TontineScreen extends StatefulWidget {
  /// Onglet : retour à l'accueil.
  final VoidCallback? retour;
  const TontineScreen({super.key, this.retour});
  @override
  State<TontineScreen> createState() => _TontineScreenState();
}

class _TontineScreenState extends State<TontineScreen> {
  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    // Première visite de l'onglet : charger si la session ne l'a pas déjà fait.
    final suivi = TontinesPortee.of(context);
    final ouvert = ArgentPortee.of(context).compte?.ouvert == true;
    if (ouvert && suivi.donnees == null && !suivi.chargement && suivi.erreur == null) {
      WidgetsBinding.instance.addPostFrameCallback((_) => suivi.rafraichir());
    }
  }

  @override
  Widget build(BuildContext context) {
    final suivi = TontinesPortee.of(context);
    final compte = ArgentPortee.of(context).compte;
    final d = suivi.donnees;
    void ouvrir(Widget page) => Navigator.of(context).push(MaterialPageRoute(builder: (_) => page));

    if (compte != null && !compte.ouvert) {
      return PageOnglet(titre: context.tr('Mes tontines', "My tontines"), retour: widget.retour, children: [
        ModuleCompteFerme(
          icone: AppIcones.tontine,
          description: context.tr('Vérifiez votre identité pour rejoindre un groupe, créer une tontine et suivre vos cotisations.', 'Verify your identity to join a group, start a tontine and track your contributions.'),
          ouvrirIdentite: () => ouvrir(const IdentityScreen()),
        ),
      ]);
    }
    if (d == null) {
      return PageOnglet(titre: context.tr('Mes tontines', "My tontines"), retour: widget.retour, children: [
        Padding(
          padding: const EdgeInsets.only(top: 80),
          child: Center(
            child: suivi.erreur == null
                ? const CircularProgressIndicator()
                : Column(mainAxisSize: MainAxisSize.min, children: [
                    appErreur(suivi.erreur),
                    TextButton(onPressed: suivi.rafraichir, child: Text(context.tr('Réessayer', "Try again"))),
                  ]),
          ),
        ),
      ]);
    }

    final prochaine = d.prochaineCotisation;
    final enCours = d.tontines.where((t) => t.enCours).length;
    var rang = 0;
    Widget bloc(Widget enfant) => Apparition(rang: rang++, child: enfant);
    final nb = '${d.tontines.length} groupe${d.tontines.length > 1 ? 's' : ''}';
    final noteOffre = d.peutCreer
        ? null
        : NoteInfo(
            icone: AppIcones.info,
            texte: d.creerMax == 0
                ? 'Votre offre ne permet pas encore de créer une tontine : vous pouvez rejoindre celle d’un proche avec son code.'
                : 'Votre offre permet ${d.creerMax} tontine${(d.creerMax ?? 0) > 1 ? 's' : ''} créée${(d.creerMax ?? 0) > 1 ? 's' : ''} à la fois.',
          );

    // Ni groupe ni invitation : l'envie de commencer plutôt qu'une liste vide.
    if (d.tontines.isEmpty && d.invitations.isEmpty) {
      return PageOnglet(
        retour: widget.retour,
        titre: context.tr('Mes tontines', "My tontines"),
        onRefresh: suivi.rafraichir,
        children: [
          bloc(const Center(child: IllustrationAccueil(sujet: SujetIllustration.groupes))),
          bloc(Text(
            context.tr('Aucune tontine pour l’instant', "No tontines yet"),
            style: TextStyle(fontSize: 12.5, fontWeight: FontWeight.w700, letterSpacing: .3, color: Theme.of(context).colorScheme.primary),
          )),
          vGap(AppSpace.xs),
          bloc(Text(
            context.tr('Cotisez ensemble, entre proches', 'Save together with people you trust'),
            style: AppTexte.titreEcran.copyWith(fontSize: 24, color: Theme.of(context).colorScheme.onSurface),
          )),
          vGap(AppSpace.s),
          bloc(Text(
            context.tr(
              'Une tontine, c’est un groupe de proches qui cotisent ensemble : à chaque tour, l’un d’eux reçoit la cagnotte.',
              'A tontine is a group of people who pay in together: each round, one of them receives the pot.',
            ),
            style: TextStyle(fontSize: 14, height: 1.45, color: Theme.of(context).colorScheme.onSurfaceVariant),
          )),
          bloc(sectionTitle(context.tr('Comment ça marche', 'How it works'))),
          bloc(EtapesAccueil(couleur: AppColors.blue, etapes: [
            (icone: AppIcones.communaute, texte: context.tr('Le groupe fixe la cotisation, le rythme et l’ordre des tours.', 'The group sets the amount, the schedule and the order of rounds.')),
            (icone: AppIcones.calendrierOk, texte: context.tr('Chacun cotise à chaque tour depuis son épargne, avec son code PIN.', 'Everyone pays in each round from their savings, with their PIN.')),
            (icone: AppIcones.cadeau, texte: context.tr('À son tour, chaque membre reçoit la cagnotte sur son compte.', 'On their turn, each member receives the pot in their account.')),
          ])),
          vGap(AppSpace.xl),
          if (d.peutCreer) ...[
            bloc(appButton(context.tr('Créer une tontine', "Create a tontine"), onPressed: () => ouvrir(const NouvelleTontineScreen()))),
            vGap(AppSpace.m),
          ],
          bloc(appButtonContour(context.tr('Rejoindre avec un code', 'Join with a code'), icone: AppIcones.cle, onPressed: () => ouvrir(const RejoindreTontineScreen()))),
          if (noteOffre != null) ...[vGap(AppSpace.l), bloc(noteOffre)],
          if (suivi.erreur != null) ...[vGap(AppSpace.s), appErreur(suivi.erreur)],
        ],
      );
    }

    return PageOnglet(
      retour: widget.retour,
      titre: context.tr('Mes tontines', "My tontines"),
      sousTitre: d.tontines.isEmpty ? null : enCours == 0 ? nb : '$nb · $enCours en cours',
      onRefresh: suivi.rafraichir,
      actionIcone: d.peutCreer ? AppIcones.ajouter : null,
      actionLibelle: 'Nouvelle tontine',
      onAction: d.peutCreer ? () => ouvrir(const NouvelleTontineScreen()) : null,
      children: [
        // La carte NTÊMO Fin seulement quand il y a de l'argent à verser : sinon le sous-titre suffit.
        if (prochaine != null) ...[
          bloc(_Resume(prochaine: prochaine, onTap: () => ouvrir(TontineDetailScreen(tontineId: prochaine.tontine.id)))),
          vGap(AppSpace.s),
        ],
        if (d.invitations.isNotEmpty) ...[
          bloc(sectionTitle('Invitations (${d.invitations.length})')),
          for (final i in d.invitations) bloc(CarteInvitation(invitation: i, onTap: () => ouvrir(InvitationTontineScreen(invitation: i)))),
        ],
        if (d.tontines.isNotEmpty) ...[
          bloc(sectionTitle(context.tr('Mes groupes', 'My groups'))),
          for (final t in d.tontines) bloc(_CarteTontine(tontine: t, onTap: () => ouvrir(TontineDetailScreen(tontineId: t.id)))),
        ],
        vGap(AppSpace.s),
        bloc(IntrinsicHeight(child: Row(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
          Expanded(child: CarteAction(icone: AppIcones.cle, libelle: context.tr('Rejoindre avec un code', 'Join with a code'), onTap: () => ouvrir(const RejoindreTontineScreen()))),
          if (d.peutCreer) ...[
            const SizedBox(width: AppSpace.m),
            Expanded(child: CarteAction(icone: AppIcones.ajouter, libelle: context.tr('Créer une tontine', "Create a tontine"), principal: true, onTap: () => ouvrir(const NouvelleTontineScreen()))),
          ],
        ]))),
        if (noteOffre != null) ...[vGap(AppSpace.l), bloc(noteOffre)],
        if (suivi.erreur != null) ...[vGap(AppSpace.s), appErreur(suivi.erreur)],
      ],
    );
  }
}

/// En-tête de la liste : la cotisation la plus urgente, en carte NTÊMO Fin (rouge si en retard).
class _Resume extends StatelessWidget {
  final ({Tontine tontine, CotisationDue cotisation}) prochaine;
  final VoidCallback onTap;
  const _Resume({required this.prochaine, required this.onTap});

  @override
  Widget build(BuildContext context) {
    final p = prochaine;
    final retard = p.cotisation.statut == 'EN_RETARD';
    return Semantics(
      button: true,
      onTap: onTap,
      child: Pression(
        onTap: onTap,
        child: GestureDetector(
          behavior: HitTestBehavior.opaque,
          onTap: onTap,
          child: CarteNtemo(
            couleurs: retard ? CarteNtemo.rouge : CarteNtemo.bleu,
            entete: const EnteteCarte(icone: AppIcones.calendrierOk, texte: 'Prochaine cotisation'),
            action: retard
                ? Container(
                    padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 4),
                    decoration: BoxDecoration(color: Colors.white, borderRadius: BorderRadius.circular(20)),
                    child: const Text('En retard', style: TextStyle(color: AppColors.rouge, fontSize: 11, fontWeight: FontWeight.w800)),
                  )
                : null,
            child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              FittedBox(
                fit: BoxFit.scaleDown,
                alignment: Alignment.centerLeft,
                child: Text(fcfa(p.tontine.cotisation), style: AppTexte.montant(32, couleur: Colors.white)),
              ),
              Text(
                '${p.tontine.nom} · tour ${p.cotisation.tour} · ${retard ? 'depuis le' : 'le'} ${jourLisible(retard ? p.cotisation.limite : p.cotisation.jour)}',
                style: const TextStyle(color: Colors.white, fontSize: 13, fontWeight: FontWeight.w600),
              ),
            ]),
          ),
        ),
      ),
    );
  }
}

class _CarteTontine extends StatelessWidget {
  final Tontine tontine;
  final VoidCallback onTap;
  const _CarteTontine({required this.tontine, required this.onTap});

  @override
  Widget build(BuildContext context) {
    final t = tontine;
    final c = t.moi?.prochaineCotisation;
    final retard = c?.statut == 'EN_RETARD' && t.enCours;
    final (etiquette, couleur) = t.demandeEnAttente
        ? ('Demande envoyée', AppColors.blue)
        : switch (t.statut) {
            'EN_COURS' => ('Tour ${t.tourCourant ?? '—'} sur ${t.nbMembres}', AppColors.green),
            'RECRUTEMENT' => ('${t.membres.length} membre${t.membres.length > 1 ? 's' : ''} sur ${t.nbMembres}', AppColors.blue),
            _ => (statutsTontine[t.statut] ?? t.statut, Theme.of(context).colorScheme.onSurfaceVariant),
          };
    final detail = c != null && t.enCours
        ? (retard ? 'Cotisation du tour ${c.tour} en retard' : 'Prochaine cotisation : ${jourLisible(c.jour)}')
        : t.moi?.garantieAVerser != null && t.moi!.garantieAVerser > 0 && t.enRecrutement
            ? 'Garantie à verser : ${fcfa(t.moi!.garantieAVerser)}'
            : '${fcfa(t.cotisation)} · ${frequencesTontine[t.frequence]?.toLowerCase() ?? ''}';
    // Avancement : tours passés pendant le cycle, places prises pendant la préparation.
    final double? avancement = t.enCours && t.tourCourant != null
        ? ((t.tourCourant! - 1) / t.nbMembres).clamp(0.0, 1.0)
        : t.enRecrutement && !t.demandeEnAttente
            ? (t.membres.length / t.nbMembres).clamp(0.0, 1.0)
            : null;
    final teinte = t.enCours ? AppColors.green : t.enRecrutement ? AppColors.blue : Theme.of(context).colorScheme.onSurfaceVariant;
    return Padding(
      padding: const EdgeInsets.only(bottom: AppSpace.m),
      child: CarteTouchable(
        annonce: '${t.nom}. $etiquette. $detail.',
        onTap: onTap,
        child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
          Row(children: [
            TuileIcone(icone: AppIcones.tontine, couleur: teinte),
            const SizedBox(width: AppSpace.m),
            Expanded(
              child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                Text(t.nom, maxLines: 1, overflow: TextOverflow.ellipsis, style: TextStyle(fontWeight: FontWeight.w700, color: Theme.of(context).colorScheme.onSurface, fontSize: 15)),
                vGap(3),
                Text(detail,
                    style: TextStyle(fontSize: 12, color: retard ? Theme.of(context).colorScheme.error : Theme.of(context).colorScheme.onSurfaceVariant, fontWeight: retard ? FontWeight.w700 : FontWeight.w400)),
              ]),
            ),
            const SizedBox(width: AppSpace.s),
            Flexible(child: appPill(etiquette, color: couleur)),
          ]),
          vGap(AppSpace.l),
          _Membres(tontine: t),
          vGap(AppSpace.l),
          Row(crossAxisAlignment: CrossAxisAlignment.end, children: [
            Expanded(
              child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                Text('Cagnotte par tour', style: TextStyle(fontSize: 11, color: Theme.of(context).colorScheme.onSurfaceVariant)),
                vGap(2),
                Text(fcfa(t.cagnotte), style: AppTexte.montant(17)),
              ]),
            ),
            // Pendant le cycle, la ligne du haut donne la prochaine cotisation : on rappelle ici le rythme.
            if (t.enCours)
              Flexible(
                child: Text('${fcfa(t.cotisation)} · ${frequencesTontine[t.frequence]?.toLowerCase() ?? ''}',
                  textAlign: TextAlign.right,
                  style: TextStyle(fontSize: 12, color: Theme.of(context).colorScheme.onSurfaceVariant, fontWeight: FontWeight.w600)),
              ),
          ]),
          if (avancement != null) ...[vGap(AppSpace.m), BarreProgression(valeur: avancement, couleur: couleur, hauteur: 6)],
        ]),
      ),
    );
  }
}

/// Les visages du groupe (initiales), le bénéficiaire du tour cerclé d'or, et à qui revient la cagnotte.
class _Membres extends StatelessWidget {
  final Tontine tontine;
  const _Membres({required this.tontine});

  static const _teintes = [Color(0xFF2F66D6), Color(0xFF1E8E5A), Color(0xFFE0782B), Color(0xFF6A3FD0), Color(0xFFAD1457)];

  static String _initiales(String nom) {
    final mots = nom.trim().split(RegExp(r'\s+')).where((m) => m.isNotEmpty).toList();
    if (mots.isEmpty) return '?';
    return (mots.first[0] + (mots.length > 1 ? mots.last[0] : '')).toUpperCase();
  }

  @override
  Widget build(BuildContext context) {
    final t = tontine;
    final palette = Theme.of(context).colorScheme;
    final membres = t.membres.where((m) => !m.exclu).toList()..sort((a, b) => a.rang.compareTo(b.rang));
    final tour = t.enCours && t.tourCourant != null ? t.tours.where((x) => x.numero == t.tourCourant).firstOrNull : null;
    final visibles = membres.take(5).toList();
    final reste = membres.length - visibles.length;
    final libre = t.enRecrutement ? t.nbMembres - membres.length : 0;
    final texte = tour != null
        ? (tour.estMoi ? 'C’est votre tour : vous recevez la cagnotte' : 'Au tour de ${tour.beneficiaire.split(' ').first}')
        : t.moi?.monTour != null && t.enCours
            ? 'Votre tour : le ${jourLisible(t.moi!.monTour!.date)}'
            : t.enRecrutement
                ? (libre > 0 ? '$libre place${libre > 1 ? 's' : ''} encore libre${libre > 1 ? 's' : ''}' : 'Le groupe est complet')
                : '${membres.length} membre${membres.length > 1 ? 's' : ''}';
    const d = 32.0;
    const pas = 25.0;
    final nbPastilles = visibles.length + (reste > 0 ? 1 : 0);
    return ExcludeSemantics(
      child: Row(children: [
        SizedBox(
          width: nbPastilles == 0 ? 0 : d + (nbPastilles - 1) * pas + 2,
          height: d + 2,
          child: Stack(children: [
            for (var i = 0; i < visibles.length; i++)
              Positioned(
                left: i * pas,
                child: Container(
                  width: d + 2,
                  height: d + 2,
                  padding: const EdgeInsets.all(2),
                  decoration: BoxDecoration(
                    shape: BoxShape.circle,
                    color: tour != null && visibles[i].rang == tour.numero ? const Color(0xFFE3B341) : palette.surface,
                  ),
                  child: CircleAvatar(
                    backgroundColor: visibles[i].estMoi ? palette.primary : _teintes[i % _teintes.length].withValues(alpha: .16),
                    child: Text(
                      _initiales(visibles[i].nom),
                      style: TextStyle(
                        fontSize: 11.5,
                        fontWeight: FontWeight.w800,
                        color: visibles[i].estMoi ? palette.onPrimary : _teintes[i % _teintes.length],
                      ),
                    ),
                  ),
                ),
              ),
            if (reste > 0)
              Positioned(
                left: visibles.length * pas,
                child: Container(
                  width: d + 2,
                  height: d + 2,
                  padding: const EdgeInsets.all(2),
                  decoration: BoxDecoration(shape: BoxShape.circle, color: palette.surface),
                  child: CircleAvatar(
                    backgroundColor: palette.surfaceContainerHighest,
                    child: Text('+$reste', style: TextStyle(fontSize: 10.5, fontWeight: FontWeight.w800, color: palette.onSurfaceVariant)),
                  ),
                ),
              ),
          ]),
        ),
        const SizedBox(width: AppSpace.m),
        Expanded(
          child: Text(texte, maxLines: 2, overflow: TextOverflow.ellipsis, style: TextStyle(fontSize: 12.5, fontWeight: FontWeight.w600, color: palette.onSurface)),
        ),
      ]),
    );
  }
}
