import 'dart:async';
import 'dart:convert';
import 'dart:math';

import 'package:cloud_firestore/cloud_firestore.dart';
import 'package:crypto/crypto.dart';
import 'package:firebase_auth/firebase_auth.dart';
import 'package:firebase_storage/firebase_storage.dart';
import 'package:flutter/foundation.dart';
import 'package:image_picker/image_picker.dart';

import '../core/format.dart';
import 'models.dart';

/// Erreur métier dont le message peut être affiché tel quel à l'utilisateur.
class AppException implements Exception {
  final String message;
  const AppException(this.message);
  @override
  String toString() => message;
}

/// Message lisible pour n'importe quelle erreur.
String errorMessage(Object e) {
  if (e is AppException) return e.message;
  if (e is FirebaseException) {
    switch (e.code) {
      case 'permission-denied':
        return 'Action non autorisée.';
      case 'unavailable':
        return 'Service indisponible. Vérifiez votre connexion.';
      case 'not-found':
        return 'Élément introuvable.';
    }
    return e.message ?? 'Une erreur est survenue.';
  }
  return 'Une erreur est survenue.';
}

/// Accès aux données Firestore / Storage de l'utilisateur connecté.
///
/// Note : en l'absence de backend, les mouvements d'argent (dépôts Mobile Money,
/// retraits, cotisations) sont enregistrés directement depuis l'application.
/// En production, ils doivent passer par des Cloud Functions déclenchées par
/// les confirmations des opérateurs.
class Repo {
  Repo._();
  static final instance = Repo._();

  final _db = FirebaseFirestore.instance;

  String get uid {
    final user = FirebaseAuth.instance.currentUser;
    if (user == null) throw const AppException('Session expirée, reconnectez-vous.');
    return user.uid;
  }

  DocumentReference<Json> get _userRef => _db.collection('users').doc(uid);
  CollectionReference<Json> get _vaults => _userRef.collection('vaults');
  CollectionReference<Json> get _transactions => _userRef.collection('transactions');
  CollectionReference<Json> get _devices => _userRef.collection('devices');
  CollectionReference<Json> get _logins => _userRef.collection('logins');
  CollectionReference<Json> get _tontines => _db.collection('tontines');
  CollectionReference<Json> get _campaigns => _db.collection('campaigns');
  DocumentReference<Json> get _agentRef => _db.collection('agents').doc(uid);
  CollectionReference<Json> get _collects => _agentRef.collection('collects');

  Json _tx(String type, int amount, Json extra, {String status = 'completed'}) => {
        'type': type,
        'amount': amount,
        'status': status,
        'createdAt': FieldValue.serverTimestamp(),
        ...extra,
      };

  // ======================================================================
  // Profil, configuration, session
  // ======================================================================

  Stream<AppConfig> watchConfig() => _db
      .collection('config')
      .doc('app')
      .snapshots()
      .map(AppConfig.fromDoc)
      .transform(StreamTransformer.fromHandlers(
        handleError: (_, _, sink) => sink.add(AppConfig.defaults),
      ));

  Stream<AppUser?> watchUser() =>
      _userRef.snapshots().map((d) => d.exists ? AppUser.fromDoc(d) : null);

  Future<void> createProfile({
    required String firstName,
    required String lastName,
    required String phone,
    required String operator,
    required String email,
    required String pin,
  }) async {
    final salt = _newSalt();
    await _userRef.set({
      'firstName': firstName,
      'lastName': lastName,
      'phone': phone,
      'email': email,
      'role': 'client',
      'balance': 0,
      'wallets': [Wallet(operator, phone).toMap()],
      // Téléphone et identité renseignés à l'inscription : niveau 1, étape « Pièce ».
      'kyc': {'level': 1, 'step': 2, 'status': 'none', 'docs': {}},
      'security': {'biometrics': false, 'smsCode': true, 'hideBalances': false},
      'pin': {
        'hash': _hashPin(pin, salt),
        'salt': salt,
        'updatedAt': FieldValue.serverTimestamp(),
        'failures': 0,
      },
      'createdAt': FieldValue.serverTimestamp(),
    });
  }

