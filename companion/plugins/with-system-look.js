// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What MainActivity does when the phone's look changes under it.
//
// The navigation bar: React Native's edge-to-edge picks the colour of its buttons once, as the activity is made, from
// the phone's light or dark. The app then takes its theme's (Appearance.setColorScheme), which keeps the activity: on a
// phone in light mode a dark app had a light bar until the activity was made again.
//
// The font size: React Native lays the text out again by itself. With no `fontScale` in configChanges Android makes the
// activity again, and the router starts over on the Terminals.
const { AndroidConfig, withAndroidManifest, withMainActivity } = require('expo/config-plugins');

const BEGIN = '// @generated begin axiboard-system-look';
const END = '// @generated end axiboard-system-look';
const IMPORTS = ['import android.content.res.Configuration', 'import android.graphics.Color', 'import android.os.Build', 'import androidx.core.view.WindowCompat'];
const OVERRIDE = [
  "// The app took its theme's light or dark: the buttons of the navigation bar follow.",
  '@Suppress("DEPRECATION")',
  'override fun onNightModeChanged(mode: Int) {',
  '  super.onNightModeChanged(mode)',
  '  val night = resources.configuration.uiMode and Configuration.UI_MODE_NIGHT_MASK',
  '  val light = Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && night != Configuration.UI_MODE_NIGHT_YES',
  '  WindowCompat.getInsetsController(window, window.decorView).isAppearanceLightNavigationBars = light',
  '  // Before Android 10 the bar has a colour of its own: one of the two React Native gives it.',
  '  if (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q) {',
  '    window.navigationBarColor = if (light) Color.argb(0xe6, 0xff, 0xff, 0xff) else Color.argb(0x80, 0x1b, 0x1b, 0x1b)',
  '  }',
  '}',
];

/** MainActivity.kt with the navigation bar following the app's light or dark. */
function patchMainActivity(src) {
  if (src.includes(BEGIN)) return src;
  if (!/\bclass MainActivity\b/.test(src)) throw new Error('with-system-look: no MainActivity class in MainActivity.kt');
  if (/\bfun\s+onNightModeChanged\s*\(/.test(src)) {
    throw new Error('with-system-look: MainActivity.kt already overrides onNightModeChanged');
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

/** The manifest with the main activity kept over a change of the font size. */
function patchManifest(manifest) {
  const activity = AndroidConfig.Manifest.getMainActivityOrThrow(manifest);
  const changes = (activity.$['android:configChanges'] ?? '').split('|').filter(Boolean);
  if (!changes.includes('fontScale')) activity.$['android:configChanges'] = [...changes, 'fontScale'].join('|');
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
