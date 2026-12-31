import 'package:flutter/material.dart';

/// Couleurs de l'application (charte de la refonte) : bleu principal et bleu foncé, fond blanc
/// sous des cartes bleu très clair, vert pour l'argent reçu et les succès.
class AppColors {
  /// Bleu foncé : titres de marque, haut des dégradés.
  static const navy = Color(0xFF132D49);

  /// Vert lisible sur fond blanc (succès, montants reçus, accents).
  static const green = Color(0xFF16834A);

  /// Bleu principal : boutons, liens, icônes actives.
  static const blue = Color(0xFF1C52AE);
  static const ink = Color(0xFF17243A);
  static const muted = Color(0xFF5A6478);
  /// Texte tertiaire (indications, dates) : encore lisible (contraste ≥ 4,5 sur blanc).
  static const discret = Color(0xFF6B7488);
  static const background = Colors.white;

  /// Fond des cartes : bleu très clair, sans bordure.
  static const carte = Color(0xFFEEF3FB);
  static const line = Color(0xFFDDE5EF);

  /// Fonds teintés des pastilles d'icônes.
  static const bleuClair = Color(0xFFE8EFFC);
  static const vertClair = Color(0xFFE8F5EE);
  static const rouge = Color(0xFFB3261E);
}

/// Espacements : toujours ces valeurs, pour un rythme régulier d'un écran à l'autre.
class AppSpace {
  static const xs = 4.0;
  static const s = 8.0;
  static const m = 12.0;
  static const l = 16.0;
  static const xl = 24.0;
  static const xxl = 32.0;
  /// Marge des pages, à gauche et à droite.
  static const page = 20.0;
}

/// Ombres douces, teintées du bleu de la marque, à la place des bordures grises.
class AppOmbres {
  static const carte = [BoxShadow(color: Color(0x12003DA5), blurRadius: 24, offset: Offset(0, 8))];
  static const legere = [BoxShadow(color: Color(0x0D003DA5), blurRadius: 12, offset: Offset(0, 4))];
  /// Barre de navigation flottante et boutons ronds posés sur le fond.
  static const flottante = [BoxShadow(color: Color(0x21003DA5), blurRadius: 30, offset: Offset(0, 10))];
}

/// Styles de texte communs. Les montants ont des chiffres à chasse fixe : ils ne « dansent » pas
/// quand ils changent.
class AppTexte {
  static const _chiffres = [FontFeature.tabularFigures()];
  static TextStyle montant(double taille, {Color? couleur}) =>
      TextStyle(fontSize: taille, fontWeight: FontWeight.w800, color: couleur, letterSpacing: -taille * .02, fontFeatures: _chiffres, height: 1.1);
  static const titreSection = TextStyle(fontSize: 17, fontWeight: FontWeight.w700, letterSpacing: -.3);
  /// Titre d'un écran principal (onglet).
  static const titreEcran = TextStyle(fontSize: 26, fontWeight: FontWeight.w800, letterSpacing: -.6, height: 1.15);
  static const etiquette = TextStyle(fontSize: 12, fontWeight: FontWeight.w500);
}

class AppTheme {
  /// Police de toute l'application (embarquée, voir pubspec.yaml).
  static const police = 'Inter';

  static final light = _creer(Brightness.light);
  static final dark = _creer(Brightness.dark);

