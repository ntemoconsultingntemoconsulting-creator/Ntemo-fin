import 'dart:math';
import 'dart:typed_data';

import 'package:cloud_firestore/cloud_firestore.dart';
import 'package:cloud_functions/cloud_functions.dart';
import 'package:firebase_auth/firebase_auth.dart';
import 'package:firebase_storage/firebase_storage.dart';

import '../models/argent.dart';
import '../models/client.dart';
import '../models/tontine.dart';
import 'environnement.dart';
import 'regles.dart';

/// Erreur à montrer telle quelle au client.
class ErreurApp implements Exception {
  final String message;
  const ErreurApp(this.message);
  @override
  String toString() => message;
}

/// Tous les échanges de l'application avec NTÊMO. Le client n'écrit jamais directement dans
/// Firestore : il passe par les fonctions du serveur, qui contrôlent et journalisent.
class ClientService {
  ClientService._();
  static final instance = ClientService._();

  FirebaseFirestore get _db => FirebaseFirestore.instance;
  String get _uid {
    final u = FirebaseAuth.instance.currentUser;
    if (u == null) throw const ErreurApp('Session expirée : reconnectez-vous.');
    return u.uid;
  }

  Future<Map<String, dynamic>> _appeler(String nom, [Map<String, dynamic>? donnees]) async {
    try {
      final r = await fonctions().httpsCallable(nom).call<Map<String, dynamic>>(donnees ?? {});
      return Map<String, dynamic>.from(r.data);
    } on FirebaseFunctionsException catch (e) {
      throw ErreurApp(_messageServeur(e));
    }
  }

  String _messageServeur(FirebaseFunctionsException e) {
    switch (e.code) {
      case 'unavailable':
      case 'deadline-exceeded':
        return 'Connexion impossible. Vérifiez votre accès à Internet puis réessayez.';
      case 'internal':
        return 'Une erreur est survenue. Réessayez dans un instant.';
      default:
        return e.message?.isNotEmpty == true ? e.message! : 'Une erreur est survenue.';
    }
  }

  // ---------- Lecture en direct ----------

  /// Fiche du client connecté ; null tant qu'il n'est pas inscrit.
  Stream<FicheClient?> fiche(String uid) => _db
      .doc('utilisateurs/$uid')
      .snapshots()
      .map((d) => d.exists ? FicheClient.depuis(d) : null);

  /// Dossiers KYC du client, du plus récent au plus ancien.
  Stream<List<DossierKyc>> dossiers(String uid) => _db
      .collection('dossiers_kyc')
      .where('utilisateur_id', isEqualTo: uid)
      .snapshots()
      .map((s) {
        final l = s.docs.map(DossierKyc.depuis).toList();
        l.sort((a, b) => (b.soumisLe ?? DateTime(9999)).compareTo(a.soumisLe ?? DateTime(9999)));
        return l;
      });

  /// Versions publiées des documents à accepter à l'inscription.
  Future<Map<String, DocumentLegal>> documentsInscription() async {
    final s = await _db
        .collection('documents_legaux')
        .where('statut', isEqualTo: 'PUBLIE')
        .where('type', whereIn: ['CGU', 'CONFIDENTIALITE'])
        .get();
    return {for (final d in s.docs.map(DocumentLegal.depuis)) d.type: d};
  }

  // ---------- Actions (Cloud Functions) ----------

  Future<List<EmfPublic>> emfDisponibles() async {
    final r = await _appeler('clientEmfDisponibles');
    return (r['emf'] as List).map((x) => EmfPublic.depuis(Map<String, dynamic>.from(x as Map))).toList();
  }

  Future<void> inscrire(Map<String, dynamic> formulaire) => _appeler('clientInscrire', formulaire);

  /// Identifiant d'un nouveau dossier, choisi avant l'envoi des photos (elles sont rangées sous ce nom).
  String nouveauDossierId() => _db.collection('dossiers_kyc').doc().id;

  /// Envoie une photo dans le dossier, puis renvoie son emplacement.
  /// [nom] : nom du fichier d'origine (son extension donne le format) ; [octets] : la photo.
  Future<String> envoyerPhoto({required String emfId, required String dossierId, required String type, required String nom, required Uint8List octets}) async {
    final mime = typeImage(nom);
    if (mime == null) throw const ErreurApp('Format de photo non accepté (JPEG, PNG, WebP ou HEIC).');
    if (octets.length >= tailleMaxPhoto) throw const ErreurApp('Photo trop lourde (5 Mo maximum). Reprenez-la.');
    final ext = mime.split('/').last;
    final chemin = 'kyc/$emfId/$_uid/$dossierId/${type.toLowerCase()}.$ext';
    try {
      await FirebaseStorage.instance.ref(chemin).putData(octets, SettableMetadata(contentType: mime));
    } on FirebaseException catch (e) {
      throw ErreurApp(e.code == 'unauthorized'
          ? 'Envoi refusé. Cette photo a peut-être déjà été envoyée : recommencez le dossier.'
          : 'Envoi de la photo impossible. Vérifiez votre connexion puis réessayez.');
    }
    return chemin;
  }

