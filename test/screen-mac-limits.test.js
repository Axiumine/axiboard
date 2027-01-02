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
// The release runs them before it builds the app for the Mac, on a computer
// where nobody may be logged in: what such a Mac cannot try is left out, one
// thing at a time, and said. A limit that does not hold stops the release.
// The program itself is tried by screen-mac-program.test.js, which a release does not run.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const skip = process.platform === 'darwin' && ['1', 'limits'].includes(process.env.AXIBOARD_TEST_SCREEN ?? '') ? false : 'only on a Mac, with AXIBOARD_TEST_SCREEN=limits';
const SCREEN = path.join(__dirname, '..', 'mac', 'screen');
const HANDS = path.join(__dirname, '..', 'src', 'main', 'hands');
const MINUTE = 60_000;

/**
 * Runs a program to its end, or ends it: node:test's own limit does not stop one that is waited for like this. What it said is in the failure.
 * @param {string} file
 * @param {string[]} args
 * @param {number} minutes
 */
function run(file, args, minutes) {
  const { status, signal, error, stdout, stderr } = spawnSync(file, args, { encoding: 'utf8', timeout: minutes * MINUTE, killSignal: 'SIGKILL' });
  assert.equal(status, 0, `${path.basename(file)} ended with ${error?.message ?? signal ?? status}, after:\n${stdout}${stderr}`);
  return stdout;
}

test('its limits hold', { skip }, (t) => {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'screen-limits-'));
  try {
    const tests = path.join(folder, 'tests');
    const files = ['Frames', 'Messages', 'HandsMessages', 'PrivateApps', 'NeverApps', 'Acts', 'Hands', 'Phones', 'PhonesMessages', 'PhoneFiles', 'Desk'].map((name) => path.join(SCREEN, 'source', `${name}.swift`));
    run('/usr/bin/xcrun', ['swiftc', '-swift-version', '5', '-j4', '-module-name', 'AxiboardScreen', '-target', 'arm64-apple-macos14.0', ...files, ...['main', 'HandsTests', 'PhonesTests'].map((name) => path.join(SCREEN, 'tests', `${name}.swift`)), '-o', tests], 10);
    const said = run(tests, [HANDS], 2);
    assert.match(said, /^all passed$/m);
    for (const [, what] of said.matchAll(/^SKIPPED (.+)$/gm)) {
      if (process.env.GITHUB_ACTIONS === 'true') console.log(`::warning::Axiboard Screen, not tried here: ${what}`);
      else t.diagnostic(`not tried here: ${what}`);
    }
  } finally {
    fs.rmSync(folder, { recursive: true, force: true });
  }
});
