// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The main window's side of the session windows (session-window-host.js and,
// after its conversion, the TypeScript module) against its goldens: the gate,
// Open in new window and the menu items, the shadow and its placeholder, owner
// changes ('window', 'main', 'returning'), the panes that come back (into a main
// layout, the overview dock, a layout of their own), the reattach with its replay
// and resize, a session window's starts, process exits and the re-keys it
// remembers. The goldens were written from the legacy script (phase A); once it
// is gone the module must give the same HTML, window.api calls, page calls, state
// and saved data.
// Scenarios: testing/golden/r19/session-window-host-scenarios.js.
const { test } = require('node:test');
const golden = require('../testing/golden');
const { SCENARIOS, GOLDENS, legacySessionWindowHost } = require('../testing/golden/r19/session-window-host-scenarios');

const skip = golden.missingDeps(['jsdom']) || false;

for (const [name, run] of Object.entries(SCENARIOS)) {
  test(`session window host: ${name}`, { skip }, async () => {
    const out = await run(golden);
    // Written from the legacy script only; the module is compared, never written.
    if (legacySessionWindowHost()) golden.expectGolden(`session-window-host-${name}`, out, { dir: GOLDENS });
    else golden.matchGolden(`session-window-host-${name}`, out, { dir: GOLDENS });
  });
}
