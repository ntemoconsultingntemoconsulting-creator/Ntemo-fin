import 'package:flutter/material.dart';

import '../../core/app_theme.dart';
import '../../core/widgets/app_widgets.dart';
import '../../models/tontine.dart';
import '../../services/argent_client.dart';
import '../../services/regles.dart';
import '../../services/tontines_suivi.dart';
import '../identity/identity_screen.dart';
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

    return AppScrollPage(
      title: 'Mes tontines',
      onRefresh: suivi.rafraichir,
      bottom: Column(mainAxisSize: MainAxisSize.min, children: [
        SizedBox(
          width: double.infinity,
          child: OutlinedButton.icon(
            onPressed: () => ouvrir(const RejoindreTontineScreen()),
            icon: const Icon(Icons.vpn_key_outlined, size: 18),
            label: const Text('Rejoindre avec un code'),
            style: OutlinedButton.styleFrom(minimumSize: const Size.fromHeight(48)),
          ),
        ),
        if (d.peutCreer) ...[vGap(8), appButton('Créer une tontine', onPressed: () => ouvrir(const NouvelleTontineScreen()))],
      ]),
      children: [
        if (d.tontines.isEmpty)
          appCard(const EmptyState(
            icon: Icons.groups_outlined,
            title: 'Aucune tontine pour l’instant',
            message: 'Une tontine, c’est un groupe de proches qui cotisent ensemble : à chaque tour, l’un d’eux reçoit la cagnotte. '
                'Demandez son code d’invitation à la personne qui l’organise.',
          ))
        else
          for (final t in d.tontines) _CarteTontine(tontine: t, onTap: () => ouvrir(TontineDetailScreen(tontineId: t.id))),
        if (!d.peutCreer) ...[
          vGap(4),
          Text(
            d.creerMax == 0
                ? 'Votre offre ne permet pas encore de créer une tontine : vous pouvez rejoindre celle d’un proche avec son code.'
                : 'Votre offre permet ${d.creerMax} tontine${(d.creerMax ?? 0) > 1 ? 's' : ''} créée${(d.creerMax ?? 0) > 1 ? 's' : ''} à la fois.',
            style: const TextStyle(color: AppColors.muted, fontSize: 11),
          ),
        ],
        if (suivi.erreur != null) ...[vGap(8), appErreur(suivi.erreur)],
      ],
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
    final (etiquette, couleur) = t.demandeEnAttente
        ? ('Demande envoyée', AppColors.blue)
        : switch (t.statut) {
            'EN_COURS' => ('Tour ${t.tourCourant ?? '—'} sur ${t.nbMembres}', AppColors.green),
            'RECRUTEMENT' => ('${t.membres.length} membre${t.membres.length > 1 ? 's' : ''} sur ${t.nbMembres}', AppColors.blue),
            _ => (statutsTontine[t.statut] ?? t.statut, AppColors.muted),
          };
    final detail = c != null && t.enCours
        ? (c.statut == 'EN_RETARD'
            ? 'Cotisation du tour ${c.tour} en retard'
            : 'Prochaine cotisation : ${jourLisible(c.jour)}')
        : t.moi?.garantieAVerser != null && t.moi!.garantieAVerser > 0 && t.enRecrutement
            ? 'Garantie à verser : ${fcfa(t.moi!.garantieAVerser)}'
            : '${fcfa(t.cotisation)} · ${frequencesTontine[t.frequence]?.toLowerCase() ?? ''}';
    return Padding(
      padding: const EdgeInsets.only(bottom: 10),
      child: Semantics(
        button: true,
        label: '${t.nom}. $etiquette. $detail.',
        onTap: onTap,
        excludeSemantics: true,
        child: InkWell(
          borderRadius: BorderRadius.circular(16),
          onTap: onTap,
          child: appCard(Row(children: [
            const CircleAvatar(backgroundColor: Color(0xFFEAF5EF), child: Icon(Icons.groups_outlined, color: AppColors.green)),
            const SizedBox(width: 12),
            Expanded(
              child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                Text(t.nom, style: const TextStyle(fontWeight: FontWeight.w800, color: AppColors.navy, fontSize: 14)),
                vGap(2),
                Text(detail,
                    style: TextStyle(fontSize: 11, color: c?.statut == 'EN_RETARD' ? const Color(0xFFB42318) : AppColors.muted)),
              ]),
            ),
            appPill(etiquette, color: couleur),
          ])),
        ),
      ),
    );
  }
}
