import 'package:flutter/material.dart';
import 'core/app_theme.dart';
import 'navigation/main_navigation.dart';

class NtemoApp extends StatelessWidget {
  const NtemoApp({super.key});

  @override
  Widget build(BuildContext context) {
    return MaterialApp(
      debugShowCheckedModeBanner: false,
      title: 'Ntemo',
      theme: AppTheme.light,
      home: const MainNavigation(),
    );
  }
}

// Alias pour compatibilité
typedef MobileMockupsApp = NtemoApp;
