/** @jest-environment node */
// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { describe, expect, it } = require('@jest/globals');

// react-native-keyboard-controller takes React Native's place as the module behind <StatusBar> on Android, and wrote only
// the old flag of the decor view, which Android 11+ drops once anything has used the window's insets controller: after a
// change of theme the status bar kept its icons until the app was stopped. patches/react-native-keyboard-controller+*.patch
// makes it ask both ways, each time. Kotlin cannot run here: the test reads the source that the build compiles.

const FILE = 'android/src/main/java/com/reactnativekeyboardcontroller/modules/statusbar/StatusBarManagerCompatModuleImpl.kt';
const source = readFileSync(join(require.resolve('react-native-keyboard-controller/package.json'), '..', FILE), 'utf8');
/** The body of `setStyle`, without its comments. */
const setStyle = /fun setStyle\(style: String\) \{\n([\s\S]*?)\n {2}\}\n/.exec(source)[1].replace(/\/\/.*/g, '');

describe('the status bar’s icons on Android', () => {
  it('are asked of React Native each time, for the window and the open dialogs', () => {
    expect(setStyle.trimStart().startsWith('original.setStyle(style)')).toBe(true);
    expect(setStyle).not.toContain('return');
  });

  it('are written in the old flag too, each time, which androidx reads back', () => {
    expect(setStyle).toContain('getController()?.isAppearanceLightStatusBars = style == "dark-content"');
    expect(setStyle).not.toContain('isEnabled()');
  });
});
