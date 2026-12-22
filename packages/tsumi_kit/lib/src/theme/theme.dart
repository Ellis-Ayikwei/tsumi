import 'package:flutter/foundation.dart' show defaultTargetPlatform;
import 'package:flutter/material.dart';
import 'package:google_fonts/google_fonts.dart';

import 'tokens.dart';

ThemeData tsumiTheme(Brightness brightness) {
  final c = brightness == Brightness.dark ? TsumiColors.dark : TsumiColors.light;
  final base = ThemeData(brightness: brightness, useMaterial3: true);
  // The raw ThemeData text theme has no font sizes until MaterialApp localizes it.
  final geometry = Typography.material2021(platform: defaultTargetPlatform);
  final text = GoogleFonts.spaceGroteskTextTheme(brightness == Brightness.dark ? geometry.white : geometry.black).apply(
    bodyColor: c.foreground,
    displayColor: c.foreground,
  );
  final inputBorder = OutlineInputBorder(
    borderRadius: BorderRadius.circular(TsumiRadius.input),
    borderSide: const BorderSide(color: Colors.transparent, width: 2),
  );
  return base.copyWith(
    scaffoldBackgroundColor: c.background,
    colorScheme: ColorScheme(
      brightness: brightness,
      primary: c.primary,
      onPrimary: c.primaryForeground,
      secondary: c.brand,
      onSecondary: c.brandForeground,
      error: c.destructive,
      onError: Colors.white,
      // Text fields use this for the label and icons of a hovered field in error.
      onErrorContainer: c.destructive,
      surface: c.background,
      onSurface: c.foreground,
      surfaceTint: Colors.transparent,
      surfaceContainerLowest: c.background,
      surfaceContainerLow: c.card,
      surfaceContainer: c.muted,
      surfaceContainerHigh: c.muted,
      surfaceContainerHighest: c.muted,
      onSurfaceVariant: c.mutedForeground,
      outline: c.border,
      outlineVariant: c.border,
    ),
    textTheme: text,
    dividerTheme: DividerThemeData(color: c.border, thickness: 1),
    chipTheme: ChipThemeData(
      backgroundColor: c.background,
      side: BorderSide(color: c.border),
      shape: const StadiumBorder(),
      labelStyle: text.labelLarge?.copyWith(color: c.foreground),
      surfaceTintColor: Colors.transparent,
    ),
    appBarTheme: AppBarTheme(
      backgroundColor: c.background.withAlpha(217),
      surfaceTintColor: Colors.transparent,
      elevation: 0,
      scrolledUnderElevation: 0,
      foregroundColor: c.foreground,
      titleTextStyle: text.titleLarge?.copyWith(fontSize: 20, fontWeight: FontWeight.w600),
    ),
    listTileTheme: ListTileThemeData(iconColor: c.foreground),
    inputDecorationTheme: InputDecorationTheme(
      filled: true,
      fillColor: WidgetStateColor.resolveWith((states) => states.contains(WidgetState.focused) ? c.background : c.muted),
      contentPadding: const EdgeInsets.symmetric(horizontal: 16, vertical: 16),
      border: inputBorder,
      enabledBorder: inputBorder,
      focusedBorder: inputBorder.copyWith(borderSide: BorderSide(color: c.primary, width: 2)),
      errorBorder: inputBorder.copyWith(borderSide: BorderSide(color: c.destructive, width: 2)),
      focusedErrorBorder: inputBorder.copyWith(borderSide: BorderSide(color: c.destructive, width: 2)),
      hintStyle: TextStyle(color: c.mutedForeground),
    ),
    bottomSheetTheme: BottomSheetThemeData(
      backgroundColor: c.card,
      surfaceTintColor: Colors.transparent,
      showDragHandle: true,
      dragHandleColor: c.muted,
      dragHandleSize: const Size(48, 6),
      shape: const RoundedRectangleBorder(
        borderRadius: BorderRadius.vertical(top: Radius.circular(TsumiRadius.sheet)),
      ),
      modalBarrierColor: Colors.black.withAlpha(153),
    ),
    snackBarTheme: SnackBarThemeData(
      behavior: SnackBarBehavior.floating,
      backgroundColor: c.primary,
      contentTextStyle: TextStyle(color: c.primaryForeground),
      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(16)),
    ),
  );
}
