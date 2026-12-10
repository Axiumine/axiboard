// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Session Overview's dock (session-overview-dock) against its goldens: 1, 2
// and 3 sessions docked beside the cards, undock, a divider dragged, Maximize,
// the pane headers, focus and its keys, the dock's menus, the dock saved in
// overview.prefs.v1 (and a project's own), exits, re-keys and the page closing.
// The goldens were written from the legacy session-overview-dock.js (phase A);
// once it is gone the TypeScript dock must give the same HTML, window.api
// calls, page calls, state and saved prefs.
// Scenarios: testing/golden/r18a/dock-scenarios.js.
const { test } = require('node:test');
const golden = require('../testing/golden');
const { SCENARIOS, GOLDENS, legacyDock } = require('../testing/golden/r18a/dock-scenarios');

const skip = golden.missingDeps(['jsdom']) || false;

for (const [name, run] of Object.entries(SCENARIOS)) {
  test(`overview dock: ${name}`, { skip }, async () => {
    const out = await run(golden);
    // Written from the legacy script only; the TypeScript dock is compared, never written.
    if (legacyDock()) golden.expectGolden(`dock-${name}`, out, { dir: GOLDENS });
    else golden.matchGolden(`dock-${name}`, out, { dir: GOLDENS });
  });
}
