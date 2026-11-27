import 'package:flutter/material.dart';

/// The web game's palette (src/styles.css): phosphor green on midnight.
class K {
  static const bg = Color(0xFF070B16);
  static const bg2 = Color(0xFF0B1222);
  static const panel = Color(0xFF0F1829);
  static const panel2 = Color(0xFF142036);
  static const line = Color(0xFF22304B);
  static const line2 = Color(0xFF2D3F61);
  static const text = Color(0xFFDBE4F3);
  static const text2 = Color(0xFFA4B2CC);
  static const muted = Color(0xFF7A89A6);
  static const accent = Color(0xFF5EF0A8);
  static const accentInk = Color(0xFF03140C);
  static const amber = Color(0xFFFFC66D);
  static const cyan = Color(0xFF73D2FF);
  static const violet = Color(0xFFB89CFF);
  static const red = Color(0xFFFF7A85);
  static const redBg = Color(0xFF3A1620);
  static const okBg = Color(0xFF0F2C22);
  static const termBg = Color(0xFF050810);
}

const mono = 'monospace';

/// Terminal text size, changed from the menu (phones fit few columns).
final termFont = ValueNotifier<double>(12.5);

/// Terminal text styles by output class (the web's .t-* rules).
TextStyle termStyle(String? cls) {
  final base = TextStyle(fontFamily: mono, fontSize: termFont.value, height: 1.35, color: K.text);
  return switch (cls) {
    'err' => base.copyWith(color: K.red),
    'dir' => base.copyWith(color: K.cyan, fontWeight: FontWeight.w700),
    'dir-world' => base.copyWith(color: const Color(0xFF06121B), backgroundColor: K.cyan, fontWeight: FontWeight.w700),
    'exec' => base.copyWith(color: K.accent, fontWeight: FontWeight.w700),
    'match' => base.copyWith(color: const Color(0xFF1B1000), backgroundColor: K.amber, fontWeight: FontWeight.w700),
    'fname' => base.copyWith(color: K.violet),
    'lnum' => base.copyWith(color: K.accent),
    'muted' => base.copyWith(color: K.muted),
    'sys' => base.copyWith(color: K.amber),
    'hl' => base.copyWith(fontWeight: FontWeight.w700),
    'cmd' => base.copyWith(color: K.cyan),
    'ok' => base.copyWith(color: K.accent, fontWeight: FontWeight.w700),
    _ => base,
  };
}

ThemeData buildTheme() {
  const scheme = ColorScheme.dark(
    surface: K.bg,
    onSurface: K.text,
    primary: K.accent,
    onPrimary: K.accentInk,
    secondary: K.cyan,
    onSecondary: K.accentInk,
    error: K.red,
    surfaceContainerLowest: K.termBg,
    surfaceContainerLow: K.bg2,
    surfaceContainer: K.panel,
    surfaceContainerHigh: K.panel2,
    surfaceContainerHighest: K.line,
    outline: K.line2,
    outlineVariant: K.line,
    onSurfaceVariant: K.text2,
  );
  final base = ThemeData(useMaterial3: true, colorScheme: scheme, scaffoldBackgroundColor: K.bg);
  return base.copyWith(
    textTheme: base.textTheme.apply(bodyColor: K.text, displayColor: K.text),
    appBarTheme: const AppBarTheme(
      backgroundColor: K.bg2,
      foregroundColor: K.text,
      elevation: 0,
      scrolledUnderElevation: 0,
    ),
    navigationBarTheme: NavigationBarThemeData(
      backgroundColor: K.bg2,
      indicatorColor: K.okBg,
      labelTextStyle: WidgetStateProperty.resolveWith(
        (s) => TextStyle(
          fontSize: 12,
          color: s.contains(WidgetState.selected) ? K.accent : K.text2,
          fontWeight: s.contains(WidgetState.selected) ? FontWeight.w600 : FontWeight.w400,
        ),
      ),
      iconTheme: WidgetStateProperty.resolveWith(
        (s) => IconThemeData(color: s.contains(WidgetState.selected) ? K.accent : K.text2),
      ),
    ),
    cardTheme: const CardThemeData(
      color: K.panel,
      elevation: 0,
      margin: EdgeInsets.zero,
      shape: RoundedRectangleBorder(
        borderRadius: BorderRadius.all(Radius.circular(10)),
        side: BorderSide(color: K.line),
      ),
    ),
    dividerTheme: const DividerThemeData(color: K.line, space: 1),
    inputDecorationTheme: const InputDecorationTheme(
      filled: true,
      fillColor: K.bg2,
      isDense: true,
      border: OutlineInputBorder(borderSide: BorderSide(color: K.line)),
      enabledBorder: OutlineInputBorder(borderSide: BorderSide(color: K.line)),
      focusedBorder: OutlineInputBorder(borderSide: BorderSide(color: K.accent, width: 1.5)),
      hintStyle: TextStyle(color: K.muted),
    ),
    filledButtonTheme: FilledButtonThemeData(
      style: FilledButton.styleFrom(
        backgroundColor: K.accent,
        foregroundColor: K.accentInk,
        textStyle: const TextStyle(fontWeight: FontWeight.w700),
      ),
    ),
    outlinedButtonTheme: OutlinedButtonThemeData(
      style: OutlinedButton.styleFrom(foregroundColor: K.text, side: const BorderSide(color: K.line2)),
    ),
    textButtonTheme: TextButtonThemeData(style: TextButton.styleFrom(foregroundColor: K.accent)),
    snackBarTheme: const SnackBarThemeData(
      backgroundColor: K.panel2,
      contentTextStyle: TextStyle(color: K.text),
      behavior: SnackBarBehavior.floating,
    ),
    dialogTheme: const DialogThemeData(backgroundColor: K.panel),
    radioTheme: RadioThemeData(fillColor: WidgetStateProperty.resolveWith((s) => s.contains(WidgetState.selected) ? K.accent : K.text2)),
  );
}
