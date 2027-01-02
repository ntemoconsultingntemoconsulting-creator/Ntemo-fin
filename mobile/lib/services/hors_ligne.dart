import 'dart:convert';
import 'dart:math';

import 'package:crypto/crypto.dart';
import 'package:flutter/foundation.dart';

import 'securite_locale.dart';

/// Consultation hors ligne : sans réseau, le client ouvre l'application et voit les données de sa
/// dernière connexion (solde, historique, coffres, tontines, collectes, relevés déjà ouverts).
/// Rien ne bouge d'argent sans le serveur : les opérations attendent le retour du réseau.
///
/// - [HorsLigne] dit si l'application montre des données gardées, et de quand elles datent.
/// - [CacheHorsLigne] garde la dernière réponse du serveur, dans le coffre chiffré du système
///   (Keystore, Trousseau), au nom du client connecté ; effacé à la déconnexion.
/// - [PinLocal] permet d'ouvrir l'application sans réseau avec le code PIN : une empreinte salée
///   (PBKDF2), jamais le code lui-même, et 5 essais au plus avant de tout effacer.

/// État du réseau vu par l'application : null en ligne, sinon la date des données montrées.
class HorsLigne extends ValueNotifier<DateTime?> {
  HorsLigne._() : super(null);
  static final instance = HorsLigne._();

  bool get actif => value != null;

  /// Le serveur a répondu.
  void enLigne() {
    if (value != null) value = null;
  }

  /// Le serveur est injoignable : les données affichées datent de [le] (la plus ancienne gardée).
  void depuis(DateTime le) {
    final v = value;
    if (v == null || le.isBefore(v)) value = le;
  }
}

/// Dernières réponses du serveur, par client.
class CacheHorsLigne {
  CacheHorsLigne({SecuriteLocale? locale}) : _localeFixe = locale;
  static CacheHorsLigne instance = CacheHorsLigne();

  final SecuriteLocale? _localeFixe;
  SecuriteLocale get _locale => _localeFixe ?? SecuriteLocale.instance;

  /// Au-delà, la réponse n'est pas gardée (le coffre du système est fait pour de petites valeurs).
  static const tailleMax = 200000;

  /// Relevés gardés au plus (les derniers ouverts).
  static const relevesMax = 3;

  String _cle(String uid, String nom) => 'ntemo_hl_${uid}_$nom';
  String _index(String uid) => 'ntemo_hl_${uid}__index';

  Future<List<String>> _noms(String uid) async {
    final brut = await _locale.lire(_index(uid));
    if (brut == null) return [];
    try {
      return [for (final n in jsonDecode(brut) as List) '$n'];
    } catch (_) {
      return [];
    }
  }

  Future<void> garder(String uid, String nom, Map<String, dynamic> donnees, {DateTime? le}) async {
    final texte = jsonEncode({'le': (le ?? DateTime.now()).toUtc().toIso8601String(), 'd': donnees});
    if (texte.length > tailleMax) return;
    await _locale.ecrire(_cle(uid, nom), texte);
    var noms = [..._noms2(await _noms(uid), nom)];
    // Relevés : seulement les derniers ouverts.
    final releves = noms.where((n) => n.startsWith('releve_')).toList();
    if (releves.length > relevesMax) {
      for (final ancien in releves.take(releves.length - relevesMax)) {
        await _locale.ecrire(_cle(uid, ancien), null);
        noms.remove(ancien);
      }
    }
    await _locale.ecrire(_index(uid), jsonEncode(noms));
  }

  /// Le nom passe en dernier (le plus récent).
  List<String> _noms2(List<String> noms, String nom) => [...noms.where((n) => n != nom), nom];

  /// Réponse gardée et sa date, ou null.
  Future<({Map<String, dynamic> donnees, DateTime le})?> lire(String uid, String nom) async {
    final brut = await _locale.lire(_cle(uid, nom));
    if (brut == null) return null;
    try {
      final x = jsonDecode(brut) as Map<String, dynamic>;
      return (donnees: Map<String, dynamic>.from(x['d'] as Map), le: DateTime.parse(x['le'] as String).toLocal());
    } catch (_) {
      return null;
    }
  }

