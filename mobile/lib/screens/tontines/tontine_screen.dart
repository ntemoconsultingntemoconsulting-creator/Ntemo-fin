import 'package:flutter/material.dart';

import '../../core/app_theme.dart';
import '../../core/widgets/app_widgets.dart';
import '../../core/widgets/argent_widgets.dart';
import '../../core/widgets/mouvement.dart';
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
  const TontineScreen({super.key});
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
      return PageOnglet(titre: 'Mes tontines', children: [
        appCard(const EmptyState(
          icon: AppIcones.cadenas,
          title: 'Compte pas encore ouvert',
          message: 'Vous pourrez rejoindre ou créer une tontine dès que votre établissement aura vérifié votre identité.',
        )),
        vGap(AppSpace.m),
        appButton('Vérifier mon identité', onPressed: () => ouvrir(const IdentityScreen())),
      ]);
    }
    if (d == null) {
      return PageOnglet(titre: 'Mes tontines', children: [
        Padding(
          padding: const EdgeInsets.only(top: 80),
          child: Center(
            child: suivi.erreur == null
                ? const CircularProgressIndicator()
                : Column(mainAxisSize: MainAxisSize.min, children: [
                    appErreur(suivi.erreur),
                    TextButton(onPressed: suivi.rafraichir, child: const Text('Réessayer')),
                  ]),
          ),
        ),
      ]);
    }

    final prochaine = d.prochaineCotisation;
    final enCours = d.tontines.where((t) => t.enCours).length;
    var rang = 0;
    Widget bloc(Widget enfant) => Apparition(rang: rang++, child: enfant);
    return PageOnglet(
      titre: 'Mes tontines',
      onRefresh: suivi.rafraichir,
      children: [
        if (d.tontines.isNotEmpty) ...[
          bloc(_Resume(prochaine: prochaine, enCours: enCours, total: d.tontines.length, onTap: prochaine == null ? null : () => ouvrir(TontineDetailScreen(tontineId: prochaine.tontine.id)))),
          vGap(AppSpace.l),
        ],
        bloc(Row(children: [
          Expanded(child: _Action(icone: AppIcones.cle, libelle: 'Rejoindre avec un code', onTap: () => ouvrir(const RejoindreTontineScreen()))),
          if (d.peutCreer) ...[
            const SizedBox(width: AppSpace.m),
            Expanded(child: _Action(icone: AppIcones.ajouter, libelle: 'Créer une tontine', principal: true, onTap: () => ouvrir(const NouvelleTontineScreen()))),
          ],
        ])),
        if (d.invitations.isNotEmpty) ...[
          bloc(sectionTitle('Invitations (${d.invitations.length})')),
          for (final i in d.invitations) bloc(CarteInvitation(invitation: i, onTap: () => ouvrir(InvitationTontineScreen(invitation: i)))),
        ],
        if (d.tontines.isNotEmpty) bloc(sectionTitle('Mes groupes')) else vGap(AppSpace.l),
        if (d.tontines.isEmpty && d.invitations.isEmpty)
          bloc(appCard(const EmptyState(
            icon: AppIcones.tontine,
            title: 'Aucune tontine pour l’instant',
            message: 'Une tontine, c’est un groupe de proches qui cotisent ensemble : à chaque tour, l’un d’eux reçoit la cagnotte. '
                'Demandez à la personne qui l’organise de vous inviter avec votre numéro, ou son code d’invitation.',
          )))
        else
          for (final t in d.tontines) bloc(_CarteTontine(tontine: t, onTap: () => ouvrir(TontineDetailScreen(tontineId: t.id)))),
        if (!d.peutCreer) ...[
          vGap(AppSpace.s),
          NoteInfo(
            icone: AppIcones.info,
            texte: d.creerMax == 0
                ? 'Votre offre ne permet pas encore de créer une tontine : vous pouvez rejoindre celle d’un proche avec son code.'
                : 'Votre offre permet ${d.creerMax} tontine${(d.creerMax ?? 0) > 1 ? 's' : ''} créée${(d.creerMax ?? 0) > 1 ? 's' : ''} à la fois.',
          ),
        ],
        if (suivi.erreur != null) ...[vGap(AppSpace.s), appErreur(suivi.erreur)],
      ],
    );
  }
}

/// Action rapide de la liste : tuile d'icône et libellé, dans une carte (pleine pour l'action principale).
class _Action extends StatelessWidget {
  final IconData icone;
  final String libelle;
  final bool principal;
  final VoidCallback onTap;
  const _Action({required this.icone, required this.libelle, required this.onTap, this.principal = false});

