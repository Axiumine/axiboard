// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What MainActivity does when the phone's look changes under it.
//
// The bars: Android 11+ has two ways to ask for dark icons, the old flags of the decor view and the window's insets
// controller. Once anything told the controller (the theme as the window is made, React Native's StatusBar module), the
// window keeps that, and the old flags, all that React Native's edge-to-edge and androidx write, do nothing: the
// navigation bar followed the phone's light or dark, and the status bar kept its icons over a change of theme.
// So before each frame MainActivity says what its window must show: the status bar what the app asked last (androidx's
// answer: up to Android 14 the old flag, which patches/react-native-keyboard-controller+*.patch always writes, from 15 the
// controller itself), the navigation bar the app's light or dark: what the app asked of Appearance.setColorScheme. Not the
// activity's resources, which get Android's light or dark back over a change of overlays (a cut-out, the wallpaper's
// colours).
// A dialog (a React Native Modal) has a window of its own, which keeps what the theme said as it was made: MainActivity
// tells it the navigation bar too, as it takes the focus.
//
// The font size and the display size: with no `fontScale` or `density` in configChanges Android makes the activity
// again, and the router starts over on the Terminals. React Native lays the text out again by itself at a new font size;
// at a new display size app/_layout.tsx draws the screens anew.
const { AndroidConfig, withAndroidManifest, withMainActivity } = require('expo/config-plugins');

const BEGIN = '// @generated begin axiboard-system-look';
const END = '// @generated end axiboard-system-look';
const IMPORTS = ['import android.content.res.Configuration', 'import android.graphics.Color', 'import android.os.Build', 'import android.view.WindowInsetsController', 'import android.view.inspector.WindowInspector', 'import androidx.appcompat.app.AppCompatDelegate', 'import androidx.core.view.WindowCompat'];
const OVERRIDE = [
  '// The bars as the app wants them, said before each frame: see with-system-look.js.',
  '@Suppress("DEPRECATION")',
  'override fun onAttachedToWindow() {',
  '  super.onAttachedToWindow()',
  '  // The old flags are all there is before Android 11, and what androidx reads back up to Android 14.',
  '  val flags = WindowCompat.getInsetsController(window, window.decorView)',
  '  val lightNavigation = {',
  '    val asked = AppCompatDelegate.getDefaultNightMode()',
  '    val system = resources.configuration.uiMode and Configuration.UI_MODE_NIGHT_MASK',
  '    val dark = asked == AppCompatDelegate.MODE_NIGHT_YES || (asked != AppCompatDelegate.MODE_NIGHT_NO && system == Configuration.UI_MODE_NIGHT_YES)',
  '    Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && !dark',
  '  }',
  '  window.decorView.viewTreeObserver.addOnPreDrawListener {',
  '    val light = lightNavigation()',
  '    // Written only when it differs: before Android 11 each write asks for a new layout, and so for the next frame.',
  '    if (flags.isAppearanceLightNavigationBars != light) flags.isAppearanceLightNavigationBars = light',
  '    // Before Android 10 the bar has a colour of its own: one of the two React Native gives it.',
  '    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q) {',
  '      val color = if (light) Color.argb(0xe6, 0xff, 0xff, 0xff) else Color.argb(0x80, 0x1b, 0x1b, 0x1b)',
  '      if (window.navigationBarColor != color) window.navigationBarColor = color',
  '    }',
  '    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {',
  '      val status = if (flags.isAppearanceLightStatusBars) WindowInsetsController.APPEARANCE_LIGHT_STATUS_BARS else 0',
  '      val navigation = if (light) WindowInsetsController.APPEARANCE_LIGHT_NAVIGATION_BARS else 0',
  '      val both = WindowInsetsController.APPEARANCE_LIGHT_STATUS_BARS or WindowInsetsController.APPEARANCE_LIGHT_NAVIGATION_BARS',
  '      window.insetsController?.setSystemBarsAppearance(status or navigation, both)',
  '    }',
  '    true',
  '  }',
  '  // A dialog takes the focus as it opens: its window is told then.',
  '  window.decorView.viewTreeObserver.addOnWindowFocusChangeListener { focused ->',
  '    if (!focused && Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {',
  '      val navigation = if (lightNavigation()) WindowInsetsController.APPEARANCE_LIGHT_NAVIGATION_BARS else 0',
  '      for (view in WindowInspector.getGlobalWindowViews()) {',
  '        if (view !== window.decorView) view.windowInsetsController?.setSystemBarsAppearance(navigation, WindowInsetsController.APPEARANCE_LIGHT_NAVIGATION_BARS)',
  '      }',
  '    }',
  '  }',
  '}',
];

/** MainActivity.kt with the bars of Android kept to what the app wants. */
function patchMainActivity(src) {
  if (src.includes(BEGIN)) return src;
  if (!/\bclass MainActivity\b/.test(src)) throw new Error('with-system-look: no MainActivity class in MainActivity.kt');
  if (/\bfun\s+onAttachedToWindow\s*\(/.test(src)) {
    throw new Error('with-system-look: MainActivity.kt already overrides onAttachedToWindow');
  }

  // The class's last brace: the template's members are indented by two spaces.
  const classEnd = src.lastIndexOf('}');
  const block = [BEGIN, ...OVERRIDE, END].map((line) => `  ${line}`).join('\n');
  let out = `${src.slice(0, classEnd).trimEnd()}\n\n${block}\n${src.slice(classEnd)}`;

  const missing = IMPORTS.filter((line) => !new RegExp(`^${line.replace(/\./g, '\\.')}\\s*$`, 'm').test(out));
  if (missing.length) {
    out = out.replace(/^package .*$/m, (pkg) => [pkg, ...missing].join('\n'));
  }
  return out;
}

/** The manifest with the main activity kept over a change of the font size or of the display size. */
function patchManifest(manifest) {
  const activity = AndroidConfig.Manifest.getMainActivityOrThrow(manifest);
  const changes = (activity.$['android:configChanges'] ?? '').split('|').filter(Boolean);
  activity.$['android:configChanges'] = [...new Set([...changes, 'fontScale', 'density'])].join('|');
  return manifest;
}

/** @type {import('expo/config-plugins').ConfigPlugin} */
function withSystemLook(config) {
  const manifested = withAndroidManifest(config, (cfg) => {
    cfg.modResults = patchManifest(cfg.modResults);
    return cfg;
  });
  return withMainActivity(manifested, (cfg) => {
    if (cfg.modResults.language !== 'kt') throw new Error('with-system-look: MainActivity is not in Kotlin');
    cfg.modResults.contents = patchMainActivity(cfg.modResults.contents);
    return cfg;
  });
}

module.exports = withSystemLook;
module.exports.patchMainActivity = patchMainActivity;
module.exports.patchManifest = patchManifest;