  /// Efface tout ce qui est gardé pour ce client (déconnexion, trop de codes erronés hors ligne).
  Future<void> effacer(String uid) async {
    for (final n in await _noms(uid)) {
      await _locale.ecrire(_cle(uid, n), null);
    }
    await _locale.ecrire(_index(uid), null);
    await PinLocal(locale: _localeFixe).oublier(uid);
  }
}

/// Empreinte PBKDF2-HMAC-SHA256 d'un code PIN (calcul volontairement lent).
@visibleForTesting
Uint8List empreintePbkdf2(String pin, List<int> sel, int iterations) {
  final hmac = Hmac(sha256, utf8.encode(pin));
  var u = hmac.convert([...sel, 0, 0, 0, 1]).bytes;
  final t = Uint8List.fromList(u);
  for (var i = 1; i < iterations; i++) {
    u = hmac.convert(u).bytes;
    for (var j = 0; j < t.length; j++) {
      t[j] ^= u[j];
    }
  }
  return t;
}

Uint8List _calcul(({String pin, List<int> sel, int iterations}) p) => empreintePbkdf2(p.pin, p.sel, p.iterations);

/// Ouverture de l'application sans réseau, avec le code PIN vérifié sur le téléphone.
class PinLocal {
  PinLocal({SecuriteLocale? locale, this.iterations = iterationsParDefaut}) : _localeFixe = locale;

  static const iterationsParDefaut = 60000;

  /// Codes erronés permis hors ligne ; au-delà, tout ce qui est gardé est effacé.
  static const essaisMax = 5;

  final SecuriteLocale? _localeFixe;
  final int iterations;
  SecuriteLocale get _locale => _localeFixe ?? SecuriteLocale.instance;
  String _cle(String uid) => 'ntemo_hl_${uid}__pin';

  static Future<Uint8List> _empreinte(String pin, List<int> sel, int iterations) =>
      kIsWeb ? Future.value(_calcul((pin: pin, sel: sel, iterations: iterations))) : compute(_calcul, (pin: pin, sel: sel, iterations: iterations));

  /// Après un code PIN accepté par le serveur : garde de quoi le reconnaître hors ligne.
  Future<void> garder(String uid, String pin) async {
    final r = Random.secure();
    final sel = List<int>.generate(16, (_) => r.nextInt(256));
    final e = await _empreinte(pin, sel, iterations);
    await _locale.ecrire(_cle(uid), jsonEncode({'sel': base64Encode(sel), 'e': base64Encode(e), 'n': iterations, 'l': pin.length, 'essais': 0}));
  }

  Future<Map<String, dynamic>?> _lire(String uid) async {
    final brut = await _locale.lire(_cle(uid));
    if (brut == null) return null;
    try {
      return jsonDecode(brut) as Map<String, dynamic>;
    } catch (_) {
      return null;
    }
  }

  Future<bool> existe(String uid) async => await _lire(uid) != null;

  /// Longueur du code (4 ou 6), pour le pavé.
  Future<int?> longueur(String uid) async => ((await _lire(uid))?['l'] as num?)?.toInt();

  /// Essais restants, ou null si rien n'est gardé.
  Future<int?> essaisRestants(String uid) async {
    final x = await _lire(uid);
    return x == null ? null : essaisMax - ((x['essais'] as num?)?.toInt() ?? 0);
  }

  /// true si le code est le bon. Un code erroné est compté ; au dernier, [surEpuise] est appelé.
  Future<bool> verifier(String uid, String pin, {Future<void> Function()? surEpuise}) async {
    final x = await _lire(uid);
    if (x == null) return false;
    final sel = base64Decode(x['sel'] as String);
    final attendu = base64Decode(x['e'] as String);
    final e = await _empreinte(pin, sel, (x['n'] as num).toInt());
    var egal = e.length == attendu.length;
    for (var i = 0; i < e.length && i < attendu.length; i++) {
      egal &= e[i] == attendu[i];
    }
    final essais = egal ? 0 : ((x['essais'] as num?)?.toInt() ?? 0) + 1;
    if (!egal && essais >= essaisMax) {
      await oublier(uid);
      await surEpuise?.call();
      return false;
    }
    await _locale.ecrire(_cle(uid), jsonEncode({...x, 'essais': essais}));
    return egal;
  }

  Future<void> oublier(String uid) => _locale.ecrire(_cle(uid), null);
}
