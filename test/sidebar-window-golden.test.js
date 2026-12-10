// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The sidebar attached and detached (sidebar-bridge.js, sidebar-undock.js, files-drop.js,
// sidebar-tips.js; later their rewrite) against its goldens: the second window and its page, the
// rail, pin, redock, the copy of the main window's look, overlay routing per window, listeners and
// lookups across the two windows, the drop zone and the tab tooltips. The goldens were written from
// the legacy scripts (phase A); once they are gone the rewrite must give the same HTML, window.api
// calls, stand-in calls, dialogs and saved choices (R21_WINDOW_CONVERTED=1 runs the rewrite beside
// the legacy files, see testing/golden/r21/window-page.js).
// Scenarios: testing/golden/r21/{window,drop,tips}-scenarios.js.
const { test } = require('node:test');
const golden = require('../testing/golden');
const { legacyWindowPage, GOLDENS } = require('../testing/golden/r21/window-page');

const skip = golden.missingDeps(['jsdom']) || false;
const GROUPS = [
  ['window', require('../testing/golden/r21/window-scenarios').SCENARIOS],
  ['drop', require('../testing/golden/r21/drop-scenarios').SCENARIOS],
  ['tips', require('../testing/golden/r21/tips-scenarios').SCENARIOS],
];

for (const [prefix, scenarios] of GROUPS) {
  for (const [name, run] of Object.entries(scenarios)) {
    test(`sidebar window: ${prefix}-${name}`, { skip }, async () => {
      const out = await run(golden);
      // Written from the legacy scripts only; the rewrite is compared, never written.
      if (legacyWindowPage()) golden.expectGolden(`${prefix}-${name}`, out, { dir: GOLDENS });
      else golden.matchGolden(`${prefix}-${name}`, out, { dir: GOLDENS });
    });
  }
}
