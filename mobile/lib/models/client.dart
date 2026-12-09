import 'package:cloud_firestore/cloud_firestore.dart';

/// Fiche du client (utilisateurs/{uid}), écrite par le serveur et par l'EMF, lue par l'application.
class FicheClient {
  final String uid;
  final String emfId;
  final String nom;
  final String prenoms;
  final String telephone;
  final int niveauKyc;
  final String statut;
  final String? numeroCompte;

  /// Inscrit avec Google (sinon : numéro et mot de passe).
  final bool google;

  /// Numéro confirmé par l'EMF avec le client (les fiches d'avant 2026-12, vérifiées par SMS, le sont).
  final bool telephoneConfirme;

  /// Identité déjà connue (AAAA-MM-JJ pour la date) : elle pré-remplit le dossier d'identité.
  final String? dateNaissance;
  final String? sexe;
  final String? ville;
  final String? quartier;
  final String? profession;

  const FicheClient({
    required this.uid,
    required this.emfId,
    required this.nom,
    required this.prenoms,
    required this.telephone,
    required this.niveauKyc,
    required this.statut,
    this.numeroCompte,
    this.google = false,
    this.telephoneConfirme = true,
    this.dateNaissance,
    this.sexe,
    this.ville,
    this.quartier,
    this.profession,
  });

  factory FicheClient.depuis(DocumentSnapshot<Map<String, dynamic>> d) {
    final x = d.data() ?? const {};
    final compte = x['compte_epargne'];
    return FicheClient(
      uid: d.id,
      emfId: x['emf_id'] as String? ?? '',
      nom: x['nom'] as String? ?? '',
      prenoms: x['prenoms'] as String? ?? '',
      telephone: x['telephone'] as String? ?? '',
      niveauKyc: (x['niveau_kyc'] as num?)?.toInt() ?? 0,
      statut: x['statut'] as String? ?? '',
      numeroCompte: compte is Map ? compte['numero'] as String? : null,
      google: x['fournisseur_connexion'] == 'GOOGLE',
      telephoneConfirme: x['telephone_confirme'] as bool? ?? true,
      dateNaissance: x['date_naissance'] as String?,
      sexe: x['sexe'] as String?,
      ville: x['ville'] as String?,
      quartier: x['quartier'] as String?,
      profession: x['profession'] as String?,
    );
  }

  /// Établissement et identité complète déjà donnés (sinon : à fournir avec le dossier d'identité).
  bool get identiteComplete => emfId.isNotEmpty && nom.isNotEmpty && (ville ?? '').isNotEmpty;

  bool get bloque => const ['BLOQUE', 'SUSPENDU', 'CLOTURE'].contains(statut);
}

/// Dossier KYC (dossiers_kyc/{id}) : déposé par le client, examiné par l'EMF.
class DossierKyc {
  final String id;
  final int niveauDemande;
  final String statut; // SOUMIS, VALIDE, REFUSE, A_COMPLETER
  final String? motif;
  final DateTime? soumisLe;

  const DossierKyc({required this.id, required this.niveauDemande, required this.statut, this.motif, this.soumisLe});

  factory DossierKyc.depuis(DocumentSnapshot<Map<String, dynamic>> d) {
    final x = d.data() ?? const {};
    final soumis = x['soumis_le'];
    return DossierKyc(
      id: d.id,
      niveauDemande: (x['niveau_demande'] as num?)?.toInt() ?? 2,
      statut: x['statut'] as String? ?? '',
      motif: x['motif'] as String?,
      soumisLe: soumis is Timestamp ? soumis.toDate() : null,
    );
  }

  bool get enExamen => statut == 'SOUMIS';
}

/// EMF ouvert aux inscriptions (informations publiques renvoyées par le serveur).
class EmfPublic {
  final String id;
  final String sigle;
  final String raisonSociale;
  final String? ville;

  const EmfPublic({required this.id, required this.sigle, required this.raisonSociale, this.ville});

  factory EmfPublic.depuis(Map<String, dynamic> x) => EmfPublic(
        id: x['id'] as String,
        sigle: x['sigle'] as String? ?? x['id'] as String,
        raisonSociale: x['raison_sociale'] as String? ?? '',
        ville: x['ville'] as String?,
      );
}

/// Version publiée d'un document légal (CGU, politique de confidentialité…).
class DocumentLegal {
  final String id;
  final String type;
  final String version;
  final String titre;
  final String contenu;

  const DocumentLegal({required this.id, required this.type, required this.version, required this.titre, required this.contenu});

  factory DocumentLegal.depuis(DocumentSnapshot<Map<String, dynamic>> d) {
    final x = d.data() ?? const {};
    return DocumentLegal(
      id: d.id,
      type: x['type'] as String? ?? '',
      version: x['version'] as String? ?? '',
      titre: x['titre'] as String? ?? '',
      contenu: x['contenu'] as String? ?? '',
    );
  }
}