  /// Crée un profil minimal si le compte existe sans document (compte créé ailleurs).
  /// Transactionnel : ne remplace jamais un profil créé entre-temps (inscription).
  Future<void> ensureProfile() async {
    final user = FirebaseAuth.instance.currentUser;
    if (user == null) return;
    final ref = _userRef;
    await _db.runTransaction((t) async {
      final snap = await t.get(ref);
      if (snap.exists) return;
      final name = (user.displayName ?? '').trim().split(RegExp(r'\s+'));
      t.set(ref, {
        'firstName': name.isNotEmpty && name.first.isNotEmpty
            ? name.first
            : (user.email ?? 'Client').split('@').first,
        'lastName': name.length > 1 ? name.sublist(1).join(' ') : '',
        'phone': user.phoneNumber ?? '',
        'email': user.email ?? '',
        'role': 'client',
        'balance': 0,
        'wallets': [],
        'kyc': {'level': 1, 'step': 2, 'status': 'none', 'docs': {}},
        'security': {'biometrics': false, 'smsCode': true, 'hideBalances': false},
        'createdAt': FieldValue.serverTimestamp(),
      });
    });
  }

  String get _platformLabel {
    if (kIsWeb) return 'Navigateur web';
    return switch (defaultTargetPlatform) {
      TargetPlatform.android => 'Téléphone Android',
      TargetPlatform.iOS => 'iPhone',
      TargetPlatform.macOS => 'Mac',
      TargetPlatform.windows => 'PC Windows',
      TargetPlatform.linux => 'PC Linux',
      TargetPlatform.fuchsia => 'Appareil',
    };
  }

  /// Journalise la connexion et enregistre l'appareil courant comme appareil de confiance.
  Future<void> recordLogin() async {
    final label = _platformLabel;
    final batch = _db.batch()
      ..set(_userRef, {'lastLoginAt': FieldValue.serverTimestamp()}, SetOptions(merge: true))
      ..set(_logins.doc(), {'platform': label, 'at': FieldValue.serverTimestamp()})
      ..set(_devices.doc(label.toLowerCase().replaceAll(' ', '-')), {
        'name': label,
        'lastSeen': FieldValue.serverTimestamp(),
        'trusted': true,
        'blocked': false,
        'current': true,
      }, SetOptions(merge: true));
    await batch.commit();
  }

  Future<void> addWallet(Wallet wallet) =>
      _userRef.update({'wallets': FieldValue.arrayUnion([wallet.toMap()])});

  // ======================================================================
  // Code PIN
  // ======================================================================

  String _newSalt() {
    final rnd = Random.secure();
    return base64Url.encode(List<int>.generate(16, (_) => rnd.nextInt(256)));
  }

  String _hashPin(String pin, String salt) =>
      sha256.convert(utf8.encode('$salt:$pin')).toString();

  bool pinMatches(AppUser user, String pin) =>
      user.hasPin && _hashPin(pin, user.pinSalt!) == user.pinHash;

  static const maxPinFailures = 3;
  static const pinLockDuration = Duration(minutes: 15);

  Future<void> registerPinFailure(AppUser user) {
    final failures = user.pinFailures + 1;
    return _userRef.update({
      'pin.failures': failures >= maxPinFailures ? 0 : failures,
      if (failures >= maxPinFailures)
        'pin.lockedUntil': Timestamp.fromDate(DateTime.now().add(pinLockDuration)),
    });
  }

  Future<void> resetPinFailures() =>
      _userRef.update({'pin.failures': 0, 'pin.lockedUntil': FieldValue.delete()});

  Future<void> setPin(String pin) {
    final salt = _newSalt();
    return _userRef.update({
      'pin.hash': _hashPin(pin, salt),
      'pin.salt': salt,
      'pin.updatedAt': FieldValue.serverTimestamp(),
      'pin.failures': 0,
      'pin.lockedUntil': FieldValue.delete(),
    });
  }

  // ======================================================================
  // Sécurité
  // ======================================================================

  Future<void> setSecurity(String key, bool value) =>
      _userRef.update({'security.$key': value});

  Stream<List<Device>> watchDevices() => _devices
      .snapshots()
      .map((s) => s.docs.map(Device.fromDoc).where((d) => !d.blocked).toList());

  Future<void> trustDevice(String id) => _devices.doc(id).update({'trusted': true});

  Future<void> blockDevice(String id) =>
      _devices.doc(id).update({'blocked': true, 'trusted': false});

  Stream<List<LoginEntry>> watchLogins() => _logins
      .orderBy('at', descending: true)
      .limit(10)
      .snapshots()
      .map((s) => s.docs.map(LoginEntry.fromDoc).toList());

  // ======================================================================
  // Coffres
  // ======================================================================

