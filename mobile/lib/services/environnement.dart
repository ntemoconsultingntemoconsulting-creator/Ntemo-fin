import 'package:cloud_firestore/cloud_firestore.dart';
import 'package:cloud_functions/cloud_functions.dart';
import 'package:firebase_auth/firebase_auth.dart';
import 'package:firebase_storage/firebase_storage.dart';
import 'package:flutter/foundation.dart';

/// Région des Cloud Functions de NTÊMO (même valeur que le serveur et le site).
const regionFonctions = 'africa-south1';

/// Mode émulateur : `flutter run --dart-define=EMULATEURS=true`.
/// Jamais actif dans une version de production (refusé hors mode debug).
const modeEmulateurs = bool.fromEnvironment('EMULATEURS') && kDebugMode;

/// Machine qui fait tourner les émulateurs. Le simulateur Android voit l'ordinateur à l'adresse
/// 10.0.2.2 ; un vrai téléphone a besoin de l'adresse de l'ordinateur sur le Wi-Fi
/// (`--dart-define=EMULATEUR_HOTE=192.168.x.x`, et des émulateurs ouverts sur le réseau).
String hoteEmulateurs() {
  const hote = String.fromEnvironment('EMULATEUR_HOTE');
  if (hote.isNotEmpty) return hote;
  if (!kIsWeb && defaultTargetPlatform == TargetPlatform.android) return '10.0.2.2';
  return '127.0.0.1';
}

FirebaseFunctions fonctions() => FirebaseFunctions.instanceFor(region: regionFonctions);

/// Branche l'application sur les émulateurs locaux (Auth, Firestore, Functions, Storage).
Future<void> brancherEmulateurs() async {
  if (!modeEmulateurs) return;
  final hote = hoteEmulateurs();
  await FirebaseAuth.instance.useAuthEmulator(hote, 9099);
  FirebaseFirestore.instance.useFirestoreEmulator(hote, 8080);
  fonctions().useFunctionsEmulator(hote, 5001);
  await FirebaseStorage.instance.useStorageEmulator(hote, 9199);
  debugPrint('NTÊMO : émulateurs Firebase sur $hote');
}
