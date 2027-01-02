import 'dart:typed_data';

import 'package:cloud_firestore/cloud_firestore.dart';
import 'package:firebase_auth/firebase_auth.dart';
import 'package:firebase_storage/firebase_storage.dart';

import '../models/client.dart';
import '../models/reclamation.dart';
import 'client_service.dart';

/// Ce que le client écrit pour ouvrir une réclamation.
class NouvelleReclamation {
  final String categorie;
  final String objet;
  final String description;
  final String? referenceOperation;
  final String? tontineId;
  final List<FichierAJoindre> pieces;
  const NouvelleReclamation({
    required this.categorie,
    required this.objet,
    required this.description,
    this.referenceOperation,
    this.tontineId,
    this.pieces = const [],
  });
}

/// Réclamations du client [SUP-02..05].
///
/// Exception assumée à la règle « le client passe par les fonctions du serveur » : ici, l'application
/// écrit directement dans Firestore, dans le cadre étroit des règles écrites pour elle (canal APP,
/// priorité normale, à son nom, pour son établissement ; fil public en ajout seul). C'est le même
/// circuit que le portail du support. Le serveur prévient le client des réponses (onReclamationMessage).
abstract class DepotReclamations {
  /// Remplacé dans les tests.
  static DepotReclamations instance = _DepotFirestore();

  Stream<List<Reclamation>> mesReclamations();
  Stream<List<MessageReclamation>> messages(String reclamationId);

  /// Enregistre la réclamation, puis ses pièces jointes dans un premier message. Rend son identifiant.
  Future<String> creer(NouvelleReclamation r, FicheClient fiche);

  /// Ajoute un message du client au fil, avec ses pièces jointes éventuelles.
  Future<void> repondre(String reclamationId, {required String contenu, required String auteurNom, List<FichierAJoindre> pieces = const []});

  /// Adresse temporaire d'une pièce jointe (accès contrôlé par storage.rules).
  Future<String> lienPiece(String chemin);
}

class _DepotFirestore extends DepotReclamations {
  FirebaseFirestore get _db => FirebaseFirestore.instance;
  String get _uid {
    final u = FirebaseAuth.instance.currentUser;
    if (u == null) throw const ErreurApp('Session expirée : reconnectez-vous.');
    return u.uid;
  }

  @override
  Stream<List<Reclamation>> mesReclamations() => _db
      .collection('reclamations')
      .where('utilisateur_id', isEqualTo: _uid)
      .snapshots()
      .map((s) => [for (final d in s.docs) Reclamation.depuis(d.id, d.data())]
        // Tri ici : pas d'index composé à créer pour le client.
        ..sort((a, b) => (b.majLe ?? b.creeLe ?? DateTime(2100)).compareTo(a.majLe ?? a.creeLe ?? DateTime(2100))));

  @override
  Stream<List<MessageReclamation>> messages(String reclamationId) => _db
      .collection('reclamations/$reclamationId/messages')
      // Les règles ne laissent lire au client que les messages publics : la requête le dit aussi.
      .where('visibilite', isEqualTo: 'PUBLIC')
      .snapshots()
      .map((s) => [for (final d in s.docs) MessageReclamation.depuis(d.id, d.data())]
        ..sort((a, b) => (a.creeLe ?? DateTime(2100)).compareTo(b.creeLe ?? DateTime(2100))));

  @override
  Future<String> creer(NouvelleReclamation r, FicheClient fiche) async {
    final uid = _uid;
    if (fiche.emfId.isEmpty) {
      throw const ErreurApp('Choisissez d’abord votre établissement (Vérification d’identité) : c’est lui qui tient votre compte.');
    }
    final probleme = controlerPieces(r.pieces);
    if (probleme != null) throw ErreurApp(probleme);
    final ref = _db.collection('reclamations').doc();
    final nom = '${fiche.prenoms} ${fiche.nom}'.trim();
    try {
      await ref.set({
        'numero': numeroReclamation(DateTime.now(), ref.id),
        'utilisateur_id': uid,
        'emf_id': fiche.emfId,
        'client_nom': nom.isEmpty ? 'Client' : (nom.length > 120 ? nom.substring(0, 120) : nom),
        'client_telephone': fiche.telephone.isEmpty ? null : fiche.telephone,
        'categorie': r.categorie,
        'priorite': 'NORMALE',
        'objet': r.objet.trim(),
        'description': r.description.trim(),
        'reference_operation': r.referenceOperation,
        if (r.categorie == 'TONTINE_LITIGE' && r.tontineId != null) 'tontine_id': r.tontineId,
        'canal': 'APP',
        'statut': 'OUVERTE',
        'assigne_a': null,
        'assigne_nom': null,
        'escaladee_le': null,
        'motif_escalade': null,
        'reponse_emf': null,
        'resolue_le': null,
        'resolution': null,
        'cree_par': uid,
        'created_at': FieldValue.serverTimestamp(),
        'updated_at': FieldValue.serverTimestamp(),
        'updated_by': uid,
      });
    } on FirebaseException {
      throw const ErreurApp('Réclamation non envoyée. Vérifiez votre connexion puis réessayez.');
    }
    // Les pièces se déposent une fois la réclamation enregistrée (storage.rules la relit).
    if (r.pieces.isNotEmpty) {
      try {
        await repondre(ref.id, contenu: '', auteurNom: nom.isEmpty ? 'Client' : nom, pieces: r.pieces);
      } on ErreurApp {
        throw const ErreurApp('Réclamation envoyée, mais les pièces jointes n’ont pas pu partir. Ajoutez-les depuis la réclamation.');
      }
    }
    return ref.id;
  }

  @override
  Future<void> repondre(String reclamationId, {required String contenu, required String auteurNom, List<FichierAJoindre> pieces = const []}) async {
    final uid = _uid;
    final probleme = controlerPieces(pieces);
    if (probleme != null) throw ErreurApp(probleme);
    final refMessage = _db.collection('reclamations/$reclamationId/messages').doc();
    try {
      final deposees = <Map<String, dynamic>>[];
      for (final (i, f) in pieces.indexed) {
        final chemin = 'reclamations/$reclamationId/${refMessage.id}/${nomStockage(f.nom, i + 1)}';
        await FirebaseStorage.instance.ref(chemin).putData(Uint8List.fromList(f.octets), SettableMetadata(contentType: f.type));
        deposees.add(PieceJointe(nom: f.nom.length > 200 ? f.nom.substring(0, 200) : f.nom, chemin: chemin, type: f.type, taille: f.octets.length).donnees);
      }
      await refMessage.set({
        'auteur_type': 'CLIENT',
        'auteur_id': uid,
        'auteur_nom': auteurNom.length > 120 ? auteurNom.substring(0, 120) : auteurNom,
        'contenu': contenu.trim(),
        'visibilite': 'PUBLIC',
        'evenement': null,
        'cree_le': FieldValue.serverTimestamp(),
        if (deposees.isNotEmpty) 'pieces': deposees,
      });
    } on FirebaseException {
      throw const ErreurApp('Message non envoyé. Vérifiez votre connexion puis réessayez.');
    }
  }

  @override
  Future<String> lienPiece(String chemin) => FirebaseStorage.instance.ref(chemin).getDownloadURL();
}
