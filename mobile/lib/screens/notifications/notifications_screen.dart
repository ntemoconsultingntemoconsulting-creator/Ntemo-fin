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
import '../argent/releves_screen.dart';
import '../collectes/collecte_detail_screen.dart';
import '../identity/identity_screen.dart';
import '../collectes/collectes_screen.dart';
import '../security/security_screen.dart';
import '../support/reclamation_screen.dart';
import '../vaults/coffre_screen.dart';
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
  if (lien.ecran == 'COFFRE') {
    await nav.push(MaterialPageRoute(builder: (_) => CoffreScreen(coffreId: lien.id)));
    return;
  }
  if (lien.ecran == 'IDENTITE') {
    await nav.push(MaterialPageRoute(builder: (_) => const IdentityScreen()));
    return;
  }
  if (lien.ecran == 'RELEVE') {
    await nav.push(MaterialPageRoute(builder: (_) => ReleveScreen(periode: lien.id)));
    return;
  }
  if (lien.ecran == 'RECLAMATION') {
    await nav.push(MaterialPageRoute(builder: (_) => ReclamationScreen(reclamationId: lien.id)));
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
      'RECLAMATION_ENREGISTREE' || 'RECLAMATION_REPONSE' => (AppIcones.conseil, AppColors.blue),
      'RECLAMATION_ATTENTE_CLIENT' => (AppIcones.attention, _orange),
      'RECLAMATION_RESOLUE' => (AppIcones.succesPlein, AppColors.green),
      'RECLAMATION_REJETEE' => (AppIcones.annule, AppColors.rouge),
      'COFFRE_VERSEMENT_DEMAIN' => (AppIcones.horloge, _orange),
      'COFFRE_VERSEMENT_EFFECTUE' => (AppIcones.automatique, AppColors.green),
      'COFFRE_VERSEMENT_ECHEC' => (AppIcones.attention, _orange),
      'COFFRE_VERSEMENT_SUSPENDU' => (AppIcones.annule, AppColors.rouge),
      'COFFRE_PARTICIPANT_ARRIVE' => (AppIcones.ajouterMembre, AppColors.blue),
      'COFFRE_PARTICIPANT_VERSE' => (AppIcones.epargner, AppColors.green),
      'COFFRE_PARTICIPANT_PARTI' => (AppIcones.retirerMembre, _orange),
      'COFFRE_PARTAGE_RETIRE' || 'COFFRE_PARTAGE_FERME' => (AppIcones.communaute, _orange),
      'COFFRE_INTERETS_VERSES' => (AppIcones.epargner, AppColors.green),
      'RELEVE_DISPONIBLE' => (AppIcones.releve, AppColors.blue),
      'KYC_VALIDE' => (AppIcones.identite, AppColors.green),
      'KYC_A_COMPLETER' || 'KYC_RAPPEL' => (AppIcones.identite, _orange),
      'KYC_REFUSE' => (AppIcones.identite, AppColors.rouge),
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

/// Familles de notifications, pour les filtres de la liste.
enum FamilleNotification {
  tontine('Tontines'),
  collecte('Collectes'),
  coffre('Coffres'),
  securite('Sécurité'),
  support('Support'),
  autre('Autres');

  final String libelle;
  const FamilleNotification(this.libelle);
}

FamilleNotification familleNotification(String type) {
  if (type.startsWith('SECURITE') || type.startsWith('KYC')) return FamilleNotification.securite;
  if (type.startsWith('COLLECTE')) return FamilleNotification.collecte;
  if (type.startsWith('RECLAMATION')) return FamilleNotification.support;
  if (type.startsWith('COFFRE')) return FamilleNotification.coffre;
  if (type.startsWith('TONTINE') || type.startsWith('COTISATION') || type.startsWith('CAGNOTTE') || type.startsWith('GARANTIE')) {
    return FamilleNotification.tontine;
  }
  return FamilleNotification.autre;
}

/// Les notifications du client, des plus récentes aux plus anciennes [NOT-01], regroupées par jour,
/// avec un filtre (non lues, tontines, collectes, sécurité).
class NotificationsScreen extends StatefulWidget {
  const NotificationsScreen({super.key});

  @override
  State<NotificationsScreen> createState() => _NotificationsScreenState();
}

class _NotificationsScreenState extends State<NotificationsScreen> {
  /// null : toutes ; « nonLues » à part.
  FamilleNotification? _famille;
  bool _nonLues = false;

  @override
  Widget build(BuildContext context) {
    final suivi = NotificationsPortee.maybeOf(context);
    final liste = suivi?.liste ?? const <NotificationClient>[];
    final nonLues = suivi?.nonLues ?? 0;
    final tontines = TontinesPortee.maybeOf(context);
    final palette = Theme.of(context).colorScheme;
    final presentes = {for (final n in liste) familleNotification(n.type)};
    final familles = [for (final f in FamilleNotification.values) if (presentes.contains(f) && f != FamilleNotification.autre) f];
    final famille = presentes.contains(_famille) ? _famille : null;
    final filtreNonLues = _nonLues && nonLues > 0;
    final visibles = [
      for (final n in liste)
        if ((famille == null || familleNotification(n.type) == famille) && (!filtreNonLues || !n.lue)) n,
    ];
    final groupes = <(String, List<NotificationClient>)>[];
    for (final n in visibles) {
      final jour = n.creeLe == null ? 'Plus tôt' : jourRelatif(n.creeLe!);
      if (groupes.isEmpty || groupes.last.$1 != jour) groupes.add((jour, []));
      groupes.last.$2.add(n);
    }
    void ouvrir(NotificationClient n) {
      suivi?.marquerLues([n.id]);
      final lien = n.lien;
      if (lien != null) ouvrirLien(Navigator.of(context), lien, tontines);
    }

    final titre = context.tr('Notifications', "Notifications");
    if (suivi != null && !suivi.charge) {
      return PageOnglet(titre: titre, children: const [
        Padding(padding: EdgeInsets.only(top: 80), child: Center(child: CircularProgressIndicator())),
      ]);
    }
    if (liste.isEmpty) {
      return PageOnglet(titre: titre, children: [
        vGap(AppSpace.xl),
        const Apparition(key: ValueKey('vide-cloche'), child: Center(child: _ClocheVide())),
        vGap(AppSpace.xl),
        Apparition(
          key: const ValueKey('vide-titre'),
          rang: 1,
          child: Text(context.tr('Aucune notification', "No notifications"),
              textAlign: TextAlign.center, style: AppTexte.titreEcran.copyWith(fontSize: 22, color: palette.onSurface)),
        ),
        vGap(AppSpace.s),
        Apparition(
          key: const ValueKey('vide-texte'),
          rang: 2,
          child: Text(
            'Tontines, collectes, rappels de cotisation et alertes de sécurité : tout s’affichera ici, même quand l’application est fermée.',
            textAlign: TextAlign.center,
            style: TextStyle(fontSize: 14, height: 1.45, color: palette.onSurfaceVariant),
          ),
        ),
      ]);
    }

    Widget puce(String texte, bool choisi, VoidCallback onTap) => Padding(
          padding: const EdgeInsets.only(right: AppSpace.s),
          child: PuceChoix(texte: texte, choisi: choisi, onTap: onTap),
        );
    return PageOnglet(
      titre: titre,
      sousTitre: nonLues == 0 ? 'Tout est lu' : '$nonLues non lue${nonLues > 1 ? 's' : ''}',
      children: [
        Row(children: [
          Expanded(
            child: SingleChildScrollView(
              scrollDirection: Axis.horizontal,
              clipBehavior: Clip.none,
              child: Row(children: [
                puce('Toutes', famille == null && !filtreNonLues, () => setState(() {
                      _famille = null;
                      _nonLues = false;
                    })),
                if (nonLues > 0) puce('Non lues', filtreNonLues, () => setState(() => _nonLues = !_nonLues)),
                if (familles.length > 1)
                  for (final f in familles) puce(f.libelle, famille == f, () => setState(() => _famille = famille == f ? null : f)),
              ]),
            ),
          ),
        ]),
        if (nonLues > 0)
          Align(
            alignment: Alignment.centerRight,
            child: TextButton.icon(
              onPressed: () => suivi!.marquerLues(),
              icon: const Icon(AppIcones.coche, size: 16),
              label: const Text('Tout marquer comme lu'),
            ),
          )
        else
          vGap(AppSpace.s),
        if (visibles.isEmpty)
          Padding(
            padding: const EdgeInsets.symmetric(vertical: AppSpace.xl),
            child: Text('Rien ici pour ce filtre.', textAlign: TextAlign.center, style: TextStyle(color: palette.onSurfaceVariant)),
          ),
        AnimatedSwitcher(
          duration: Mouvement.reduit(context) ? Duration.zero : Mouvement.moyen,
          switchInCurve: Mouvement.pose,
          child: Column(
            key: ValueKey('$famille$filtreNonLues'),
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              for (final (i, (jour, notifications)) in groupes.indexed)
                Apparition(
                  rang: i,
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Padding(
                        padding: const EdgeInsets.fromLTRB(AppSpace.xs, AppSpace.m, AppSpace.xs, AppSpace.s),
                        child: Text(
                          jour.toUpperCase(),
                          style: TextStyle(fontSize: 12, fontWeight: FontWeight.w700, letterSpacing: .7, color: palette.onSurfaceVariant),
                        ),
                      ),
                      Container(
                        decoration: BoxDecoration(color: palette.surfaceContainerLow, borderRadius: BorderRadius.circular(20)),
                        clipBehavior: Clip.antiAlias,
                        child: Column(
                          children: [
                            for (final (j, n) in notifications.indexed) ...[
                              if (j > 0) Divider(height: 1, indent: 68, endIndent: AppSpace.l, color: palette.outlineVariant),
                              CarteNotification(notification: n, onTap: () => ouvrir(n)),
                            ],
                          ],
                        ),
                      ),
                    ],
                  ),
                ),
            ],
          ),
        ),
      ],
    );
  }
}

