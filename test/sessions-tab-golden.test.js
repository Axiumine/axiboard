// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A project's Sessions tab (sessions-tab.js and, after its conversion, the
// TypeScript module) against its goldens: Split and Cards per project, the bar
// (switch, Add to split, sort, direction, the "Filter & view" badge, Re-sort, the
// buttons of the session in focus, Stop N running), the Filter & view popover
// (outside press, Esc), and dragging a session into the split (row arming,
// dragstart, dragover with the hint, drop). The goldens were written from the
// legacy script (phase A); once it is gone the module must give the same HTML,
// window.api calls, page calls, state and saved prefs.
// Scenarios: testing/golden/r18b/sessions-tab-scenarios.js.
const { test } = require('node:test');
const golden = require('../testing/golden');
const { SCENARIOS, GOLDENS, legacySessionsTab } = require('../testing/golden/r18b/sessions-tab-scenarios');

const skip = golden.missingDeps(['jsdom']) || false;

for (const [name, run] of Object.entries(SCENARIOS)) {
  test(`sessions tab: ${name}`, { skip }, async () => {
    const out = await run(golden);
    // Written from the legacy script only; the TypeScript module is compared, never written.
    if (legacySessionsTab()) golden.expectGolden(`sessions-tab-${name}`, out, { dir: GOLDENS });
    else golden.matchGolden(`sessions-tab-${name}`, out, { dir: GOLDENS });
  });
}
