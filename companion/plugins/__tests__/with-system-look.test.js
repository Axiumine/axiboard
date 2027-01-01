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

  it('turns the navigation bar’s buttons with the app’s light or dark', () => {
    const out = patchMainActivity(TEMPLATE);
    expect(times(out, 'override fun onNightModeChanged(mode: Int) {')).toBe(1);
    expect(out).toContain('isAppearanceLightNavigationBars = light');
    expect(out).toContain('Configuration.UI_MODE_NIGHT_YES');
    expect(out.trimEnd().endsWith('}')).toBe(true);
  });

  it('adds each import once, beside the display metrics plugin too', () => {
    const out = patchMainActivity(patchMetrics(TEMPLATE));
    for (const line of ['import android.content.res.Configuration', 'import android.graphics.Color', 'import android.os.Build', 'import androidx.core.view.WindowCompat']) {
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
    expect(() => patchMainActivity(TEMPLATE.replace('override fun onCreate', 'override fun onNightModeChanged(mode: Int) {}\n  override fun onCreate'))).toThrow(/onNightModeChanged/);
  });

  it('keeps the activity over a change of the font size, once', () => {
    const manifest = manifestWith({ 'android:configChanges': 'keyboard|uiMode' });
    expect(changesOf(patchManifest(manifest))).toBe('keyboard|uiMode|fontScale');
    expect(changesOf(patchManifest(manifest))).toBe('keyboard|uiMode|fontScale');
    expect(changesOf(patchManifest(manifestWith({})))).toBe('fontScale');
  });
});
