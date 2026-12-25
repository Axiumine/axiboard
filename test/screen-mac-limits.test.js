// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The limits of the program that sees the screen of a Mac, and uses its mouse
// and keyboard (mac/screen/source), tried by its own tests (mac/screen/tests) on
// a screen, a mouse and a keyboard that are made up: no
// permission, no window, no question to anyone, and a clock of their own. They
// take a Mac with Xcode's tools and a few seconds, so only when asked:
//
//   AXIBOARD_TEST_SCREEN=limits node testing/run-node-tests.mjs test/screen-mac-limits.test.js
//
// The release runs them before it builds the app for the Mac. The program
// itself is tried by screen-mac-program.test.js, which a release does not run.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { execFileSync, spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const skip = process.platform === 'darwin' && ['1', 'limits'].includes(process.env.AXIBOARD_TEST_SCREEN ?? '') ? false : 'only on a Mac, with AXIBOARD_TEST_SCREEN=limits';
const SCREEN = path.join(__dirname, '..', 'mac', 'screen');

test('its limits hold', { skip }, () => {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'screen-limits-'));
  try {
    const tests = path.join(folder, 'tests');
    const files = ['Frames', 'Messages', 'HandsMessages', 'PrivateApps', 'NeverApps', 'Acts', 'Hands', 'Desk'].map(name => path.join(SCREEN, 'source', `${name}.swift`));
    execFileSync('/usr/bin/xcrun', ['swiftc', '-swift-version', '5', '-j4', '-module-name', 'AxiboardScreen', '-target', 'arm64-apple-macos14.0', ...files, ...['main', 'HandsTests'].map(name => path.join(SCREEN, 'tests', `${name}.swift`)), '-o', tests], { stdio: 'inherit' });
    const { status, stdout } = spawnSync(tests, [path.join(__dirname, '..', 'src', 'main', 'hands')], { encoding: 'utf8' });
    assert.equal(status, 0, stdout);
  } finally {
    fs.rmSync(folder, { recursive: true, force: true });
  }
});
