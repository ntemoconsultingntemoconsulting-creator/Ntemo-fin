import 'dart:async';
import 'dart:io' show SocketException;
import 'dart:math';

import 'package:cloud_firestore/cloud_firestore.dart';
import 'package:cloud_functions/cloud_functions.dart';
import 'package:firebase_auth/firebase_auth.dart';
import 'package:firebase_storage/firebase_storage.dart';
import 'package:flutter/foundation.dart';
import 'package:google_sign_in/google_sign_in.dart';

import '../models/argent.dart';
import '../models/client.dart';
import '../models/collecte.dart';
import '../models/notification.dart';
import '../models/offre.dart';
import '../models/releve.dart';
import '../models/securite.dart';
import '../models/tontine.dart';
import 'environnement.dart';
import 'hors_ligne.dart';
import 'regles.dart';
import 'securite_locale.dart';

/// Erreur à montrer telle quelle au client.
class ErreurApp implements Exception {
  final String message;

  /// Raison donnée par le serveur (ex. PIN_ERRONE, PIN_BLOQUE, APPAREIL_DECONNECTE).
  final String? raison;

  /// Tout ce qui empêche l'action, quand le serveur en donne la liste (suppression du compte).
  final List<String> obstacles;
  const ErreurApp(this.message, {this.raison, this.obstacles = const []});
  @override
  String toString() => message;
}

/// Tous les échanges de l'application avec NTÊMO. Le client n'écrit jamais directement dans
/// Firestore : il passe par les fonctions du serveur, qui contrôlent et journalisent.
class ClientService {
  ClientService._();
  static final instance = ClientService._();

