// Jetons FCM classiques (getToken, onTokenRefresh, deleteToken) : l'enregistrement par identifiant
// d'installation (register) est désactivé par défaut sur Android et le serveur envoie par jeton.
// ignore_for_file: deprecated_member_use
import 'dart:async';

import 'package:firebase_messaging/firebase_messaging.dart';
import 'package:flutter/foundation.dart';
import 'package:flutter/widgets.dart';

import '../models/notification.dart';
import 'client_service.dart';
import 'environnement.dart';

/// Prévient les écrans des collectes qu'une notification de collecte est arrivée : ils se rechargent.
final changementsCollectes = ValueNotifier<int>(0);

/// Notifications du client, lues en direct dans Firestore : la cloche de l'accueil, la liste et le
/// message affiché quand une notification arrive pendant que l'application est ouverte.
class NotificationsSuivi extends ChangeNotifier {
  NotificationsSuivi({Stream<List<NotificationClient>>? source, this.surNouvelle, Future<void> Function(List<String>? ids)? marquer})
      : _marquer = marquer ?? ClientService.instance.notificationsLues {
    _abonnement = source?.listen(_recevoir, onError: (Object e) => debugPrint('Notifications illisibles : $e'));
  }

  /// Notification non lue arrivée après le premier chargement (pas celles qu'on retrouve en ouvrant).
  void Function(NotificationClient n)? surNouvelle;
  final Future<void> Function(List<String>? ids) _marquer;
  StreamSubscription<List<NotificationClient>>? _abonnement;
  List<NotificationClient> liste = const [];
  bool charge = false;
  final _connues = <String>{};
  bool _ferme = false;

  int get nonLues => liste.where((n) => !n.lue).length;

  void _recevoir(List<NotificationClient> l) {
    if (_ferme) return;
    final premier = !charge;
    final nouvelles = premier ? const <NotificationClient>[] : l.where((n) => !n.lue && !_connues.contains(n.id)).toList();
    _connues.addAll(l.map((n) => n.id));
    liste = l;
    charge = true;
    notifyListeners();
    for (final n in nouvelles.reversed) {
      surNouvelle?.call(n);
    }
  }

  /// Marque comme lues (toutes si [ids] est null) : tout de suite à l'écran, puis sur le serveur.
  Future<void> marquerLues([List<String>? ids]) async {
    final cibles = ids?.toSet();
    if (!liste.any((n) => !n.lue && (cibles == null || cibles.contains(n.id)))) return;
    liste = [
      for (final n in liste)
        !n.lue && (cibles == null || cibles.contains(n.id))
            ? NotificationClient(id: n.id, type: n.type, titre: n.titre, corps: n.corps, lien: n.lien, lue: true, creeLe: n.creeLe)
            : n,
    ];
    notifyListeners();
    try {
      await _marquer(ids);
    } catch (e) {
      debugPrint('Notifications non marquées comme lues : $e');
    }
  }

  @override
  void dispose() {
    _ferme = true;
    _abonnement?.cancel();
    super.dispose();
  }
}

class NotificationsPortee extends InheritedNotifier<NotificationsSuivi> {
  const NotificationsPortee({super.key, required NotificationsSuivi suivi, required super.child}) : super(notifier: suivi);

  /// Null dans les tests qui ne fournissent pas de notifications.
  static NotificationsSuivi? maybeOf(BuildContext context) => context.dependOnInheritedWidgetOfExactType<NotificationsPortee>()?.notifier;
}

/// Clé VAPID de Firebase Cloud Messaging pour le web (`--dart-define=NOTIF_VAPID=…`). Sans elle, la
/// version web n'a pas de notifications push : les notifications restent visibles dans l'application.
const _vapid = String.fromEnvironment('NOTIF_VAPID');

/// Notifications push (Firebase Cloud Messaging) : autorisation, jeton de l'appareil envoyé au
/// serveur, et écran à ouvrir quand le client touche une notification.
class Push {
  Push._();
  static final instance = Push._();

  /// Écran demandé par une notification touchée ; la session l'ouvre une fois l'application déverrouillée.
  final lienEnAttente = ValueNotifier<LienNotification?>(null);

  String? _appareil;
  StreamSubscription<String>? _renouvellement;
  bool _ecoute = false;

  bool get _disponible => !kIsWeb || (_vapid.isNotEmpty && !modeEmulateurs);

  /// À l'ouverture de l'application : notification qui l'a lancée, ou touchée pendant qu'elle tournait.
  Future<void> ecouterOuvertures() async {
    if (_ecoute || !_disponible) return;
    _ecoute = true;
    try {
      FirebaseMessaging.onMessageOpenedApp.listen(_ouvrir);
      final initiale = await FirebaseMessaging.instance.getInitialMessage();
      if (initiale != null) _ouvrir(initiale);
    } catch (e) {
      debugPrint('Notifications push indisponibles : $e');
    }
  }

  void _ouvrir(RemoteMessage m) {
    final lien = LienNotification.depuis(m.data);
    if (lien != null) lienEnAttente.value = lien;
    final id = m.data['notification_id'];
    if (id is String) ClientService.instance.notificationsLues([id]).catchError((_) {});
  }

  /// Après le déverrouillage : demande l'autorisation, puis envoie le jeton de cet appareil au serveur.
  Future<void> brancher(String appareilId) async {
    if (!_disponible || _appareil == appareilId) return;
    _appareil = appareilId;
    ClientService.instance.avantDeconnexion = debrancher;
    try {
      final m = FirebaseMessaging.instance;
      final r = await m.requestPermission();
      if (r.authorizationStatus == AuthorizationStatus.denied) return;
      final jeton = await m.getToken(vapidKey: kIsWeb ? _vapid : null);
      if (jeton != null) await ClientService.instance.jetonNotifications(appareilId: appareilId, jeton: jeton);
      await _renouvellement?.cancel();
      _renouvellement = m.onTokenRefresh.listen((j) {
        final id = _appareil;
        if (id != null) ClientService.instance.jetonNotifications(appareilId: id, jeton: j).catchError((_) {});
      });
    } catch (e) {
      // Pas de service Google sur l'appareil, autorisation refusée… : l'application marche sans push.
      debugPrint('Notifications push non branchées : $e');
    }
  }

  /// Session fermée sans passer par [debrancher] (déconnexion à distance…) : le prochain compte
  /// connecté enregistrera de nouveau le jeton (le serveur le retire alors de l'ancien compte).
  void oublier() {
    _appareil = null;
    _renouvellement?.cancel();
    _renouvellement = null;
  }

  /// À la déconnexion : cet appareil ne reçoit plus les notifications de ce compte.
  Future<void> debrancher() async {
    final id = _appareil;
    _appareil = null;
    await _renouvellement?.cancel();
    _renouvellement = null;
    if (id == null) return;
    try {
      await ClientService.instance.jetonNotifications(appareilId: id, jeton: null);
      await FirebaseMessaging.instance.deleteToken();
    } catch (e) {
      debugPrint('Jeton de notification non retiré : $e');
    }
  }
}
