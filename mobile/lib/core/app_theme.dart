import 'package:flutter/material.dart';

class AppColors {
  static const navy = Color(0xFF0B2A66);
  static const green = Color(0xFF1F9E5A);
  static const teal = Color(0xFF1A9A94);
  static const blue = Color(0xFF1E73D8);
  static const ink = Color(0xFF17243A);
  static const muted = Color(0xFF5B6B85);
  static const background = Color(0xFFF1F5FB);
  static const line = Color(0xFFE7EBF2);
  static const alert = Color(0xFFE0532F);
  static const greenSoft = Color(0xFFE3F3EA);
  static const blueSoft = Color(0xFFE6EEFB);
  static const orange = Color(0xFFE08A1E);
  static const orangeSoft = Color(0xFFFDEEDC);
  static const red = Color(0xFFC8432B);
  static const redSoft = Color(0xFFFBE4DF);
}

class AppTheme {
  static ThemeData get light => ThemeData(
    useMaterial3: true,
    scaffoldBackgroundColor: AppColors.background,
    colorScheme: ColorScheme.fromSeed(
      seedColor: AppColors.green,
      primary: AppColors.green,
    ),
    appBarTheme: const AppBarTheme(
      backgroundColor: AppColors.background,
      foregroundColor: AppColors.navy,
      elevation: 0,
      centerTitle: false,
    ),
    fontFamily: 'Roboto',
  );
}