  /// Pour remplacer les appels au serveur dans les tests.
  @visibleForTesting
  ClientService.pourTests();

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
      final details = e.details;
      final raison = details is Map ? details['raison'] as String? : null;
      if (raison == 'PIN_BLOQUE') surCompteBloque?.call();
      if (raison == 'APPAREIL_DECONNECTE') {
        // Déconnecté à distance depuis un autre appareil : retour à l'écran de connexion.
        await FirebaseAuth.instance.signOut();
      }
      final obstacles = details is Map && details['obstacles'] is List ? [for (final o in details['obstacles'] as List) '$o'] : const <String>[];
      if (raison == null && (e.code == 'unavailable' || e.code == 'deadline-exceeded')) {
        throw const ErreurApp(messageHorsLigne, raison: raisonHorsLigne);
      }
      throw ErreurApp(_messageServeur(e), raison: raison, obstacles: obstacles);
    } on FirebaseException catch (e) {
      if (e.code == 'network-request-failed') throw const ErreurApp(messageHorsLigne, raison: raisonHorsLigne);
      rethrow;
    } on SocketException {
      throw const ErreurApp(messageHorsLigne, raison: raisonHorsLigne);
    } on TimeoutException {
      throw const ErreurApp(messageHorsLigne, raison: raisonHorsLigne);
    }
  }

  /// Raison des erreurs réseau : le serveur n'a pas pu être joint.
  static const raisonHorsLigne = 'HORS_LIGNE';
  static const messageHorsLigne = 'Pas de connexion Internet : réessayez quand vous serez connecté.';

  /// Lecture gardée pour la consultation hors ligne : la réponse du serveur est gardée (chiffrée)
  /// au nom du client ; sans réseau, la dernière réponse gardée est rendue à la place.
  Future<Map<String, dynamic>> _lireGarde(String cle, String nom, [Map<String, dynamic>? donnees]) async {
    final uid = FirebaseAuth.instance.currentUser?.uid;
    try {
      final r = await _appeler(nom, donnees);
      HorsLigne.instance.enLigne();
      if (uid != null) unawaited(CacheHorsLigne.instance.garder(uid, cle, r).catchError((_) {}));
      return r;
    } on ErreurApp catch (e) {
      if (e.raison != raisonHorsLigne || uid == null) rethrow;
      final garde = await CacheHorsLigne.instance.lire(uid, cle).catchError((_) => null);
      if (garde == null) rethrow;
      HorsLigne.instance.depuis(garde.le);
      return garde.donnees;
    }
  }

  /// Appelé quand le serveur signale le compte bloqué (5 codes PIN erronés) : la session
  /// affiche alors l'écran de blocage.
  void Function()? surCompteBloque;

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

  /// Les 50 dernières notifications du client, des plus récentes aux plus anciennes [NOT-01].
  Stream<List<NotificationClient>> notifications(String uid) => _db
      .collection('utilisateurs/$uid/notifications')
      .orderBy('cree_le', descending: true)
      .limit(50)
      .snapshots()
      .map((s) => [for (final d in s.docs) NotificationClient.depuis(d.id, d.data())]);

  /// Marque des notifications comme lues (toutes si [ids] est null).
  Future<void> notificationsLues([List<String>? ids]) => _appeler('clientNotificationsLues', {'ids': ?ids});

  /// Jeton de notification push de cet appareil (null : ne plus rien recevoir ici).
  Future<void> jetonNotifications({required String appareilId, required String? jeton}) =>
      _appeler('clientJetonNotifications', {'appareil_id': appareilId, 'jeton': jeton});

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

  /// Offres d'abonnement actives pour les particuliers, dans l'ordre, et le taux de TVA en vigueur.
  Future<(List<OffreAbonnement>, double)> offresAbonnement() async {
    try {
      final s = await _db.collection('offres').where('actif', isEqualTo: true).get();
      final offres = [for (final d in s.docs) OffreAbonnement.depuis(d.id, d.data())].where((o) => o.cible == 'PARTICULIER').toList()
        ..sort((a, b) => a.ordre.compareTo(b.ordre));
      var tva = tauxTvaParDefaut;
      try {
        final f = await _db.doc('parametres_plateforme/fiscalite').get();
        tva = (f.data()?['taux_tva'] as num?)?.toDouble() ?? tva;
      } on FirebaseException {
        // Taux par défaut si le paramètre n'est pas lisible.
      }
      return (offres, tva);
    } on FirebaseException catch (e) {
      throw ErreurApp(e.code == 'unavailable' ? 'Pas de connexion Internet.' : 'Les offres ne peuvent pas être chargées. Réessayez.');
    }
  }

  // ---------- Connexion : numéro + mot de passe, ou Google (plus de code SMS) ----------

  /// Le serveur vérifie le mot de passe et remet un jeton de connexion Firebase.
  Future<void> _ouvrirSession(Map<String, dynamic> r) async {
    try {
      await FirebaseAuth.instance.signInWithCustomToken(r['jeton'] as String);
    } on FirebaseAuthException catch (e) {
      throw ErreurApp(e.code == 'network-request-failed' ? 'Pas de connexion Internet.' : 'Connexion impossible (${e.code}). Réessayez.');
    }
  }

  /// Connexion par numéro et mot de passe ; [turnstile] : jeton « je ne suis pas un robot ».
  Future<void> connexion({required String telephone, required String motDePasse, required String turnstile}) async =>
      _ouvrirSession(await _appeler('clientConnexion', {'telephone': telephone, 'mot_de_passe': motDePasse, 'turnstile': turnstile}));

  /// Création du compte (numéro, mot de passe, identité, conditions acceptées), puis connexion.
  Future<void> creerCompte(Map<String, dynamic> formulaire) async => _ouvrirSession(await _appeler('clientCreerCompte', formulaire));

  /// Mot de passe oublié : identité, nouveau mot de passe, puis connexion.
  Future<void> reinitialiserMotDePasse({
    required String telephone,
    required DateTime naissance,
    String? numeroPiece,
    required String nouveau,
    required String turnstile,
  }) async =>
      _ouvrirSession(await _appeler('clientReinitialiserMotDePasse', {
        'telephone': telephone,
        'date_naissance': jourIso(naissance),
        'numero_piece': numeroPiece,
        'nouveau': nouveau,
        'turnstile': turnstile,
      }));

  Future<void> changerMotDePasse({required String ancien, required String nouveau}) => _appeler('clientChangerMotDePasse', {'ancien': ancien, 'nouveau': nouveau});

  /// Identifiant OAuth « Web » du projet, exigé par Android pour obtenir le jeton Google :
  /// `--dart-define=GOOGLE_CLIENT_ID_SERVEUR=…apps.googleusercontent.com`.
  static const _clientIdServeur = String.fromEnvironment('GOOGLE_CLIENT_ID_SERVEUR');
  bool _googlePret = false;

  /// Connexion avec un compte Google. Renvoie false si le client a fermé la fenêtre de Google.
  Future<bool> connexionGoogle() async {
    try {
      if (kIsWeb) {
        await FirebaseAuth.instance.signInWithPopup(GoogleAuthProvider());
        return true;
      }
      final google = GoogleSignIn.instance;
      if (!_googlePret) {
        await google.initialize(serverClientId: _clientIdServeur.isEmpty ? null : _clientIdServeur);
        _googlePret = true;
      }
      final compte = await google.authenticate();
      final idToken = compte.authentication.idToken;
      if (idToken == null) throw const ErreurApp('Google n’a pas transmis votre identité. Réessayez.');
      await FirebaseAuth.instance.signInWithCredential(GoogleAuthProvider.credential(idToken: idToken));
      return true;
    } on GoogleSignInException catch (e) {
      if (e.code == GoogleSignInExceptionCode.canceled) return false;
      throw ErreurApp('Connexion Google impossible (${e.code.name}). Réessayez.');
    } on FirebaseAuthException catch (e) {
      if (e.code == 'popup-closed-by-user' || e.code == 'cancelled-popup-request') return false;
      throw ErreurApp(switch (e.code) {
        'network-request-failed' => 'Pas de connexion Internet.',
        'account-exists-with-different-credential' => 'Ce compte Google est déjà lié autrement. Contactez le support.',
        _ => 'Connexion Google impossible (${e.code}). Réessayez.',
      });
    }
  }

  // ---------- Actions (Cloud Functions) ----------

  Future<List<EmfPublic>> emfDisponibles() async {
    final r = await _appeler('clientEmfDisponibles');
    return (r['emf'] as List).map((x) => EmfPublic.depuis(Map<String, dynamic>.from(x as Map))).toList();
  }

  /// Inscription d'un client connecté avec Google (numéro, identité, conditions, jeton anti-robot).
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

  Future<CompteClient> compte() async => CompteClient.depuis(await _lireGarde('compte', 'clientCompte'));

  /// Relevés de compte [CPT-08] : mois proposés et droit de l'offre, puis le relevé d'un mois.
  Future<RelevesDisponibles> relevesDisponibles() async => RelevesDisponibles.depuis(await _lireGarde('releves', 'clientRelevesDisponibles'));
  Future<ReleveCompte> releve(String periode) async => ReleveCompte.depuis(await _lireGarde('releve_$periode', 'clientReleve', {'periode': periode}));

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
  Future<Map<String, dynamic>> retirer({required String reference, required int montant, required PreuvePin preuve}) =>
      _appeler('clientRetirer', {'reference': reference, 'montant': montant, ...preuve.donnees});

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

  /// [preuve] : code PIN, exigé pour verser dans le coffre partagé d'un proche [COF-05].
  Future<void> alimenterCoffre({required String reference, required String coffreId, required int montant, PreuvePin? preuve}) =>
      _appeler('clientAlimenterCoffre', {'reference': reference, 'coffre_id': coffreId, 'montant': montant, ...?preuve?.donnees});

  /// Retrait vers l'épargne : `statut` REUSSIE (immédiat) ou EN_DELAI (déblocage anticipé en attente).
  Future<Map<String, dynamic>> retirerCoffre({required String reference, required String coffreId, required int montant, required PreuvePin preuve}) =>
      _appeler('clientRetirerCoffre', {'reference': reference, 'coffre_id': coffreId, 'montant': montant, ...preuve.donnees});

  Future<void> annulerDeblocage(String coffreId) => _appeler('clientAnnulerDeblocage', {'coffre_id': coffreId});

  Future<void> cloturerCoffre(String coffreId) => _appeler('clientCloturerCoffre', {'coffre_id': coffreId});

  // ---------- Coffres partagés [COF-05] ----------
  /// Ouvre le partage d'un coffre (ou renouvelle son code) ; renvoie le code à donner.
  Future<String> partagerCoffre(String coffreId, {bool renouveler = false}) async =>
      (await _appeler('clientPartagerCoffre', {'coffre_id': coffreId, 'renouveler': renouveler}))['code'] as String;

  Future<void> arreterPartageCoffre(String coffreId) => _appeler('clientArreterPartageCoffre', {'coffre_id': coffreId});

  Future<ApercuCoffrePartage> apercuCoffrePartage(String code) async =>
      ApercuCoffrePartage.depuis(await _appeler('clientApercuCoffrePartage', {'code': code}));

  /// Rejoint un coffre partagé ; renvoie son identifiant.
  Future<String> rejoindreCoffre(String code) async => (await _appeler('clientRejoindreCoffre', {'code': code}))['coffre_id'] as String;

  Future<void> quitterCoffre(String coffreId) => _appeler('clientQuitterCoffre', {'coffre_id': coffreId});

  Future<void> retirerParticipantCoffre(String coffreId, String participantUid) =>
      _appeler('clientRetirerParticipantCoffre', {'coffre_id': coffreId, 'participant_uid': participantUid});

  /// Programme, modifie ou réactive le versement de l'épargne vers un coffre (code PIN exigé) [COF-02].
  Future<void> programmerVersement({required String coffreId, required int montant, required bool hebdomadaire, required int jour, required PreuvePin preuve}) =>
      _appeler('clientProgrammerVersement', {
        'coffre_id': coffreId,
        'montant': montant,
        'frequence': hebdomadaire ? 'HEBDOMADAIRE' : 'MENSUEL',
        'jour': jour,
        ...preuve.donnees,
      });

  Future<void> arreterVersement(String coffreId) => _appeler('clientArreterVersement', {'coffre_id': coffreId});

  // ---------- Tontines ----------

  Future<TontinesClient> tontines() async => TontinesClient.depuis(await _lireGarde('tontines', 'clientTontines'));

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

  /// Invite une personne par son numéro (saisi librement : « 06 123 45 67 », « +242… »).
  Future<Tontine> inviterTontine({required String tontineId, required String telephone}) =>
      _tontine('clientInviterTontine', {'tontine_id': tontineId, 'telephone': telephone});

  Future<Tontine> annulerInvitation({required String tontineId, required String telephone}) =>
      _tontine('clientAnnulerInvitation', {'tontine_id': tontineId, 'telephone': telephone});

  /// Réponse à une invitation : accepter (règlement lu) renvoie la tontine rejointe ; refuser, rien.
  Future<Tontine?> repondreInvitation({required String tontineId, required bool accepter}) async {
    final r = await _appeler('clientRepondreInvitation', {'tontine_id': tontineId, 'accepter': accepter, 'accepte_reglement': accepter});
    return accepter ? Tontine.depuis(r) : null;
  }

  Future<Tontine> deciderMembre({required String tontineId, required String uid, required bool accepter}) =>
      _tontine('clientDeciderMembre', {'tontine_id': tontineId, 'uid': uid, 'accepter': accepter});

  Future<Tontine> verserGarantie(String tontineId, PreuvePin preuve) =>
      _tontine('clientVerserGarantie', {'tontine_id': tontineId, ...preuve.donnees});

  Future<Tontine> demarrerTontine({required String tontineId, required DateTime dateDebut}) =>
      _tontine('clientDemarrerTontine', {'tontine_id': tontineId, 'date_debut': jourIso(dateDebut)});

  Future<Tontine> cotiser(String tontineId, PreuvePin preuve) => _tontine('clientCotiser', {'tontine_id': tontineId, ...preuve.donnees});

  /// Active (avec le PIN : accord pour débiter l'épargne à chaque tour) ou coupe (sans PIN) le
  /// prélèvement automatique des cotisations.
  Future<Tontine> prelevementAuto({required String tontineId, required bool actif, PreuvePin? preuve}) =>
      _tontine('clientPrelevementAuto', {'tontine_id': tontineId, 'actif': actif, ...?preuve?.donnees});

  /// Décision du créateur sur un membre qui cumule les retards : l'exclure ou le garder.
  Future<Tontine> deciderRetards({required String tontineId, required String uid, required bool exclure}) =>
      _tontine(exclure ? 'clientExclureMembre' : 'clientGarderMembre', {'tontine_id': tontineId, 'membre_uid': uid});

  Future<void> quitterTontine(String tontineId) => _appeler('clientQuitterTontine', {'tontine_id': tontineId});

  // ---------- Collectes ----------

  Future<List<Collecte>> collectes() async =>
      ((await _lireGarde('collectes', 'clientCollectes'))['collectes'] as List).map((c) => Collecte.depuis(Map<String, dynamic>.from(c as Map))).toList();

  Future<Collecte> _collecte(String nom, Map<String, dynamic> donnees) async => Collecte.depuis(await _appeler(nom, donnees));

  Future<Collecte> creerCollecte({
    required String reference,
    required String titre,
    String? description,
    required String categorie,
    int? objectif,
    DateTime? dateCloture,
    required bool afficherMontants,
    required String validateurTelephone,
  }) =>
      _collecte('clientCreerCollecte', {
        'reference': reference,
        'titre': titre,
        'description': description,
        'categorie': categorie,
        'montant_objectif': objectif,
        'date_cloture': dateCloture == null ? null : jourIso(dateCloture),
        'afficher_montants': afficherMontants,
        'validateur_telephone': validateurTelephone,
      });

  Future<ApercuCollecte> apercuCollecte(String code) async => ApercuCollecte.depuis(await _appeler('clientApercuCollecte', {'code': code}));

  /// Contribution depuis l'épargne : avec le [code] (première fois) ou depuis la collecte ([collecteId]).
  Future<Collecte> contribuer({required String reference, String? code, String? collecteId, required int montant, required bool anonyme, required PreuvePin preuve}) =>
      _collecte('clientContribuer', {
        'reference': reference,
        'code': ?code,
        'collecte_id': ?collecteId,
        'montant': montant,
        'anonyme': anonyme,
        ...preuve.donnees,
      });

  Future<Collecte> demanderRetraitCollecte({required String collecteId, required String reference, required int montant, required String motif, required PreuvePin preuve}) =>
      _collecte('clientDemanderRetrait', {'collecte_id': collecteId, 'reference': reference, 'montant': montant, 'motif': motif, ...preuve.donnees});

  Future<Collecte> approuverRetrait({required String collecteId, required String retraitId, required PreuvePin preuve}) =>
      _collecte('clientDeciderRetrait', {'collecte_id': collecteId, 'retrait_id': retraitId, 'approuver': true, ...preuve.donnees});

  Future<Collecte> refuserRetrait({required String collecteId, required String retraitId, required String motif}) =>
      _collecte('clientDeciderRetrait', {'collecte_id': collecteId, 'retrait_id': retraitId, 'approuver': false, 'motif': motif});

  Future<Collecte> cloturerCollecte(String collecteId) => _collecte('clientCloturerCollecte', {'collecte_id': collecteId});

  // ---------- Sécurité du compte : PIN, empreinte, appareils ----------

  Future<EtatSecurite> enregistrerAppareil({required String appareilId, required String nom, required String plateforme}) async =>
      EtatSecurite.depuis(await _appeler('clientEnregistrerAppareil', {'appareil_id': appareilId, 'nom': nom, 'plateforme': plateforme}));

  Future<EtatSecurite> definirPin({required String appareilId, required String pin}) async =>
      EtatSecurite.depuis(await _appeler('clientDefinirPin', {'appareil_id': appareilId, 'pin': pin}));

  Future<void> deverrouiller({required String appareilId, String? pin, String? cleBiometrie}) => _appeler('clientDeverrouiller', {
        'appareil_id': appareilId,
        'pin': ?pin,
        'cle_biometrie': ?cleBiometrie,
      });

  Future<EtatSecurite> changerPin({required String appareilId, required String ancien, required String nouveau}) async =>
      EtatSecurite.depuis(await _appeler('clientChangerPin', {'appareil_id': appareilId, 'ancien': ancien, 'nouveau': nouveau}));

  Future<EtatSecurite> reinitialiserPin({required String appareilId, required String nouveau, required DateTime naissance, String? numeroPiece}) async =>
      EtatSecurite.depuis(await _appeler('clientReinitialiserPin', {
        'appareil_id': appareilId,
        'nouveau': nouveau,
        'date_naissance': jourIso(naissance),
        'numero_piece': numeroPiece,
      }));

  /// Renvoie la clé que l'appareil gardera et présentera à la place du PIN.
  Future<String> activerBiometrie({required String appareilId, required String pin}) async =>
      (await _appeler('clientActiverBiometrie', {'appareil_id': appareilId, 'pin': pin}))['cle_biometrie'] as String;

  Future<void> desactiverBiometrie(String appareilId) => _appeler('clientDesactiverBiometrie', {'appareil_id': appareilId});

  Future<SecuriteCompte> securite(String appareilId) async => SecuriteCompte.depuis(await _appeler('clientSecurite', {'appareil_id': appareilId}));

  Future<void> deconnecterAppareil({required String appareilId, required String cible}) =>
      _appeler('clientDeconnecterAppareil', {'appareil_id': appareilId, 'cible': cible});

  /// Suppression du compte par le client (code PIN et mot « SUPPRIMER »). Le serveur refuse tant
  /// qu'il reste de l'argent ou un engagement (tontine, collecte) : [ErreurApp.obstacles] les liste.
  /// Une fois supprimé, plus rien n'est à retirer côté serveur : on oublie l'appareil et on sort.
  Future<void> supprimerCompte({required PreuvePin preuve, required String confirmation}) async {
    await _appeler('clientSupprimerCompte', {...preuve.donnees, 'confirmation': confirmation});
    avantDeconnexion = null;
    await SecuriteLocale.instance.garderCleBiometrie(null).catchError((_) {});
    await SecuriteLocale.instance.marquerPinOublie(false).catchError((_) {});
    await deconnecter();
  }

  /// Appelé avant la déconnexion (retrait du jeton de notification de cet appareil).
  Future<void> Function()? avantDeconnexion;

  Future<void> deconnecter() async {
    final avant = avantDeconnexion;
    avantDeconnexion = null;
    if (avant != null) await avant().timeout(const Duration(seconds: 5), onTimeout: () {});
    // Compte Google : on oublie aussi le compte choisi, pour pouvoir en choisir un autre.
    if (!kIsWeb && _googlePret) await GoogleSignIn.instance.signOut().catchError((_) {});
    // Les données gardées pour la consultation hors ligne partent avec la session.
    final uid = FirebaseAuth.instance.currentUser?.uid;
    if (uid != null) await CacheHorsLigne.instance.effacer(uid).catchError((_) {});
    HorsLigne.instance.enLigne();
    await FirebaseAuth.instance.signOut();
  }
}
