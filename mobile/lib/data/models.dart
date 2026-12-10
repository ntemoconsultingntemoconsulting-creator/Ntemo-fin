import 'package:cloud_firestore/cloud_firestore.dart';

typedef Json = Map<String, dynamic>;

int _int(dynamic v, [int fallback = 0]) => v is num ? v.round() : fallback;
String _str(dynamic v, [String fallback = '']) => v is String ? v : fallback;
bool _bool(dynamic v, [bool fallback = false]) => v is bool ? v : fallback;
DateTime? _date(dynamic v) => v is Timestamp ? v.toDate() : null;
Json _map(dynamic v) => v is Map ? Map<String, dynamic>.from(v) : <String, dynamic>{};
List<String> _strings(dynamic v) =>
    v is List ? v.whereType<String>().toList() : <String>[];

// ---------------------------------------------------------------------------
// Configuration globale (document config/app, modifiable par l'administrateur)
// ---------------------------------------------------------------------------
class AppConfig {
  final String emfName;
  final String operatorFee;
  /// Plafonds journaliers de retrait par niveau de vérification (1, 2, 3).
  final List<int> levelLimits;
  /// Au-delà de ce montant, un retrait doit être validé par l'EMF.
  final int emfThreshold;
  final num tontineCommission;
  final int agentCeiling;

  const AppConfig({
    this.emfName = '[NOM DE L’EMF]',
    this.operatorFee = '[FRAIS] FCFA',
    this.levelLimits = const [50000, 200000, 1000000],
    this.emfThreshold = 100000,
    this.tontineCommission = 1,
    this.agentCeiling = 1000000,
  });

  static const defaults = AppConfig();

  factory AppConfig.fromDoc(DocumentSnapshot<Json> doc) {
    final d = doc.data();
    if (d == null) return defaults;
    final limits = d['levelLimits'];
    return AppConfig(
      emfName: _str(d['emfName'], defaults.emfName),
      operatorFee: _str(d['operatorFee'], defaults.operatorFee),
      levelLimits: limits is List && limits.length >= 3
          ? limits.map((e) => _int(e)).toList()
          : defaults.levelLimits,
      emfThreshold: _int(d['emfThreshold'], defaults.emfThreshold),
      tontineCommission: d['tontineCommission'] is num
          ? d['tontineCommission'] as num
          : defaults.tontineCommission,
      agentCeiling: _int(d['agentCeiling'], defaults.agentCeiling),
    );
  }

  int limitForLevel(int level) => levelLimits[(level.clamp(1, 3)) - 1];
}

// ---------------------------------------------------------------------------
// Utilisateur (users/{uid})
// ---------------------------------------------------------------------------
class Wallet {
  final String operator;
  final String number;
  const Wallet(this.operator, this.number);

  factory Wallet.fromMap(Json m) => Wallet(_str(m['operator']), _str(m['number']));
  Json toMap() => {'operator': operator, 'number': number};

  /// 06 •• •• 45 12
  String get masked {
    final d = number.replaceAll(RegExp(r'\D'), '');
    if (d.length < 6) return number;
    return '${d.substring(0, 2)} •• •• ${d.substring(d.length - 4, d.length - 2)} '
        '${d.substring(d.length - 2)}';
  }

  String get id => '$operator-$number';

  @override
  bool operator ==(Object other) => other is Wallet && other.id == id;
  @override
  int get hashCode => id.hashCode;
}

class AppUser {
  final String uid;
  final String firstName;
  final String lastName;
  final String phone;
  final String email;
  final String role;
  final int balance;
  final List<Wallet> wallets;

  // Vérification d'identité
  final int kycLevel;
  final int kycStep;
  final String kycStatus;
  final Set<String> kycDocs;

  // Sécurité
  final bool biometrics;
  final bool smsCode;
  final bool hideBalances;
  final String? pinHash;
  final String? pinSalt;
  final DateTime? pinUpdatedAt;
  final int pinFailures;
  final DateTime? pinLockedUntil;
  final DateTime? lastLoginAt;

  const AppUser({
    required this.uid,
    required this.firstName,
    required this.lastName,
    required this.phone,
    required this.email,
    required this.role,
    required this.balance,
    required this.wallets,
    required this.kycLevel,
    required this.kycStep,
    required this.kycStatus,
    required this.kycDocs,
    required this.biometrics,
    required this.smsCode,
    required this.hideBalances,
    required this.pinHash,
    required this.pinSalt,
    required this.pinUpdatedAt,
    required this.pinFailures,
    required this.pinLockedUntil,
    required this.lastLoginAt,
  });

