import 'package:flutter/material.dart';

import '../../core/app_theme.dart';
import '../../core/widgets/app_widgets.dart';
import '../../models/notification.dart';
import '../../services/client_service.dart';
import '../../services/notifications.dart';
import '../../services/regles.dart';
import '../../services/tontines_suivi.dart';
import '../collectes/collecte_detail_screen.dart';
import '../collectes/collectes_screen.dart';
import '../security/security_screen.dart';
import '../tontines/invitation_tontine_screen.dart';
import '../tontines/tontine_detail_screen.dart';
import '../tontines/tontine_screen.dart';

const _orange = Color(0xFFB54708);

/// Ouvre l'écran visé par une notification (invitation, tontine, collecte, sécurité). Les tontines
/// sont relues d'abord si l'élément n'est pas encore dans la liste (invitation qui vient d'arriver).
Future<void> ouvrirLien(NavigatorState nav, LienNotification lien, TontinesSuivi? suivi) async {
  if (lien.ecran == 'SECURITE') {
    await nav.push(MaterialPageRoute(builder: (_) => const SecurityScreen()));
    return;
  }
  if (lien.ecran == 'COLLECTE') {
    // La collecte à jour (contribution, retrait…) ; si elle n'est plus visible, la liste.
    final collecte = await ClientService.instance.collectes().then((l) => l.where((c) => c.id == lien.id).firstOrNull, onError: (_) => null);
    await nav.push(MaterialPageRoute(
      builder: (_) => collecte != null ? CollecteDetailScreen(collecte: collecte) : const CollectesScreen(),
    ));
    return;
  }
  if (suivi != null) {
    final d = suivi.donnees;
    final connu = d != null && (d.tontine(lien.id) != null || d.invitations.any((i) => i.id == lien.id));
    if (!connu) await suivi.rafraichir();
  }
  final d = suivi?.donnees;
  final Widget page;
  if (lien.ecran == 'INVITATION') {
    final invitation = d?.invitations.where((i) => i.id == lien.id).firstOrNull;
    page = invitation != null
        ? InvitationTontineScreen(invitation: invitation)
        // Déjà acceptée (membre) : la tontine ; sinon retirée ou expirée : la liste.
        : d?.tontine(lien.id) != null
            ? TontineDetailScreen(tontineId: lien.id)
            : const TontineScreen();
  } else {
    page = TontineDetailScreen(tontineId: lien.id);
  }
  await nav.push(MaterialPageRoute(builder: (_) => page));
}

/// Icône et couleur de chaque sorte de notification.
(IconData, Color) apparenceNotification(String type) => switch (type) {
      'TONTINE_INVITATION' => (Icons.mail_outline_rounded, AppColors.blue),
      'TONTINE_INVITATION_ACCEPTEE' || 'TONTINE_DEMANDE_ACCEPTEE' => (Icons.how_to_reg_outlined, AppColors.green),
      'TONTINE_DEMANDE' => (Icons.person_add_alt_outlined, AppColors.blue),
      'TONTINE_DEMANDE_REFUSEE' || 'TONTINE_ANNULEE' => (Icons.block_outlined, AppColors.rouge),
      'TONTINE_DEMARREE' => (Icons.play_circle_outline, AppColors.green),
      'COTISATION_RAPPEL' => (Icons.event_outlined, AppColors.blue),
      'COTISATION_DERNIER_JOUR' || 'GARANTIE_MOBILISEE' => (Icons.warning_amber_rounded, _orange),
      'CAGNOTTE_VERSEE' => (Icons.savings_outlined, AppColors.green),
      'COTISATION_PRELEVEMENT_DEMAIN' => (Icons.autorenew_rounded, AppColors.blue),
      'COTISATION_PRELEVEE' => (Icons.task_alt_rounded, AppColors.green),
      'COTISATION_PRELEVEMENT_ECHEC' || 'TONTINE_RETARD_AVERTISSEMENT' || 'TONTINE_EXCLUSION_PROPOSEE' => (Icons.warning_amber_rounded, _orange),
      'TONTINE_EXCLU' => (Icons.person_off_outlined, AppColors.rouge),
      'TONTINE_MEMBRE_EXCLU' => (Icons.person_remove_outlined, AppColors.muted),
      'TONTINE_CAS_EMF' || 'TONTINE_CAS_EMF_CREATEUR' => (Icons.account_balance_outlined, AppColors.rouge),
      'COLLECTE_VALIDATEUR' => (Icons.verified_user_outlined, AppColors.blue),
      'COLLECTE_CONTRIBUTION' => (Icons.volunteer_activism_outlined, AppColors.green),
      'COLLECTE_RETRAIT_A_APPROUVER' => (Icons.pending_actions_outlined, _orange),
      'COLLECTE_RETRAIT_TRANSMIS' => (Icons.account_balance_outlined, AppColors.blue),
      'COLLECTE_RETRAIT_PAYE' => (Icons.savings_outlined, AppColors.green),
      'COLLECTE_RETRAIT_REFUSE' => (Icons.block_outlined, AppColors.rouge),
      'COLLECTE_CLOSE' => (Icons.lock_clock_outlined, AppColors.muted),
      'SECURITE_NOUVEL_APPAREIL' => (Icons.phonelink_lock_outlined, _orange),
      'SECURITE_COMPTE_BLOQUE' || 'SECURITE_CONNEXION_SUSPENDUE' => (Icons.gpp_maybe_outlined, AppColors.rouge),
      'SECURITE_PIN_CHANGE' || 'SECURITE_MOT_DE_PASSE_CHANGE' => (Icons.key_outlined, AppColors.blue),
      'SECURITE_DEBLOQUE' => (Icons.lock_open_outlined, AppColors.green),
      _ => (Icons.notifications_none_rounded, AppColors.blue),
    };