  Stream<List<Vault>> watchVaults() => _vaults
      .orderBy('createdAt')
      .snapshots()
      .map((s) => s.docs.map(Vault.fromDoc).toList());

  Future<void> createVault({
    required String name,
    required int target,
    required DateTime? unlockDate,
    required bool locked,
    required int colorIndex,
  }) =>
      _vaults.add({
        'name': name,
        'target': target,
        'saved': 0,
        'unlockDate': unlockDate == null ? null : Timestamp.fromDate(unlockDate),
        'locked': locked,
        'colorIndex': colorIndex,
        'createdAt': FieldValue.serverTimestamp(),
      });

  // ======================================================================
  // Épargne (dépôt depuis Mobile Money) et retraits
  // ======================================================================

  /// Dépose [amount] depuis [wallet] vers un coffre ([vault]) ou le solde disponible.
  Future<void> deposit({required int amount, required Wallet wallet, Vault? vault}) {
    final batch = _db.batch();
    if (vault == null) {
      batch.update(_userRef, {'balance': FieldValue.increment(amount)});
    } else {
      batch.update(_vaults.doc(vault.id), {'saved': FieldValue.increment(amount)});
    }
    batch.set(_transactions.doc(), _tx('deposit', amount, {
      'operator': wallet.operator,
      'number': wallet.number,
      'destination': vault?.name ?? 'Solde disponible',
      'vaultId': vault?.id,
    }));
    return batch.commit();
  }

  /// Total des retraits du jour (pour le plafond journalier).
  Future<int> withdrawnToday() async {
    final since = Timestamp.fromDate(startOfDay(DateTime.now()));
    final snap = await _transactions.where('createdAt', isGreaterThanOrEqualTo: since).get();
    return snap.docs
        .where((d) => d.data()['type'] == 'withdrawal' && d.data()['status'] != 'rejected')
        .fold<int>(0, (total, d) => total + ((d.data()['amount'] as num?)?.round() ?? 0));
  }

  /// Retire [amount] du solde disponible ou d'un coffre libre ([vault]).
  /// Au-delà de [emfThreshold], la demande reste en attente de validation EMF
  /// (les fonds sont réservés).
  Future<bool> withdraw({
    required int amount,
    required Wallet wallet,
    Vault? vault,
    required int emfThreshold,
  }) async {
    final needsEmf = amount > emfThreshold;
    await _db.runTransaction((t) async {
      final ref = vault == null ? _userRef : _vaults.doc(vault.id);
      final snap = await t.get(ref);
      final available = ((snap.data()?[vault == null ? 'balance' : 'saved']) as num?)?.round() ?? 0;
      if (amount > available) {
        throw AppException('Solde insuffisant (${fcfa(available)} FCFA disponibles).');
      }
      if (vault != null && !Vault.fromDoc(snap).isFree) {
        throw const AppException('Ce coffre est bloqué jusqu’à sa date de déblocage.');
      }
      t.update(ref, {vault == null ? 'balance' : 'saved': FieldValue.increment(-amount)});
      t.set(_transactions.doc(), _tx('withdrawal', amount, {
        'operator': wallet.operator,
        'number': wallet.number,
        'source': vault?.name ?? 'Solde disponible',
        'vaultId': vault?.id,
      }, status: needsEmf ? 'awaiting_emf' : 'completed'));
    });
    return needsEmf;
  }

  // ======================================================================
  // Tontines
  // ======================================================================

  Stream<List<Tontine>> watchTontines() => _tontines
      .where('memberIds', arrayContains: uid)
      .snapshots()
      .map((s) => s.docs.map(Tontine.fromDoc).toList()
        ..sort((a, b) => (a.nextDate ?? DateTime(9999)).compareTo(b.nextDate ?? DateTime(9999))));

  static DateTime _nextOccurrence(DateTime from, String frequency) => frequency == 'weekly'
      ? from.add(const Duration(days: 7))
      : DateTime(from.year, from.month + 1, from.day);

  Future<String> createTontine({
    required String name,
    required int contribution,
    required String frequency,
    required int size,
    required DateTime firstDate,
    required String memberName,
    required num commission,
  }) async {
    final ref = _tontines.doc();
    await ref.set({
      'name': name,
      'ownerId': uid,
      'contribution': contribution,
      'frequency': frequency,
      'size': size,
      'cycle': 1,
      'currentTurn': 1,
      'members': [TontineMember(uid, memberName, 1).toMap()],
      'memberIds': [uid],
      'paidThisTurn': [],
      'nextDate': Timestamp.fromDate(firstDate),
      'commission': commission,
      'createdAt': FieldValue.serverTimestamp(),
    });
    return ref.id;
  }

