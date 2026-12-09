import 'dart:math';

import 'package:flutter/foundation.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:local_auth/local_auth.dart';

/// Ce que l'appareil garde pour la sécurité du compte : son identifiant, la clé qui remplace le PIN
/// quand l'empreinte ou le visage est activé, et un drapeau « PIN oublié » qui survit à la
/// reconnexion par SMS. Rangé dans le coffre du système (Keystore, Trousseau) ; jamais le PIN.
class SecuriteLocale {
  SecuriteLocale();

  /// Remplacée dans les tests par une version en mémoire.
  static SecuriteLocale instance = SecuriteLocale();

  static const _stockage = FlutterSecureStorage();
  static const _cleAppareil = 'ntemo_appareil_id';
  static const _cleBiometrie = 'ntemo_cle_biometrie';
  static const _clePinOublie = 'ntemo_pin_oublie';

  String? _appareilId;

  Future<String?> lire(String cle) => _stockage.read(key: cle);
  Future<void> ecrire(String cle, String? valeur) =>
      valeur == null ? _stockage.delete(key: cle) : _stockage.write(key: cle, value: valeur);

  /// Identifiant tiré au hasard à la première ouverture, puis gardé.
  Future<String> appareilId() async {
    if (_appareilId != null) return _appareilId!;
    var id = await lire(_cleAppareil);
    if (id == null || !RegExp(r'^[A-Za-z0-9_-]{16,64}$').hasMatch(id)) {
      const lettres = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
      final r = Random.secure();
      id = List.generate(32, (_) => lettres[r.nextInt(lettres.length)]).join();
      await ecrire(_cleAppareil, id);
    }
    return _appareilId = id;
  }

  Future<String?> cleBiometrie() => lire(_cleBiometrie);
  Future<void> garderCleBiometrie(String? cle) => ecrire(_cleBiometrie, cle);

  Future<bool> pinOublie() async => await lire(_clePinOublie) == '1';
  Future<void> marquerPinOublie(bool oui) => ecrire(_clePinOublie, oui ? '1' : null);

  /// Nom montré dans la liste des appareils du client.
  String get nomAppareil {
    if (kIsWeb) return 'Navigateur web';
    return switch (defaultTargetPlatform) {
      TargetPlatform.android => 'Téléphone Android',
      TargetPlatform.iOS => 'iPhone',
      TargetPlatform.macOS => 'Mac',
      TargetPlatform.windows => 'Ordinateur Windows',
      TargetPlatform.linux => 'Ordinateur Linux',
      _ => 'Appareil',
    };
  }

  String get plateforme => kIsWeb ? 'web' : defaultTargetPlatform.name;

  /// Empreinte ou visage utilisable sur cet appareil (jamais dans un navigateur).
  Future<bool> biometrieDisponible() async {
    if (kIsWeb) return false;
    try {
      final auth = LocalAuthentication();
      return await auth.isDeviceSupported() && (await auth.getAvailableBiometrics()).isNotEmpty;
    } catch (_) {
      return false;
    }
  }

  /// Demande l'empreinte ou le visage ; false si le client annule ou échoue.
  Future<bool> authentifier(String raison) async {
    if (kIsWeb) return false;
    try {
      return await LocalAuthentication().authenticate(localizedReason: raison, biometricOnly: true);
    } catch (_) {
      return false;
    }
  }
}

/// Version en mémoire, pour les tests.
class SecuriteLocaleMemoire extends SecuriteLocale {
  final Map<String, String> valeurs = {};
  bool biometrie;
  bool reponseBiometrie;
  SecuriteLocaleMemoire({this.biometrie = false, this.reponseBiometrie = true});

  @override
  Future<String?> lire(String cle) async => valeurs[cle];
  @override
  Future<void> ecrire(String cle, String? valeur) async => valeur == null ? valeurs.remove(cle) : valeurs[cle] = valeur;
  @override
  Future<bool> biometrieDisponible() async => biometrie;
  @override
  Future<bool> authentifier(String raison) async => reponseBiometrie;
}