  factory AppUser.fromDoc(DocumentSnapshot<Json> doc) {
    final d = doc.data() ?? {};
    final kyc = _map(d['kyc']);
    final security = _map(d['security']);
    final pin = _map(d['pin']);
    return AppUser(
      uid: doc.id,
      firstName: _str(d['firstName']),
      lastName: _str(d['lastName']),
      phone: _str(d['phone']),
      email: _str(d['email']),
      role: _str(d['role'], 'client'),
      balance: _int(d['balance']),
      wallets: (d['wallets'] is List ? d['wallets'] as List : const [])
          .whereType<Map>()
          .map((m) => Wallet.fromMap(Map<String, dynamic>.from(m)))
          .toList(),
      kycLevel: _int(kyc['level'], 1),
      kycStep: _int(kyc['step'], 2),
      kycStatus: _str(kyc['status'], 'none'),
      kycDocs: _map(kyc['docs']).entries
          .where((e) => e.value != null && e.value != false)
          .map((e) => e.key)
          .toSet(),
      biometrics: _bool(security['biometrics']),
      smsCode: _bool(security['smsCode'], true),
      hideBalances: _bool(security['hideBalances']),
      pinHash: pin['hash'] as String?,
      pinSalt: pin['salt'] as String?,
      pinUpdatedAt: _date(pin['updatedAt']),
      pinFailures: _int(pin['failures']),
      pinLockedUntil: _date(pin['lockedUntil']),
      lastLoginAt: _date(d['lastLoginAt']),
    );
  }

  String get fullName => '$firstName $lastName'.trim();
  bool get isAgent => role == 'agent';
  bool get hasPin => pinHash != null && pinSalt != null;
}

// ---------------------------------------------------------------------------
// Coffre (users/{uid}/vaults/{id})
// ---------------------------------------------------------------------------
class Vault {
  final String id;
  final String name;
  final int colorIndex;
  final int saved;
  final int target;
  final DateTime? unlockDate;
  final bool locked;

  const Vault({
    required this.id,
    required this.name,
    required this.colorIndex,
    required this.saved,
    required this.target,
    required this.unlockDate,
    required this.locked,
  });

  factory Vault.fromDoc(DocumentSnapshot<Json> doc) {
    final d = doc.data() ?? {};
    return Vault(
      id: doc.id,
      name: _str(d['name'], 'Coffre'),
      colorIndex: _int(d['colorIndex']),
      saved: _int(d['saved']),
      target: _int(d['target']),
      unlockDate: _date(d['unlockDate']),
      locked: _bool(d['locked'], true),
    );
  }

  double get progress => target <= 0 ? 0 : (saved / target).clamp(0, 1).toDouble();

  /// Un coffre est libre s'il n'est pas bloqué ou si sa date de déblocage est passée.
  bool get isFree =>
      !locked || (unlockDate != null && !unlockDate!.isAfter(DateTime.now()));
}

// ---------------------------------------------------------------------------
// Tontine (tontines/{id})
// ---------------------------------------------------------------------------
class TontineMember {
  final String uid;
  final String name;
  final int order;
  const TontineMember(this.uid, this.name, this.order);

  factory TontineMember.fromMap(Json m) =>
      TontineMember(_str(m['uid']), _str(m['name']), _int(m['order']));
  Json toMap() => {'uid': uid, 'name': name, 'order': order};
}

class Tontine {
  final String id;
  final String name;
  final String ownerId;
  final int contribution;
  final String frequency; // 'monthly' | 'weekly'
  final int size;
  final int cycle;
  final int currentTurn;
  final List<TontineMember> members;
  final List<String> paidThisTurn;
  final DateTime? nextDate;
  final num commission;

  const Tontine({
    required this.id,
    required this.name,
    required this.ownerId,
    required this.contribution,
    required this.frequency,
    required this.size,
    required this.cycle,
    required this.currentTurn,
    required this.members,
    required this.paidThisTurn,
    required this.nextDate,
    required this.commission,
  });

  factory Tontine.fromDoc(DocumentSnapshot<Json> doc) {
    final d = doc.data() ?? {};
    final members = (d['members'] is List ? d['members'] as List : const [])
        .whereType<Map>()
        .map((m) => TontineMember.fromMap(Map<String, dynamic>.from(m)))
        .toList()
      ..sort((a, b) => a.order.compareTo(b.order));
    return Tontine(
      id: doc.id,
      name: _str(d['name'], 'Tontine'),
      ownerId: _str(d['ownerId']),
      contribution: _int(d['contribution']),
      frequency: _str(d['frequency'], 'monthly'),
      size: _int(d['size'], members.length),
      cycle: _int(d['cycle'], 1),
      currentTurn: _int(d['currentTurn'], 1),
      members: members,
      paidThisTurn: _strings(d['paidThisTurn']),
      nextDate: _date(d['nextDate']),
      commission: d['commission'] is num ? d['commission'] as num : 1,
    );
  }

  String get frequencyLabel => frequency == 'weekly' ? 'Hebdomadaire' : 'Mensuelle';

  /// Montant versé au bénéficiaire à chaque tour.
  int get pot => contribution * members.length;

  TontineMember? get beneficiary {
    for (final m in members) {
      if (m.order == currentTurn) return m;
    }
    return null;
  }