  Future<void> joinTontine(String code, String memberName) async {
    final id = code.trim();
    if (id.isEmpty) throw const AppException('Saisissez un code d’invitation.');
    await _db.runTransaction((t) async {
      final snap = await t.get(_tontines.doc(id));
      if (!snap.exists) throw const AppException('Aucune tontine ne correspond à ce code.');
      final tontine = Tontine.fromDoc(snap);
      if (tontine.members.any((m) => m.uid == uid)) {
        throw const AppException('Vous êtes déjà membre de cette tontine.');
      }
      if (tontine.members.length >= tontine.size) {
        throw const AppException('Cette tontine est complète.');
      }
      final order = tontine.members.fold<int>(0, (m, e) => max(m, e.order)) + 1;
      t.update(snap.reference, {
        'members': FieldValue.arrayUnion([TontineMember(uid, memberName, order).toMap()]),
        'memberIds': FieldValue.arrayUnion([uid]),
      });
    });
  }

  /// Paie la cotisation du tour en cours depuis le solde disponible.
  /// Quand tous les membres ont payé, la tontine passe au tour suivant.
  /// Le versement au bénéficiaire est effectué côté serveur.
  Future<void> payTontine(Tontine tontine) => _db.runTransaction((t) async {
        final tRef = _tontines.doc(tontine.id);
        final tSnap = await t.get(tRef);
        final uSnap = await t.get(_userRef);
        final current = Tontine.fromDoc(tSnap);
        if (current.hasPaid(uid)) {
          throw const AppException('Vous avez déjà payé ce tour.');
        }
        final balance = (uSnap.data()?['balance'] as num?)?.round() ?? 0;
        if (balance < current.contribution) {
          throw AppException('Solde disponible insuffisant (${fcfa(balance)} FCFA). '
              'Épargnez d’abord vers votre solde disponible.');
        }
        t.update(_userRef, {'balance': FieldValue.increment(-current.contribution)});
        t.set(tRef.collection('payments').doc(), {
          'uid': uid,
          'cycle': current.cycle,
          'turn': current.currentTurn,
          'amount': current.contribution,
          'createdAt': FieldValue.serverTimestamp(),
        });
        t.set(_transactions.doc(), _tx('tontine', current.contribution, {
          'tontineId': current.id,
          'destination': current.name,
          'turn': current.currentTurn,
        }));

        final allPaid = current.members.isNotEmpty &&
            current.members.every((m) => m.uid == uid || current.hasPaid(m.uid));
        if (allPaid && current.members.length >= current.size) {
          final lastTurn = current.currentTurn >= current.members.length;
          final next = _nextOccurrence(current.nextDate ?? DateTime.now(), current.frequency);
          t.update(tRef, {
            'paidThisTurn': [],
            'currentTurn': lastTurn ? 1 : current.currentTurn + 1,
            'cycle': lastTurn ? current.cycle + 1 : current.cycle,
            'nextDate': Timestamp.fromDate(next),
          });
        } else {
          t.update(tRef, {'paidThisTurn': FieldValue.arrayUnion([uid])});
        }
      });

  // ======================================================================
  // Collectes / cotisations
  // ======================================================================

  Stream<List<Campaign>> watchCampaigns() => _campaigns
      .where('memberIds', arrayContains: uid)
      .snapshots()
      .map((s) => s.docs.map(Campaign.fromDoc).toList()
        ..sort((a, b) => a.title.compareTo(b.title)));

  Stream<Campaign?> watchCampaign(String id) =>
      _campaigns.doc(id).snapshots().map((d) => d.exists ? Campaign.fromDoc(d) : null);

  Stream<List<Contribution>> watchContributions(String campaignId) => _campaigns
      .doc(campaignId)
      .collection('contributions')
      .orderBy('createdAt', descending: true)
      .limit(20)
      .snapshots()
      .map((s) => s.docs.map(Contribution.fromDoc).toList());