  Future<void> soumettreKyc(Map<String, dynamic> dossier) => _appeler('clientSoumettreKyc', dossier);

  // ---------- Argent : solde, historique, dépôts et retraits ----------

  Future<CompteClient> compte() async => CompteClient.depuis(await _appeler('clientCompte'));

  Future<ApercuArgent> apercu({required bool depot, required int montant}) async =>
      ApercuArgent.depuis(await _appeler('clientApercuArgent', {'sens': depot ? 'DEPOT' : 'RETRAIT', 'montant': montant}));

  /// Référence d'une demande : tirée une fois par demande, renvoyée telle quelle si on réessaie,
  /// pour que le serveur ne crée jamais deux opérations (double appui, coupure réseau).
  String nouvelleReference() {
    const lettres = 'abcdefghijklmnopqrstuvwxyz0123456789';
    final r = Random.secure();
    return List.generate(20, (_) => lettres[r.nextInt(lettres.length)]).join();
  }

  /// Dépôt : renvoie l'identifiant de l'opération, en attente de validation sur le téléphone.
  Future<Map<String, dynamic>> deposer({required String reference, required int montant}) =>
      _appeler('clientDeposer', {'reference': reference, 'montant': montant});

  /// Retrait : renvoie l'opération en attente, ou statut EN_VALIDATION au-delà du seuil de l'EMF.
  Future<Map<String, dynamic>> retirer({required String reference, required int montant}) =>
      _appeler('clientRetirer', {'reference': reference, 'montant': montant});

  /// ÉMULATEURS SEULEMENT : joue l'opérateur (validation ou refus sur le téléphone).
  Future<void> simulerOperateur(String operationId, {required bool succes}) =>
      _appeler('simulateurOperateur', {'operation_id': operationId, 'succes': succes});

  // ---------- Coffres ----------

  Future<CoffreClient> creerCoffre({
    required String reference,
    required String nom,
    required String categorie,
    int? objectif,
    DateTime? dateCible,
    required bool bloque,
  }) async =>
      CoffreClient.depuis(await _appeler('clientCreerCoffre', {
        'reference': reference,
        'nom': nom,
        'categorie': categorie,
        'objectif': objectif,
        'date_cible': dateCible == null ? null : jourIso(dateCible),
        'bloque': bloque,
      }));

  Future<void> alimenterCoffre({required String reference, required String coffreId, required int montant}) =>
      _appeler('clientAlimenterCoffre', {'reference': reference, 'coffre_id': coffreId, 'montant': montant});

  /// Retrait vers l'épargne : `statut` REUSSIE (immédiat) ou EN_DELAI (déblocage anticipé en attente).
  Future<Map<String, dynamic>> retirerCoffre({required String reference, required String coffreId, required int montant}) =>
      _appeler('clientRetirerCoffre', {'reference': reference, 'coffre_id': coffreId, 'montant': montant});

  Future<void> annulerDeblocage(String coffreId) => _appeler('clientAnnulerDeblocage', {'coffre_id': coffreId});

  Future<void> cloturerCoffre(String coffreId) => _appeler('clientCloturerCoffre', {'coffre_id': coffreId});

  // ---------- Tontines ----------

  Future<TontinesClient> tontines() async => TontinesClient.depuis(await _appeler('clientTontines'));

  Future<Tontine> _tontine(String nom, Map<String, dynamic> donnees) async => Tontine.depuis(await _appeler(nom, donnees));

  Future<Tontine> creerTontine({
    required String reference,
    required String nom,
    String? description,
    required int cotisation,
    required String frequence,
    required int nbMembres,
    required String modeOrdre,
  }) =>
      _tontine('clientCreerTontine', {
        'reference': reference,
        'nom': nom,
        'description': description,
        'montant_cotisation': cotisation,
        'frequence': frequence,
        'nb_membres': nbMembres,
        'mode_ordre': modeOrdre,
      });

  Future<ApercuTontine> apercuTontine(String code) async => ApercuTontine.depuis(await _appeler('clientApercuTontine', {'code': code}));

  Future<Tontine> rejoindreTontine(String code) => _tontine('clientRejoindreTontine', {'code': code, 'accepte_reglement': true});

  Future<Tontine> deciderMembre({required String tontineId, required String uid, required bool accepter}) =>
      _tontine('clientDeciderMembre', {'tontine_id': tontineId, 'uid': uid, 'accepter': accepter});

  Future<Tontine> verserGarantie(String tontineId) => _tontine('clientVerserGarantie', {'tontine_id': tontineId});

  Future<Tontine> demarrerTontine({required String tontineId, required DateTime dateDebut}) =>
      _tontine('clientDemarrerTontine', {'tontine_id': tontineId, 'date_debut': jourIso(dateDebut)});

  Future<Tontine> cotiser(String tontineId) => _tontine('clientCotiser', {'tontine_id': tontineId});

  Future<void> quitterTontine(String tontineId) => _appeler('clientQuitterTontine', {'tontine_id': tontineId});

  Future<void> deconnecter() => FirebaseAuth.instance.signOut();
}
