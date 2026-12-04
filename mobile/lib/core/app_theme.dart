import 'package:flutter/material.dart';

class AppColors {
  static const navy = Color(0xFF0B2A66);
  static const green = Color(0xFF1F9E5A);
  static const blue = Color(0xFF1E73D8);
  static const ink = Color(0xFF17243A);
  static const muted = Color(0xFF5B6B85);
  static const background = Color(0xFFF4F6FA);
  static const line = Color(0xFFE7EBF2);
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
