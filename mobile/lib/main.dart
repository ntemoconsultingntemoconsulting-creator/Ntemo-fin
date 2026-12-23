import 'package:flutter/material.dart';
import 'package:firebase_core/firebase_core.dart';
import 'firebase_options.dart';
import 'app.dart';
import 'services/environnement.dart';
import 'services/notifications.dart';

void main() async {
  WidgetsFlutterBinding.ensureInitialized();
  await Firebase.initializeApp(options: DefaultFirebaseOptions.currentPlatform);
  await brancherEmulateurs();
  // Notification touchée qui a ouvert l'application : son écran s'ouvrira après le déverrouillage.
  Push.instance.ecouterOuvertures();
  runApp(const NtemoApp());
}

// Alias pour compatibilité
typedef MyApp = NtemoApp;
