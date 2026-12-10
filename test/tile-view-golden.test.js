// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Session tab's split panes (tile-view) against their goldens: layouts of
// 1 to 12 panes, focus, Maximize, Remove from split, a divider dragged, drops
// and Split, the pane headers, the focus keys, exits and re-keys, the buttons
// of #terminal-header, a blocked view. The goldens were written from the legacy
// tile-view.js (phase A); once it is gone the TypeScript view must give the
// same HTML, window.api calls, page calls, state and saved layouts.
// Scenarios: testing/golden/r17/tile-view-scenarios.js.
const { test } = require('node:test');
const golden = require('../testing/golden');
const { SCENARIOS, GOLDENS, legacyTileView } = require('../testing/golden/r17/tile-view-scenarios');

const skip = golden.missingDeps(['jsdom']) || false;

for (const [name, run] of Object.entries(SCENARIOS)) {
  test(`tile view: ${name}`, { skip }, async () => {
    const out = await run(golden);
    // Written from the legacy script only; the TypeScript view is compared, never written.
    if (legacyTileView()) golden.expectGolden(`tiles-${name}`, out, { dir: GOLDENS });
    else golden.matchGolden(`tiles-${name}`, out, { dir: GOLDENS });
  });
}
