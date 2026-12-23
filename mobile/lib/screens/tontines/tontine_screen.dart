import 'package:flutter/material.dart';

import '../../core/app_theme.dart';
import '../../core/widgets/app_widgets.dart';
import '../../models/tontine.dart';
import '../../services/argent_client.dart';
import '../../services/regles.dart';
import '../../services/tontines_suivi.dart';
import '../identity/identity_screen.dart';
import 'invitation_tontine_screen.dart';
import 'nouvelle_tontine_screen.dart';
import 'rejoindre_tontine_screen.dart';
import 'tontine_detail_screen.dart';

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
      return AppScrollPage(title: 'Mes tontines', children: [
        appCard(const EmptyState(
          icon: Icons.lock_outline,
          title: 'Compte pas encore ouvert',
          message: 'Vous pourrez rejoindre ou créer une tontine dès que votre établissement aura vérifié votre identité.',
        )),
        vGap(12),
        appButton('Vérifier mon identité', onPressed: () => ouvrir(const IdentityScreen())),
      ]);
    }
    if (d == null) {
      return AppPage(
        title: 'Mes tontines',
        child: Center(
          child: suivi.erreur == null
              ? const CircularProgressIndicator()
              : Padding(
                  padding: const EdgeInsets.all(16),
                  child: Column(mainAxisSize: MainAxisSize.min, children: [
                    appErreur(suivi.erreur),
                    TextButton(onPressed: suivi.rafraichir, child: const Text('Réessayer')),
                  ]),
                ),
        ),
      );
    }

    final prochaine = d.prochaineCotisation;
    final enCours = d.tontines.where((t) => t.enCours).length;
    return AppScrollPage(
      title: 'Mes tontines',
      onRefresh: suivi.rafraichir,
      bottom: Column(mainAxisSize: MainAxisSize.min, children: [
        appButtonContour('Rejoindre avec un code', icone: Icons.vpn_key_outlined, onPressed: () => ouvrir(const RejoindreTontineScreen())),
        if (d.peutCreer) ...[vGap(10), appButton('Créer une tontine', onPressed: () => ouvrir(const NouvelleTontineScreen()))],
      ]),
      children: [
        if (d.invitations.isNotEmpty) ...[
          sectionTitle('Invitations (${d.invitations.length})'),
          for (final i in d.invitations) CarteInvitation(invitation: i, onTap: () => ouvrir(InvitationTontineScreen(invitation: i))),
        ],
        if (d.tontines.isNotEmpty) ...[
          _Resume(prochaine: prochaine, enCours: enCours, total: d.tontines.length, onTap: prochaine == null ? null : () => ouvrir(TontineDetailScreen(tontineId: prochaine.tontine.id))),
          sectionTitle('Mes groupes'),
        ],
        if (d.tontines.isEmpty && d.invitations.isEmpty)
          appCard(const EmptyState(
            icon: Icons.groups_outlined,
            title: 'Aucune tontine pour l’instant',
            message: 'Une tontine, c’est un groupe de proches qui cotisent ensemble : à chaque tour, l’un d’eux reçoit la cagnotte. '
                'Demandez à la personne qui l’organise de vous inviter avec votre numéro, ou son code d’invitation.',
          ))
        else
          for (final t in d.tontines) _CarteTontine(tontine: t, onTap: () => ouvrir(TontineDetailScreen(tontineId: t.id))),
        if (!d.peutCreer) ...[
          vGap(4),
          Text(
            d.creerMax == 0
                ? 'Votre offre ne permet pas encore de créer une tontine : vous pouvez rejoindre celle d’un proche avec son code.'
                : 'Votre offre permet ${d.creerMax} tontine${(d.creerMax ?? 0) > 1 ? 's' : ''} créée${(d.creerMax ?? 0) > 1 ? 's' : ''} à la fois.',
            style: const TextStyle(color: AppColors.muted, fontSize: 12),
          ),
        ],
        if (suivi.erreur != null) ...[vGap(8), appErreur(suivi.erreur)],
      ],
    );
  }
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
        Icon(p == null ? Icons.groups_outlined : Icons.event_available_outlined, color: Colors.white70, size: 18),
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
      vGap(4),
      if (p == null) ...[
        Text('$total groupe${total > 1 ? 's' : ''}', style: const TextStyle(color: Colors.white, fontSize: 28, fontWeight: FontWeight.w800)),
        Text(
          enCours == 0 ? 'Aucune tontine en cours pour l’instant.' : '$enCours en cours · vos cotisations sont à jour.',
          style: const TextStyle(color: Colors.white70, fontSize: 13),
        ),
      ] else ...[
        FittedBox(
          fit: BoxFit.scaleDown,
          alignment: Alignment.centerLeft,
          child: Text(fcfa(p.tontine.cotisation), style: const TextStyle(color: Colors.white, fontSize: 30, fontWeight: FontWeight.w800)),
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
          couleurs: retard ? const [Color(0xFF7A1A14), AppColors.rouge, Color(0xFFD0453B)] : const [AppColors.navy, AppColors.blue, Color(0xFF1C6FE0)],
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
    final fond = t.enCours ? AppColors.vertClair : AppColors.bleuClair;
    final icone = t.enCours ? AppColors.green : t.enRecrutement ? AppColors.blue : AppColors.muted;
    return Padding(
      padding: const EdgeInsets.only(bottom: 12),
      child: Semantics(
        button: true,
        label: '${t.nom}. $etiquette. $detail.',
        onTap: onTap,
        excludeSemantics: true,
        child: Material(
          color: Colors.white,
          shape: RoundedRectangleBorder(
            borderRadius: BorderRadius.circular(20),
            side: BorderSide(color: retard ? AppColors.rouge.withValues(alpha: .35) : AppColors.line),
          ),
          child: InkWell(
            borderRadius: BorderRadius.circular(20),
            onTap: onTap,
            child: Padding(
              padding: const EdgeInsets.all(16),
              child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                Row(children: [
                  Container(
                    width: 44,
                    height: 44,
                    decoration: BoxDecoration(color: fond, borderRadius: BorderRadius.circular(14)),
                    child: Icon(Icons.groups_outlined, color: icone, size: 22),
                  ),
                  const SizedBox(width: 12),
                  Expanded(
                    child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                      Text(t.nom,
                          maxLines: 1,
                          overflow: TextOverflow.ellipsis,
                          style: const TextStyle(fontWeight: FontWeight.w800, color: AppColors.ink, fontSize: 15)),
                      vGap(2),
                      Text(detail,
                          style: TextStyle(
                            fontSize: 12,
                            color: retard ? AppColors.rouge : AppColors.muted,
                            fontWeight: retard ? FontWeight.w700 : FontWeight.w400,
                          )),
                    ]),
                  ),
                  const Icon(Icons.chevron_right_rounded, color: AppColors.muted),
                ]),
                vGap(12),
                Row(children: [
                  appPill(etiquette, color: couleur),
                  const SizedBox(width: 10),
                  if (avancement != null)
                    Expanded(
                      child: ExcludeSemantics(
                        child: ClipRRect(
                          borderRadius: BorderRadius.circular(6),
                          child: LinearProgressIndicator(value: avancement, minHeight: 6, backgroundColor: AppColors.line, color: couleur),
                        ),
                      ),
                    )
                  else
                    const Spacer(),
                  const SizedBox(width: 10),
                  Text('Cagnotte ${fcfa(t.cagnotte)}', style: const TextStyle(fontSize: 12, fontWeight: FontWeight.w700, color: AppColors.ink)),
                ]),
              ]),
            ),
          ),
        ),
      ),
    );
  }
}