/// Liste vide : une cloche dessinée dans des cercles concentriques, avec quelques points de couleur.
class _ClocheVide extends StatelessWidget {
  const _ClocheVide();

  @override
  Widget build(BuildContext context) {
    final palette = Theme.of(context).colorScheme;
    Widget point(double x, double y, double d, Color c) => Positioned(
          left: x,
          top: y,
          child: Container(width: d, height: d, decoration: BoxDecoration(color: c, shape: BoxShape.circle)),
        );
    return ExcludeSemantics(
      child: SizedBox(
        width: 190,
        height: 170,
        child: Stack(alignment: Alignment.center, children: [
          Container(width: 170, height: 170, decoration: BoxDecoration(shape: BoxShape.circle, color: palette.primary.withValues(alpha: .06))),
          Container(width: 122, height: 122, decoration: BoxDecoration(shape: BoxShape.circle, color: palette.primary.withValues(alpha: .1))),
          Container(
            width: 78,
            height: 78,
            decoration: const BoxDecoration(
              shape: BoxShape.circle,
              gradient: LinearGradient(begin: Alignment.topLeft, end: Alignment.bottomRight, colors: [Color(0xFF4F86F7), AppColors.blue]),
              boxShadow: [BoxShadow(color: Color(0x33003DA5), blurRadius: 18, offset: Offset(0, 8))],
            ),
            child: const Icon(AppIcones.cloche, color: Colors.white, size: 36),
          ),
          point(22, 30, 10, const Color(0xFFFFC08A)),
          point(160, 52, 8, const Color(0xFF8FE3A8)),
          point(150, 136, 12, const Color(0xFFF7A1C4)),
          point(30, 130, 7, palette.primary.withValues(alpha: .4)),
        ]),
      ),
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
        color: n.lue ? Colors.transparent : Theme.of(context).colorScheme.primary.withValues(alpha: .07),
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
    // Toujours à sa place à côté du menu, même avant le premier chargement des notifications.
    final n = NotificationsPortee.maybeOf(context)?.nonLues ?? 0;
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
