import '../../core/preferences_app.dart';
import 'package:flutter/material.dart';

import '../../core/app_theme.dart';
import '../../core/widgets/app_widgets.dart';
import '../../core/widgets/mouvement.dart';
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
import '../../core/app_icones.dart';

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
      'TONTINE_INVITATION' => (AppIcones.invitation, AppColors.blue),
      'TONTINE_INVITATION_ACCEPTEE' || 'TONTINE_DEMANDE_ACCEPTEE' => (AppIcones.inscription, AppColors.green),
      'TONTINE_DEMANDE' => (AppIcones.ajouterMembre, AppColors.blue),
      'TONTINE_DEMANDE_REFUSEE' || 'TONTINE_ANNULEE' => (AppIcones.bloque, AppColors.rouge),
      'TONTINE_DEMARREE' => (AppIcones.demarrer, AppColors.green),
      'COTISATION_RAPPEL' => (AppIcones.calendrier, AppColors.blue),
      'COTISATION_DERNIER_JOUR' || 'GARANTIE_MOBILISEE' => (AppIcones.attention, _orange),
      'CAGNOTTE_VERSEE' => (AppIcones.coffre, AppColors.green),
      'COTISATION_PRELEVEMENT_DEMAIN' => (AppIcones.automatique, AppColors.blue),
      'COTISATION_PRELEVEE' => (AppIcones.succes, AppColors.green),
      'COTISATION_PRELEVEMENT_ECHEC' || 'TONTINE_RETARD_AVERTISSEMENT' || 'TONTINE_EXCLUSION_PROPOSEE' => (AppIcones.attention, _orange),
      'TONTINE_EXCLU' => (AppIcones.retirerMembre, AppColors.rouge),
      'TONTINE_MEMBRE_EXCLU' => (AppIcones.retirerMembre, AppColors.muted),
      'TONTINE_CAS_EMF' || 'TONTINE_CAS_EMF_CREATEUR' => (AppIcones.etablissement, AppColors.rouge),
      'COLLECTE_VALIDATEUR' => (AppIcones.identite, AppColors.blue),
      'COLLECTE_CONTRIBUTION' => (AppIcones.collecte, AppColors.green),
      'COLLECTE_RETRAIT_A_APPROUVER' => (AppIcones.aValider, _orange),
      'COLLECTE_RETRAIT_TRANSMIS' => (AppIcones.etablissement, AppColors.blue),
      'COLLECTE_RETRAIT_PAYE' => (AppIcones.coffre, AppColors.green),
      'COLLECTE_RETRAIT_REFUSE' => (AppIcones.bloque, AppColors.rouge),
      'COLLECTE_CLOSE' => (AppIcones.bloqueJusqua, AppColors.muted),
      'SECURITE_NOUVEL_APPAREIL' => (AppIcones.appareils, _orange),
      'SECURITE_COMPTE_BLOQUE' || 'SECURITE_CONNEXION_SUSPENDUE' => (AppIcones.alerteSecurite, AppColors.rouge),
      'SECURITE_PIN_CHANGE' || 'SECURITE_MOT_DE_PASSE_CHANGE' => (AppIcones.cle, AppColors.blue),
      'SECURITE_DEBLOQUE' => (AppIcones.debloque, AppColors.green),
      _ => (AppIcones.cloche, AppColors.blue),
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

/// Les notifications du client, des plus récentes aux plus anciennes [NOT-01], regroupées par jour.
class NotificationsScreen extends StatelessWidget {
  const NotificationsScreen({super.key});

  @override
  Widget build(BuildContext context) {
    final suivi = NotificationsPortee.maybeOf(context);
    final liste = suivi?.liste ?? const <NotificationClient>[];
    final nonLues = suivi?.nonLues ?? 0;
    final tontines = TontinesPortee.maybeOf(context);
    final groupes = <(String, List<NotificationClient>)>[];
    for (final n in liste) {
      final jour = n.creeLe == null ? 'Plus tôt' : jourRelatif(n.creeLe!);
      if (groupes.isEmpty || groupes.last.$1 != jour) groupes.add((jour, []));
      groupes.last.$2.add(n);
    }
    void ouvrir(NotificationClient n) {
      suivi?.marquerLues([n.id]);
      final lien = n.lien;
      if (lien != null) ouvrirLien(Navigator.of(context), lien, tontines);
    }

    return AppScrollPage(
      title: context.tr('Notifications', "Notifications"),
      actions: [
        if (nonLues > 0)
          TextButton(onPressed: () => suivi!.marquerLues(), child: const Text('Tout marquer comme lu')),
      ],
      children: [
        if (suivi != null && !suivi.charge)
          const Padding(padding: EdgeInsets.all(32), child: Center(child: CircularProgressIndicator()))
        else if (liste.isEmpty)
          appCard(EmptyState(
            icon: AppIcones.cloche,
            title: context.tr('Aucune notification', "No notifications"),
            message: 'Tontines, collectes, rappels de cotisation et alertes de sécurité : tout s’affichera ici.',
          ))
        else ...[
          if (nonLues > 0)
            Padding(
              padding: const EdgeInsets.only(left: AppSpace.xs),
              child: Text('$nonLues non lue${nonLues > 1 ? 's' : ''}',
                  style: TextStyle(fontSize: 13, fontWeight: FontWeight.w600, color: Theme.of(context).colorScheme.primary)),
            ),
          for (final (i, (jour, notifications)) in groupes.indexed)
            Apparition(
              rang: i,
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Padding(
                    padding: const EdgeInsets.fromLTRB(AppSpace.xs, AppSpace.l, AppSpace.xs, AppSpace.s),
                    child: Text(
                      jour.toUpperCase(),
                      style: TextStyle(fontSize: 12, fontWeight: FontWeight.w700, letterSpacing: .7, color: Theme.of(context).colorScheme.onSurfaceVariant),
                    ),
                  ),
                  appCard(
                    Column(
                      children: [
                        for (final (j, n) in notifications.indexed) ...[
                          if (j > 0) Divider(height: 1, color: Theme.of(context).colorScheme.outlineVariant),
                          CarteNotification(notification: n, onTap: () => ouvrir(n)),
                        ],
                      ],
                    ),
                    padding: EdgeInsets.zero,
                  ),
                ],
              ),
            ),
        ],
      ],
    );
  }
}

