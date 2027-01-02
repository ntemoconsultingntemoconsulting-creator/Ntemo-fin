import 'package:cloud_firestore/cloud_firestore.dart';

/// Écran ouvert quand le client touche une notification.
class LienNotification {
  /// TONTINE, INVITATION, COLLECTE, SECURITE, RECLAMATION ou COFFRE.
  final String ecran;
  final String id;
  const LienNotification({required this.ecran, required this.id});

  static LienNotification? depuis(Object? x) {
    if (x is! Map) return null;
    final ecran = x['ecran'];
    final id = x['id'];
    if (ecran is! String) return null;
    // L'écran Sécurité n'a pas d'identifiant ; tontines et collectes en ont un.
    if (ecran == 'SECURITE') return const LienNotification(ecran: 'SECURITE', id: '');
    return id is String && id.isNotEmpty ? LienNotification(ecran: ecran, id: id) : null;
  }
}

/// Notification gardée par le serveur dans utilisateurs/{uid}/notifications.
class NotificationClient {
  final String id;
  final String type;
  final String titre;
  final String corps;
  final LienNotification? lien;
  final bool lue;
  final DateTime? creeLe;

  const NotificationClient({
    required this.id,
    required this.type,
    required this.titre,
    required this.corps,
    this.lien,
    this.lue = false,
    this.creeLe,
  });

  factory NotificationClient.depuis(String id, Map<String, dynamic> x) {
    final cree = x['cree_le'];
    return NotificationClient(
      id: id,
      type: x['type'] as String? ?? '',
      titre: x['titre'] as String? ?? '',
      corps: x['corps'] as String? ?? '',
      lien: LienNotification.depuis(x['lien']),
      lue: x['lue'] == true,
      creeLe: cree is Timestamp ? cree.toDate() : null,
    );
  }

  bool get collecte => type.startsWith('COLLECTE_');
  bool get tontine => type.startsWith('TONTINE_') || type.startsWith('COTISATION_') || type == 'GARANTIE_MOBILISEE' || type == 'CAGNOTTE_VERSEE';
}