/// « à l'instant », « il y a 5 min », « hier », « 12/12/2026 ».
String quandLisible(DateTime? d, [DateTime? maintenant]) {
  if (d == null) return '';
  final n = maintenant ?? DateTime.now();
  final ecart = n.difference(d);
  if (ecart.inMinutes < 1) return 'à l’instant';
  if (ecart.inHours < 1) return 'il y a ${ecart.inMinutes} min';
  final jour = DateTime(d.year, d.month, d.day);
  final aujourdhui = DateTime(n.year, n.month, n.day);
  final heure = '${d.hour.toString().padLeft(2, '0')}:${d.minute.toString().padLeft(2, '0')}';
  if (jour == aujourdhui) return 'aujourd’hui à $heure';
  if (aujourdhui.difference(jour).inDays == 1) return 'hier à $heure';
  return jourLisible(d);
}

/// Les notifications du client, des plus récentes aux plus anciennes [NOT-01].
class NotificationsScreen extends StatelessWidget {
  const NotificationsScreen({super.key});

  @override
  Widget build(BuildContext context) {
    final suivi = NotificationsPortee.maybeOf(context);
    final liste = suivi?.liste ?? const <NotificationClient>[];
    final nonLues = suivi?.nonLues ?? 0;
    final tontines = TontinesPortee.maybeOf(context);
    return AppScrollPage(
      title: 'Notifications',
      actions: [
        if (nonLues > 0)
          TextButton(onPressed: () => suivi!.marquerLues(), child: const Text('Tout marquer comme lu')),
      ],
      children: [
        if (suivi != null && !suivi.charge)
          const Padding(padding: EdgeInsets.all(32), child: Center(child: CircularProgressIndicator()))
        else if (liste.isEmpty)
          appCard(const EmptyState(
            icon: Icons.notifications_none_rounded,
            title: 'Aucune notification',
            message: 'Tontines, collectes, rappels de cotisation et alertes de sécurité : tout s’affichera ici.',
          ))
        else
          for (final n in liste)
            CarteNotification(
              notification: n,
              onTap: () {
                suivi?.marquerLues([n.id]);
                final lien = n.lien;
                if (lien != null) ouvrirLien(Navigator.of(context), lien, tontines);
              },
            ),
      ],
    );
  }
}

class CarteNotification extends StatelessWidget {
  final NotificationClient notification;
  final VoidCallback onTap;
  const CarteNotification({super.key, required this.notification, required this.onTap});

  @override
  Widget build(BuildContext context) {
    final n = notification;
    final (icone, couleur) = apparenceNotification(n.type);
    final quand = quandLisible(n.creeLe);
    return Padding(
      padding: const EdgeInsets.only(bottom: 10),
      child: Semantics(
        button: true,
        label: '${n.lue ? '' : 'Non lue. '}${n.titre}. ${n.corps}${quand.isEmpty ? '' : ' $quand.'}',
        onTap: onTap,
        excludeSemantics: true,
        child: Material(
          color: n.lue ? Colors.white : AppColors.bleuClair,
          shape: RoundedRectangleBorder(
            borderRadius: BorderRadius.circular(18),
            side: BorderSide(color: n.lue ? AppColors.line : AppColors.blue.withValues(alpha: .25)),
          ),
          child: InkWell(
            borderRadius: BorderRadius.circular(18),
            onTap: onTap,
            child: Padding(
              padding: const EdgeInsets.all(14),
              child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
                Container(
                  width: 40,
                  height: 40,
                  decoration: BoxDecoration(color: n.lue ? couleur.withValues(alpha: .1) : Colors.white, borderRadius: BorderRadius.circular(13)),
                  child: Icon(icone, color: couleur, size: 21),
                ),
                const SizedBox(width: 12),
                Expanded(
                  child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                    Row(children: [
                      Expanded(
                        child: Text(n.titre,
                            style: TextStyle(fontSize: 14, color: AppColors.ink, fontWeight: n.lue ? FontWeight.w700 : FontWeight.w800)),
                      ),
                      if (!n.lue)
                        Container(width: 9, height: 9, decoration: const BoxDecoration(color: AppColors.blue, shape: BoxShape.circle)),
                    ]),
                    vGap(3),
                    Text(n.corps, style: const TextStyle(fontSize: 13, color: AppColors.ink)),
                    if (quand.isNotEmpty) ...[
                      vGap(4),
                      Text(quand, style: const TextStyle(fontSize: 11, color: AppColors.muted)),
                    ],
                  ]),
                ),
              ]),
            ),
          ),
        ),
      ),
    );
  }
}

/// Cloche de l'accueil, avec le nombre de notifications non lues.
class ClocheNotifications extends StatelessWidget {
  const ClocheNotifications({super.key});

  @override
  Widget build(BuildContext context) {
    final suivi = NotificationsPortee.maybeOf(context);
    if (suivi == null) return const SizedBox.shrink();
    final n = suivi.nonLues;
    return IconButton(
      tooltip: n == 0 ? 'Notifications' : 'Notifications, $n non lue${n > 1 ? 's' : ''}',
      onPressed: () => Navigator.of(context).push(MaterialPageRoute(builder: (_) => const NotificationsScreen())),
      style: IconButton.styleFrom(backgroundColor: Colors.white, fixedSize: const Size(46, 46), shadowColor: const Color(0x220B2F9F), elevation: 3),
      icon: Badge(
        isLabelVisible: n > 0,
        backgroundColor: AppColors.rouge,
        label: Text(n > 9 ? '9+' : '$n'),
        child: const Icon(Icons.notifications_none_rounded, color: AppColors.navy),
      ),
    );
  }
}