  bool get isLate => nextDate != null && DateTime.now().isAfter(nextDate!);

  int get lateCount =>
      isLate ? members.where((m) => !paidThisTurn.contains(m.uid)).length : 0;

  bool hasPaid(String uid) => paidThisTurn.contains(uid);
}

// ---------------------------------------------------------------------------
// Collecte / cotisation (campaigns/{id})
// ---------------------------------------------------------------------------
class Approver {
  final String name;
  final bool validated;
  const Approver(this.name, this.validated);
  factory Approver.fromMap(Json m) => Approver(_str(m['name']), _bool(m['validated']));
}

class Campaign {
  final String id;
  final String title;
  final String description;
  final String category;
  final int goal;
  final int collected;
  final List<String> contributorIds;
  final DateTime? closingDate;
  final String ownerId;
  final Approver treasurer;
  final Approver validator;

  const Campaign({
    required this.id,
    required this.title,
    required this.description,
    required this.category,
    required this.goal,
    required this.collected,
    required this.contributorIds,
    required this.closingDate,
    required this.ownerId,
    required this.treasurer,
    required this.validator,
  });

  factory Campaign.fromDoc(DocumentSnapshot<Json> doc) {
    final d = doc.data() ?? {};
    return Campaign(
      id: doc.id,
      title: _str(d['title'], 'Collecte'),
      description: _str(d['description']),
      category: _str(d['category'], 'Autre'),
      goal: _int(d['goal']),
      collected: _int(d['collected']),
      contributorIds: _strings(d['contributorIds']),
      closingDate: _date(d['closingDate']),
      ownerId: _str(d['ownerId']),
      treasurer: Approver.fromMap(_map(d['treasurer'])),
      validator: Approver.fromMap(_map(d['validator'])),
    );
  }

  double get progress => goal <= 0 ? 0 : (collected / goal).clamp(0, 1).toDouble();
  String get shareLink => 'https://ntemo.app/c/$id';
}

class Contribution {
  final String id;
  final String uid;
  final String name;
  final int amount;
  final String operator;
  final DateTime createdAt;
  const Contribution(this.id, this.uid, this.name, this.amount, this.operator, this.createdAt);

  factory Contribution.fromDoc(DocumentSnapshot<Json> doc) {
    final d = doc.data() ?? {};
    return Contribution(
      doc.id,
      _str(d['uid']),
      _str(d['name'], 'Membre'),
      _int(d['amount']),
      _str(d['operator']),
      _date(d['createdAt']) ?? DateTime.now(),
    );
  }
}

// ---------------------------------------------------------------------------
// Agent de collecte (agents/{uid} et agents/{uid}/collects/{id})
// ---------------------------------------------------------------------------
class AgentProfile {
  final String name;
  final String zone;
  final int? ceiling;
  const AgentProfile(this.name, this.zone, this.ceiling);

  factory AgentProfile.fromDoc(DocumentSnapshot<Json> doc) {
    final d = doc.data() ?? {};
    return AgentProfile(
      _str(d['name']),
      _str(d['zone'], '—'),
      d['ceiling'] is num ? _int(d['ceiling']) : null,
    );
  }
}

class AgentCollect {
  final String id;
  final String client;
  final int amount;
  final DateTime createdAt;
  /// Vrai tant que l'écriture n'a pas été confirmée par le serveur (hors ligne).
  final bool pending;
  const AgentCollect(this.id, this.client, this.amount, this.createdAt, this.pending);

  factory AgentCollect.fromDoc(DocumentSnapshot<Json> doc) {
    final d = doc.data() ?? {};
    return AgentCollect(
      doc.id,
      _str(d['client']),
      _int(d['amount']),
      _date(d['createdAt']) ?? DateTime.now(),
      doc.metadata.hasPendingWrites,
    );
  }
}

// ---------------------------------------------------------------------------
// Sécurité : appareils et connexions
// ---------------------------------------------------------------------------
class Device {
  final String id;
  final String name;
  final String location;
  final DateTime? lastSeen;
  final bool trusted;
  final bool blocked;
  const Device(this.id, this.name, this.location, this.lastSeen, this.trusted, this.blocked);

  factory Device.fromDoc(DocumentSnapshot<Json> doc) {
    final d = doc.data() ?? {};
    return Device(
      doc.id,
      _str(d['name'], 'Appareil'),
      _str(d['location']),
      _date(d['lastSeen']),
      _bool(d['trusted']),
      _bool(d['blocked']),
    );
  }
}

class LoginEntry {
  final String platform;
  final DateTime at;
  const LoginEntry(this.platform, this.at);

  factory LoginEntry.fromDoc(DocumentSnapshot<Json> doc) {
    final d = doc.data() ?? {};
    return LoginEntry(_str(d['platform'], 'Appareil'), _date(d['at']) ?? DateTime.now());
  }
}