  static ThemeData _creer(Brightness luminosite) {
    final sombre = luminosite == Brightness.dark;
    final fond = sombre ? const Color(0xFF0C1422) : AppColors.background;
    final schema = ColorScheme.fromSeed(
      seedColor: AppColors.blue,
      brightness: luminosite,
      primary: sombre ? const Color(0xFFA9C7FF) : AppColors.blue,
      secondary: sombre ? const Color(0xFF82D8A3) : AppColors.green,
      surface: sombre ? const Color(0xFF152235) : Colors.white,
      onSurface: sombre ? const Color(0xFFEAF0FB) : AppColors.ink,
      onSurfaceVariant: sombre ? const Color(0xFFB7C5DA) : AppColors.muted,
      outlineVariant: sombre ? const Color(0xFF34445D) : AppColors.line,
      primaryContainer: sombre ? const Color(0xFF203B66) : AppColors.bleuClair,
      secondaryContainer: sombre ? const Color(0xFF193C31) : AppColors.vertClair,
      // Fond des cartes (appCard, CarteTouchable…).
      surfaceContainerLow: sombre ? const Color(0xFF16253B) : AppColors.carte,
      error: sombre ? const Color(0xFFFFB4AB) : AppColors.rouge,
    );
    final formeBouton = RoundedRectangleBorder(borderRadius: BorderRadius.circular(AppSpace.l));
    return ThemeData(
      useMaterial3: true,
      colorScheme: schema,
      scaffoldBackgroundColor: fond,
      fontFamily: AppTheme.police,
      // Transition entre écrans : l'écran suivant glisse et apparaît en fondu, l'ancien s'efface.
      pageTransitionsTheme: const PageTransitionsTheme(
        builders: {
          TargetPlatform.android: FadeForwardsPageTransitionsBuilder(),
          TargetPlatform.iOS: FadeForwardsPageTransitionsBuilder(),
          TargetPlatform.linux: FadeForwardsPageTransitionsBuilder(),
          TargetPlatform.macOS: FadeForwardsPageTransitionsBuilder(),
          TargetPlatform.windows: FadeForwardsPageTransitionsBuilder(),
        },
      ),
      appBarTheme: AppBarTheme(
        backgroundColor: fond,
        foregroundColor: schema.onSurface,
        surfaceTintColor: Colors.transparent,
        elevation: 0,
        scrolledUnderElevation: 0,
        centerTitle: false,
        titleTextStyle: TextStyle(fontFamily: AppTheme.police, fontSize: 18, fontWeight: FontWeight.w700, color: schema.onSurface, letterSpacing: -.3),
      ),
      filledButtonTheme: FilledButtonThemeData(
        style: FilledButton.styleFrom(
          backgroundColor: AppColors.blue,
          foregroundColor: Colors.white,
          minimumSize: const Size(64, 52),
          shape: formeBouton,
          textStyle: const TextStyle(fontFamily: AppTheme.police, fontSize: 16, fontWeight: FontWeight.w700),
        ),
      ),
      outlinedButtonTheme: OutlinedButtonThemeData(
        style: OutlinedButton.styleFrom(
          foregroundColor: schema.primary,
          minimumSize: const Size(64, 48),
          side: BorderSide(color: schema.outlineVariant),
          shape: formeBouton,
          textStyle: const TextStyle(fontFamily: AppTheme.police, fontSize: 15, fontWeight: FontWeight.w700),
        ),
      ),
      textButtonTheme: TextButtonThemeData(
        style: TextButton.styleFrom(
          foregroundColor: schema.primary,
          textStyle: const TextStyle(fontFamily: AppTheme.police, fontWeight: FontWeight.w700),
        ),
      ),
      inputDecorationTheme: InputDecorationTheme(
        filled: true,
        fillColor: schema.surface,
        // Survol (souris, web) : le champ reste blanc. Le gris de Material 3, ou même une teinte proche
        // du fond de page, le faisait paraître vide ou désactivé ; le focus a sa bordure bleue.
        hoverColor: schema.surface,
        contentPadding: const EdgeInsets.symmetric(horizontal: 16, vertical: 16),
        border: OutlineInputBorder(
          borderRadius: BorderRadius.circular(16),
          borderSide: BorderSide(color: schema.outlineVariant),
        ),
        enabledBorder: OutlineInputBorder(
          borderRadius: BorderRadius.circular(16),
          borderSide: BorderSide(color: schema.outlineVariant),
        ),
        focusedBorder: OutlineInputBorder(
          borderRadius: BorderRadius.circular(16),
          borderSide: BorderSide(color: schema.primary, width: 1.6),
        ),
      ),
      chipTheme: ChipThemeData(
        backgroundColor: schema.surface,
        selectedColor: schema.primaryContainer,
        side: BorderSide(color: schema.outlineVariant),
        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(20)),
        labelStyle: TextStyle(fontFamily: AppTheme.police, color: schema.onSurface, fontWeight: FontWeight.w600),
      ),
      navigationBarTheme: NavigationBarThemeData(
        backgroundColor: schema.surface,
        surfaceTintColor: Colors.transparent,
        indicatorColor: schema.primaryContainer,
        elevation: 0,
        height: 68,
        iconTheme: WidgetStateProperty.resolveWith(
          (s) => IconThemeData(color: s.contains(WidgetState.selected) ? schema.primary : schema.onSurfaceVariant, size: 24),
        ),
        labelTextStyle: WidgetStateProperty.resolveWith(
          (s) => TextStyle(
            fontFamily: AppTheme.police,
            fontSize: 12,
            fontWeight: s.contains(WidgetState.selected) ? FontWeight.w800 : FontWeight.w500,
            color: s.contains(WidgetState.selected) ? schema.primary : schema.onSurfaceVariant,
          ),
        ),
      ),
      dividerTheme: DividerThemeData(color: schema.outlineVariant, thickness: 1),
      bottomSheetTheme: BottomSheetThemeData(backgroundColor: schema.surface, surfaceTintColor: Colors.transparent),
      dialogTheme: DialogThemeData(
        backgroundColor: schema.surface,
        surfaceTintColor: Colors.transparent,
        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(24)),
      ),
      snackBarTheme: SnackBarThemeData(
        behavior: SnackBarBehavior.floating,
        backgroundColor: AppColors.ink,
        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14)),
      ),
      switchTheme: SwitchThemeData(
        thumbColor: WidgetStateProperty.resolveWith((s) => s.contains(WidgetState.selected) ? Colors.white : null),
        trackColor: WidgetStateProperty.resolveWith((s) => s.contains(WidgetState.selected) ? AppColors.green : null),
      ),
    );
  }
}