  @override
  Widget build(BuildContext context) => Semantics(
    button: true,
    label: libelle,
    excludeSemantics: true,
    onTap: onTap,
    child: Pression(
      onTap: onTap,
      child: DecoratedBox(
        decoration: BoxDecoration(
          borderRadius: BorderRadius.circular(20),
          boxShadow: principal ? const [BoxShadow(color: Color(0x401554C0), blurRadius: 18, offset: Offset(0, 8))] : AppOmbres.legere,
        ),
        child: Material(
          color: principal ? AppColors.blue : Colors.white,
          borderRadius: BorderRadius.circular(20),
          clipBehavior: Clip.antiAlias,
          child: InkWell(
            onTap: onTap,
            child: Padding(
              padding: const EdgeInsets.all(14),
              child: Row(children: [
                TuileIcone(
                  icone: icone,
                  taille: 38,
                  couleur: principal ? Colors.white : AppColors.blue,
                  fond: principal ? Colors.white.withValues(alpha: .18) : AppColors.bleuClair,
                ),
                const SizedBox(width: 10),
                Expanded(
                  child: Text(libelle,
                      style: TextStyle(fontSize: 13.5, height: 1.25, fontWeight: FontWeight.w700, color: principal ? Colors.white : AppColors.ink)),
                ),
              ]),
            ),
          ),
        ),
      ),
    ),
  );
}

/// En-tête de la liste : la cotisation la plus urgente, sinon le nombre de tontines.
class _Resume extends StatelessWidget {
  final ({Tontine tontine, CotisationDue cotisation})? prochaine;
  final int enCours;
  final int total;
  final VoidCallback? onTap;
  const _Resume({required this.prochaine, required this.enCours, required this.total, this.onTap});

  @override
  Widget build(BuildContext context) {
    final p = prochaine;
    final retard = p?.cotisation.statut == 'EN_RETARD';
    final contenu = Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
      Row(children: [
        Icon(p == null ? AppIcones.tontine : AppIcones.calendrierOk, color: Colors.white70, size: 18),
        const SizedBox(width: 6),
        Expanded(
          child: Text(p == null ? 'Mes tontines' : 'Prochaine cotisation', style: const TextStyle(color: Colors.white70, fontSize: 13)),
        ),
        if (retard)
          Container(
            padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 4),
            decoration: BoxDecoration(color: AppColors.rouge, borderRadius: BorderRadius.circular(20)),
            child: const Text('En retard', style: TextStyle(color: Colors.white, fontSize: 11, fontWeight: FontWeight.w800)),
          ),
      ]),
      vGap(AppSpace.s),
      if (p == null) ...[
        Text('$total groupe${total > 1 ? 's' : ''}', style: AppTexte.montant(30, couleur: Colors.white)),
        Text(
          enCours == 0 ? 'Aucune tontine en cours pour l’instant.' : '$enCours en cours · vos cotisations sont à jour.',
          style: const TextStyle(color: Colors.white70, fontSize: 13),
        ),
      ] else ...[
        FittedBox(
          fit: BoxFit.scaleDown,
          alignment: Alignment.centerLeft,
          child: Text(fcfa(p.tontine.cotisation), style: AppTexte.montant(32, couleur: Colors.white)),
        ),
        Text(
          '${p.tontine.nom} · tour ${p.cotisation.tour} · ${retard ? 'depuis le' : 'le'} ${jourLisible(retard ? p.cotisation.limite : p.cotisation.jour)}',
          style: const TextStyle(color: Colors.white, fontSize: 13, fontWeight: FontWeight.w600),
        ),
      ],
    ]);
    return Semantics(
      button: onTap != null,
      onTap: onTap,
      child: GestureDetector(
        behavior: HitTestBehavior.opaque,
        onTap: onTap,
        child: CarteDegrade(
          couleurs: retard ? degradeDe(AppColors.rouge) : degradeMarque,
          child: contenu,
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
            _ => (statutsTontine[t.statut] ?? t.statut, AppColors.muted),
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
    final teinte = t.enCours ? AppColors.green : t.enRecrutement ? AppColors.blue : AppColors.muted;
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
                Text(t.nom, maxLines: 1, overflow: TextOverflow.ellipsis, style: const TextStyle(fontWeight: FontWeight.w700, color: AppColors.ink, fontSize: 15)),
                vGap(3),
                Text(detail,
                    style: TextStyle(fontSize: 12, color: retard ? AppColors.rouge : AppColors.muted, fontWeight: retard ? FontWeight.w700 : FontWeight.w400)),
              ]),
            ),
            appPill(etiquette, color: couleur),
          ]),
          vGap(AppSpace.l),
          Row(crossAxisAlignment: CrossAxisAlignment.end, children: [
            Expanded(
              child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                const Text('Cagnotte par tour', style: TextStyle(fontSize: 11, color: AppColors.muted)),
                vGap(2),
                Text(fcfa(t.cagnotte), style: AppTexte.montant(17)),
              ]),
            ),
            // Pendant le cycle, la ligne du haut donne la prochaine cotisation : on rappelle ici le rythme.
            if (t.enCours)
              Text('${fcfa(t.cotisation)} · ${frequencesTontine[t.frequence]?.toLowerCase() ?? ''}',
                  style: const TextStyle(fontSize: 12, color: AppColors.muted, fontWeight: FontWeight.w600)),
          ]),
          if (avancement != null) ...[vGap(AppSpace.m), BarreProgression(valeur: avancement, couleur: couleur, hauteur: 6)],
        ]),
      ),
    );
  }
}