/// Une notification dans la liste : tuile d'icône à la couleur de sa sorte, titre, texte et heure ;
/// fond bleu clair et point bleu tant qu'elle n'est pas lue.
class CarteNotification extends StatelessWidget {
  final NotificationClient notification;
  final VoidCallback onTap;
  const CarteNotification({super.key, required this.notification, required this.onTap});

  @override
  Widget build(BuildContext context) {
    final n = notification;
    final (icone, couleur) = apparenceNotification(n.type);
    final quand = quandLisible(n.creeLe);
    // Dans un groupe du jour, l'heure suffit ; plus ancien, la date.
    final recent = n.creeLe != null && DateTime.now().difference(n.creeLe!).inDays < 2;
    final heure = n.creeLe == null ? '' : (recent ? heureCourte(n.creeLe!) : quand);
    return Semantics(
      button: true,
      label: '${n.lue ? '' : 'Non lue. '}${n.titre}. ${n.corps}${quand.isEmpty ? '' : ' $quand.'}',
      onTap: onTap,
      excludeSemantics: true,
      child: AnimatedContainer(
        duration: Mouvement.moyen,
        color: n.lue ? Colors.white : Theme.of(context).colorScheme.primaryContainer.withValues(alpha: .6),
        child: InkWell(
          onTap: onTap,
          child: Padding(
            padding: const EdgeInsets.fromLTRB(AppSpace.l, 14, AppSpace.l, 14),
            child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
              TuileIcone(icone: icone, couleur: couleur, fond: n.lue ? null : Theme.of(context).colorScheme.surface, taille: 40),
              const SizedBox(width: AppSpace.m),
              Expanded(
                child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                  Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
                    Expanded(
                      child: Text(n.titre,
                          style: TextStyle(fontSize: 14.5, color: Theme.of(context).colorScheme.onSurface, fontWeight: n.lue ? FontWeight.w600 : FontWeight.w800)),
                    ),
                    if (heure.isNotEmpty) ...[
                      const SizedBox(width: AppSpace.s),
                      Text(heure, style: TextStyle(fontSize: 12, color: n.lue ? Theme.of(context).colorScheme.onSurfaceVariant : Theme.of(context).colorScheme.primary, fontWeight: n.lue ? FontWeight.w400 : FontWeight.w600)),
                    ],
                  ]),
                  vGap(3),
                  Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
                    Expanded(child: Text(n.corps, style: TextStyle(fontSize: 13, color: Theme.of(context).colorScheme.onSurfaceVariant, height: 1.4))),
                    if (!n.lue)
                      Container(
                        width: 9,
                        height: 9,
                        margin: const EdgeInsets.only(left: AppSpace.s, top: 5),
                        decoration: const BoxDecoration(color: AppColors.blue, shape: BoxShape.circle),
                      ),
                  ]),
                ]),
              ),
            ]),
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
      tooltip: n == 0 ? context.tr('Notifications', "Notifications") : 'Notifications, $n non lue${n > 1 ? 's' : ''}',
      onPressed: () => Navigator.of(context).push(MaterialPageRoute(builder: (_) => const NotificationsScreen())),
      style: IconButton.styleFrom(backgroundColor: Theme.of(context).colorScheme.surface, fixedSize: const Size(46, 46), shadowColor: const Color(0x33003DA5), elevation: 3),
      icon: Badge(
        isLabelVisible: n > 0,
        backgroundColor: AppColors.rouge,
        label: Text(n > 9 ? '9+' : '$n'),
        child: Icon(AppIcones.cloche, color: Theme.of(context).colorScheme.onSurface, size: 22),
      ),
    );
  }
}
