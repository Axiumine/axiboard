/** @jest-environment node */
// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
const app = require('../../app.json');
const { patchMainActivity, patchManifest } = require('../with-system-look');
const { patchMainActivity: patchMetrics } = require('../with-display-metrics');

// The MainActivity.kt that `expo prebuild` makes (SDK 58), cut to what the plugin reads.
const TEMPLATE = `package com.example.app

import android.os.Build
import android.os.Bundle

import com.facebook.react.ReactActivity

class MainActivity : ReactActivity() {
  override fun onCreate(savedInstanceState: Bundle?) {
    super.onCreate(null)
  }
}
`;

const manifestWith = (attributes) => ({ manifest: { application: [{ $: {}, activity: [{ $: { 'android:name': '.MainActivity', ...attributes } }] }] } });
const changesOf = (manifest) => manifest.manifest.application[0].activity[0].$['android:configChanges'];
const times = (src, line) => src.split('\n').filter((l) => l.trim() === line).length;

describe('the system look plugin', () => {
  it('is one of the app’s plugins', () => {
    expect(app.expo.plugins).toContain('./plugins/with-system-look');
  });

  it('keeps the bars to what the app wants, before each frame', () => {
    const out = patchMainActivity(TEMPLATE);
    expect(times(out, 'override fun onAttachedToWindow() {')).toBe(1);
    expect(out).toContain('window.decorView.viewTreeObserver.addOnPreDrawListener {');
    expect(out).not.toContain('onNightModeChanged');
    expect(out.trimEnd().endsWith('}')).toBe(true);
  });

  it('tells Android’s insets controller both bars: the status bar as the app asked, the navigation bar as its light or dark', () => {
    const out = patchMainActivity(TEMPLATE);
    // The old flags are dropped once anything used the controller: only what it is told shows.
    expect(out).toContain('window.insetsController?.setSystemBarsAppearance(status or navigation, both)');
    expect(out).toContain('val status = if (flags.isAppearanceLightStatusBars)');
    expect(out).toContain('val navigation = if (light)');
    // The app's own wish first: a change of overlays gives the resources Android's light or dark back.
    expect(out).toContain('val asked = AppCompatDelegate.getDefaultNightMode()');
    expect(out).toContain('asked == AppCompatDelegate.MODE_NIGHT_YES');
    expect(out).toContain('asked != AppCompatDelegate.MODE_NIGHT_NO && system == Configuration.UI_MODE_NIGHT_YES');
    // Before Android 11 the old flags are all there is.
    expect(out).toContain('flags.isAppearanceLightNavigationBars = light');
  });

  it('writes the old flag only when it differs, or each frame would ask for the next one', () => {
    // On Android 8 to 10 androidx adds a window flag with each write, which asks for a new layout: a loop at idle.
    const writes = patchMainActivity(TEMPLATE)
      .split('\n')
      .filter((line) => line.includes('flags.isAppearanceLightNavigationBars = '));
    expect(writes.map((line) => line.trim())).toEqual(['if (flags.isAppearanceLightNavigationBars != light) flags.isAppearanceLightNavigationBars = light']);
  });

  it('tells a dialog’s window the navigation bar as it takes the focus', () => {
    const out = patchMainActivity(TEMPLATE);
    expect(out).toContain('addOnWindowFocusChangeListener { focused ->');
    expect(out).toContain('WindowInspector.getGlobalWindowViews()');
    expect(out).toContain('if (view !== window.decorView) view.windowInsetsController?.setSystemBarsAppearance(navigation, WindowInsetsController.APPEARANCE_LIGHT_NAVIGATION_BARS)');
  });

  it('adds each import once, beside the display metrics plugin too', () => {
    const out = patchMainActivity(patchMetrics(TEMPLATE));
    for (const line of ['import android.content.res.Configuration', 'import android.graphics.Color', 'import android.os.Build', 'import android.view.WindowInsetsController', 'import android.view.inspector.WindowInspector', 'import androidx.appcompat.app.AppCompatDelegate', 'import androidx.core.view.WindowCompat']) {
      expect(times(out, line)).toBe(1);
    }
    expect(times(out, 'override fun onConfigurationChanged(newConfig: Configuration) {')).toBe(1);
  });

  it('changes nothing the second time', () => {
    const once = patchMainActivity(TEMPLATE);
    expect(patchMainActivity(once)).toBe(once);
  });

  it('fails loudly on a MainActivity it does not know how to change', () => {
    expect(() => patchMainActivity('package com.example.app\n')).toThrow(/MainActivity/);
    expect(() => patchMainActivity(TEMPLATE.replace('override fun onCreate', 'override fun onAttachedToWindow() {}\n  override fun onCreate'))).toThrow(/onAttachedToWindow/);
  });

  it('keeps the activity over a change of the font size or of the display size, once', () => {
    const manifest = manifestWith({ 'android:configChanges': 'keyboard|uiMode' });
    expect(changesOf(patchManifest(manifest))).toBe('keyboard|uiMode|fontScale|density');
    expect(changesOf(patchManifest(manifest))).toBe('keyboard|uiMode|fontScale|density');
    expect(changesOf(patchManifest(manifestWith({})))).toBe('fontScale|density');
  });
});