  Future<String> createCampaign({
    required String title,
    required String description,
    required String category,
    required int goal,
    required DateTime? closingDate,
    required String treasurerName,
  }) async {
    final ref = _campaigns.doc();
    await ref.set({
      'title': title,
      'description': description,
      'category': category,
      'goal': goal,
      'collected': 0,
      'contributorIds': [],
      'memberIds': [uid],
      'closingDate': closingDate == null ? null : Timestamp.fromDate(closingDate),
      'ownerId': uid,
      'treasurer': {'name': treasurerName, 'validated': false},
      'validator': {'name': '', 'validated': false},
      'createdAt': FieldValue.serverTimestamp(),
    });
    return ref.id;
  }

  /// Accepte un code ou un lien de partage (https://ntemo.app/c/<code>).
  Future<String> joinCampaign(String codeOrLink) async {
    final id = codeOrLink.trim().split('/').where((p) => p.isNotEmpty).lastOrNull ?? '';
    if (id.isEmpty) throw const AppException('Saisissez un code ou un lien de collecte.');
    final snap = await _campaigns.doc(id).get();
    if (!snap.exists) throw const AppException('Aucune collecte ne correspond à ce code.');
    await snap.reference.update({'memberIds': FieldValue.arrayUnion([uid])});
    return id;
  }

  Future<void> contribute({
    required Campaign campaign,
    required int amount,
    required String operator,
    required String name,
  }) {
    final ref = _campaigns.doc(campaign.id);
    final batch = _db.batch()
      ..set(ref.collection('contributions').doc(), {
        'uid': uid,
        'name': name,
        'amount': amount,
        'operator': operator,
        'createdAt': FieldValue.serverTimestamp(),
      })
      ..update(ref, {
        'collected': FieldValue.increment(amount),
        'contributorIds': FieldValue.arrayUnion([uid]),
        'memberIds': FieldValue.arrayUnion([uid]),
      })
      ..set(_transactions.doc(), _tx('contribution', amount, {
        'campaignId': campaign.id,
        'destination': campaign.title,
        'operator': operator,
      }));
    return batch.commit();
  }

  // ======================================================================
  // Vérification d'identité
  // ======================================================================

  /// Envoie une photo (recto, verso, selfie) dans Storage : kyc/{uid}/{key}.jpg
  Future<void> uploadKycDoc(String key, XFile file) async {
    final bytes = await file.readAsBytes();
    final path = 'kyc/$uid/$key.jpg';
    await FirebaseStorage.instance
        .ref(path)
        .putData(bytes, SettableMetadata(contentType: 'image/jpeg'));
    await _userRef.update({'kyc.docs.$key': path});
  }

  Future<void> setKycStep(int step) => _userRef.update({
        'kyc.step': step,
        if (step >= 4) 'kyc.status': 'pending',
        if (step >= 4) 'kyc.submittedAt': FieldValue.serverTimestamp(),
      });

  // ======================================================================
  // Espace agent
  // ======================================================================

  Stream<AgentProfile?> watchAgent() =>
      _agentRef.snapshots().map((d) => d.exists ? AgentProfile.fromDoc(d) : null);

  /// Collectes non encore remises, avec l'état de synchronisation (hors ligne).
  Stream<List<AgentCollect>> watchCollects() => _collects
      .where('remitted', isEqualTo: false)
      .snapshots(includeMetadataChanges: true)
      .map((s) => s.docs.map(AgentCollect.fromDoc).toList()
        ..sort((a, b) => b.createdAt.compareTo(a.createdAt)));

  /// Enregistre une collecte. Fonctionne hors ligne : l'écriture est mise en file
  /// d'attente par Firestore et synchronisée au retour du réseau (pas d'attente ici).
  void addCollect(String client, int amount) {
    _collects.add({
      'client': client,
      'amount': amount,
      'createdAt': Timestamp.now(),
      'remitted': false,
    }).catchError((Object e) {
      debugPrint('Collecte non synchronisée : $e');
      return _collects.doc();
    });
  }

  /// Remise de caisse : marque toutes les collectes en cours comme remises.
  void remitCash(List<AgentCollect> collects) {
    final total = collects.fold<int>(0, (s, c) => s + c.amount);
    final batch = _db.batch();
    for (final c in collects) {
      batch.update(_collects.doc(c.id), {'remitted': true, 'remittedAt': Timestamp.now()});
    }
    batch.set(_agentRef.collection('remittances').doc(), {
      'total': total,
      'count': collects.length,
      'createdAt': Timestamp.now(),
    });
    batch.commit().catchError((Object e) => debugPrint('Remise non synchronisée : $e'));
  }

  Future<void> setNetworkEnabled(bool enabled) =>
      enabled ? _db.enableNetwork() : _db.disableNetwork();
}
