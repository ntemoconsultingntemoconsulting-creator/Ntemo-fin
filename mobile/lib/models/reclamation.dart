import 'package:cloud_firestore/cloud_firestore.dart';

import '../core/app_icones.dart';
import '../core/app_theme.dart';
import 'package:flutter/material.dart';

/// Réclamations [SUP-02..05] : déposées par le client dans l'application, traitées par le support
/// NTÊMO (portail), parfois escaladées à l'établissement. Le client ne voit que les messages publics.

/// Sujets proposés au client (mêmes codes que le portail et les règles Firestore).
const categoriesReclamation = <(String, String, IconData, Color)>[
  ('OPERATION', 'Dépôt ou retrait', AppIcones.echange, AppColors.blue),
  ('TONTINE_LITIGE', 'Tontine', AppIcones.tontine, Color(0xFF6A3FD0)),
  ('COLLECTE', 'Collecte', AppIcones.collecte, Color(0xFF0E8A6A)),
  ('COMPTE_KYC', 'Compte et identité', AppIcones.identite, Color(0xFF1F6FB2)),
  ('ABONNEMENT', 'Offre et frais', AppIcones.carte, Color(0xFFB26A00)),
  ('SECURITE_FRAUDE', 'Sécurité ou fraude', AppIcones.alerteSecurite, AppColors.rouge),
  ('AUTRE', 'Autre sujet', AppIcones.conseil, Color(0xFF5B6B7F)),
];

(String, String, IconData, Color) categorieReclamation(String code) =>
    categoriesReclamation.firstWhere((c) => c.$1 == code, orElse: () => categoriesReclamation.last);

/// Délai cible de traitement (indicateur du cahier des charges, § 1.3).
const delaiCibleHeures = 48;

/// Pièces jointes : mêmes limites que storage.rules et firestore.rules.
const piecesMax = 3;
const taillePieceMax = 10 * 1024 * 1024;

/// Numéro lisible, donné au client et au support : REC-AAAAMMJJ-XXXX (même calcul que le portail).
String numeroReclamation(DateTime date, String id) {
  final u = date.toUtc();
  final jour = '${u.year.toString().padLeft(4, '0')}${u.month.toString().padLeft(2, '0')}${u.day.toString().padLeft(2, '0')}';
  final code = id.replaceAll(RegExp('[^A-Za-z0-9]'), '');
  return 'REC-$jour-${(code.length > 4 ? code.substring(0, 4) : code).toUpperCase().padRight(4, '0')}';
}

/// Nom de fichier sûr pour le stockage : rang, lettres sans accents, chiffres, point, tiret.
String nomStockage(String nom, int rang) {
  const accents = {'à': 'a', 'â': 'a', 'ä': 'a', 'é': 'e', 'è': 'e', 'ê': 'e', 'ë': 'e', 'î': 'i', 'ï': 'i', 'ô': 'o', 'ö': 'o', 'ù': 'u', 'û': 'u', 'ü': 'u', 'ç': 'c'};
  var propre = nom.split('').map((c) => accents[c.toLowerCase()] ?? c).join();
  propre = propre.replaceAll(RegExp(r'[^A-Za-z0-9._-]+'), '_').replaceAll(RegExp(r'^[._]+'), '');
  if (propre.length > 80) propre = propre.substring(propre.length - 80);
  return '$rang-${propre.isEmpty ? 'fichier' : propre}';
}

/// Où en est la réclamation, vu du client.
enum EtapeReclamation { envoyee, enCours, terminee }

class Reclamation {
  final String id;
  final String numero;
  final String categorie;
  final String objet;
  final String description;
  final String statut;
  final String? referenceOperation;
  final String? tontineId;
  final String? resolution;
  final DateTime? creeLe;
  final DateTime? majLe;
  final DateTime? resolueLe;

  const Reclamation({
    required this.id,
    required this.numero,
    required this.categorie,
    required this.objet,
    required this.description,
    required this.statut,
    this.referenceOperation,
    this.tontineId,
    this.resolution,
    this.creeLe,
    this.majLe,
    this.resolueLe,
  });

  factory Reclamation.depuis(String id, Map<String, dynamic> x) => Reclamation(
        id: id,
        numero: x['numero'] as String? ?? '',
        categorie: x['categorie'] as String? ?? 'AUTRE',
        objet: x['objet'] as String? ?? '',
        description: x['description'] as String? ?? '',
        statut: x['statut'] as String? ?? 'OUVERTE',
        referenceOperation: x['reference_operation'] as String?,
        tontineId: x['tontine_id'] as String?,
        resolution: x['resolution'] as String?,
        creeLe: _date(x['created_at']),
        majLe: _date(x['updated_at']),
        resolueLe: _date(x['resolue_le']),
      );

  /// Réclamation terminée (résolue, non retenue ou clôturée).
  bool get terminee => const ['RESOLUE', 'REJETEE', 'CLOTUREE'].contains(statut);

  /// Le client peut encore écrire dans le fil (les règles refusent après la clôture).
  bool get ouverteAuxMessages => statut != 'CLOTUREE';

  /// Le support attend une réponse du client.
  bool get attendClient => statut == 'ATTENTE_CLIENT';

  EtapeReclamation get etape => switch (statut) {
        'OUVERTE' => EtapeReclamation.envoyee,
        'RESOLUE' || 'REJETEE' || 'CLOTUREE' => EtapeReclamation.terminee,
        _ => EtapeReclamation.enCours,
      };

  /// Libellé et couleur du statut, dans les mots du client. L'escalade reste une affaire interne :
  /// le client sait seulement que son établissement vérifie.
  (String, Color) get apparenceStatut => switch (statut) {
        'OUVERTE' => ('Envoyée', AppColors.blue),
        'EN_COURS' => ('En cours de traitement', AppColors.blue),
        'ATTENTE_CLIENT' => ('Votre réponse est attendue', const Color(0xFFB54708)),
        'ESCALADEE_EMF' => ('Vérification par votre établissement', AppColors.blue),
        'RESOLUE' => ('Résolue', AppColors.green),
        'REJETEE' => ('Non retenue', AppColors.rouge),
        'CLOTUREE' => ('Clôturée', AppColors.muted),
        _ => (statut, AppColors.muted),
      };

  /// Échéance du délai cible, à partir de l'enregistrement.
  DateTime? get echeance => creeLe?.add(const Duration(hours: delaiCibleHeures));
}

class PieceJointe {
  final String nom;
  final String chemin;
  final String type;
  final int taille;
  const PieceJointe({required this.nom, required this.chemin, required this.type, required this.taille});

  factory PieceJointe.depuis(Map<String, dynamic> x) => PieceJointe(
        nom: x['nom'] as String? ?? 'Fichier',
        chemin: x['chemin'] as String? ?? '',
        type: x['type'] as String? ?? '',
        taille: (x['taille'] as num?)?.toInt() ?? 0,
      );

  Map<String, dynamic> get donnees => {'nom': nom, 'chemin': chemin, 'type': type, 'taille': taille};

  bool get image => type.startsWith('image/');
}

class MessageReclamation {
  final String id;
  /// CLIENT, SUPPORT ou EMF.
  final String auteurType;
  final String auteurNom;
  final String contenu;
  /// Changement d'état inscrit au fil (CREATION, RESOUDRE…), null pour un message.
  final String? evenement;
  final DateTime? creeLe;
  final List<PieceJointe> pieces;

  const MessageReclamation({
    required this.id,
    required this.auteurType,
    required this.auteurNom,
    required this.contenu,
    this.evenement,
    this.creeLe,
    this.pieces = const [],
  });

  factory MessageReclamation.depuis(String id, Map<String, dynamic> x) => MessageReclamation(
        id: id,
        auteurType: x['auteur_type'] as String? ?? 'SUPPORT',
        auteurNom: x['auteur_nom'] as String? ?? '',
        contenu: x['contenu'] as String? ?? '',
        evenement: x['evenement'] as String?,
        creeLe: _date(x['cree_le']),
        pieces: [for (final p in (x['pieces'] as List?) ?? const []) if (p is Map) PieceJointe.depuis(Map<String, dynamic>.from(p))],
      );

  bool get duClient => auteurType == 'CLIENT';
}

/// Fichier choisi par le client, pas encore envoyé.
class FichierAJoindre {
  final String nom;
  final String type;
  final List<int> octets;
  const FichierAJoindre({required this.nom, required this.type, required this.octets});
}

/// Problème bloquant pour des fichiers à joindre, ou null si tout peut partir.
String? controlerPieces(List<FichierAJoindre> fichiers) {
  if (fichiers.length > piecesMax) return '$piecesMax pièces jointes au plus par message.';
  for (final f in fichiers) {
    if (!const ['image/jpeg', 'image/png', 'image/webp', 'image/heic', 'application/pdf'].contains(f.type)) {
      return '« ${f.nom} » : seules les photos et les PDF sont acceptés.';
    }
    if (f.octets.isEmpty) return '« ${f.nom} » est vide.';
    if (f.octets.length >= taillePieceMax) return '« ${f.nom} » dépasse 10 Mo.';
  }
  return null;
}

DateTime? _date(Object? v) => v is Timestamp ? v.toDate() : v is DateTime ? v : null;
