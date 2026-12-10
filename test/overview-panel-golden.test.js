// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Session Overview's panel (the Sessions tab's controls) against its
// goldens: the search and its results bar, the sessions, filter, sort, group
// and layout controls, the + New session menu, the same panel in a project's
// "Filter & view" popover, what it asks of window.api and of the Overview. The
// goldens were written from the legacy session-overview-panel.js (phase A);
// once it is gone the TypeScript panel (views/overview/panel.ts) must give the
// same HTML, window.api calls, page calls and saved choices.
// Scenarios: testing/golden/r18a/panel-scenarios.js.
const { test } = require('node:test');
const golden = require('../testing/golden');
const { SCENARIOS } = require('../testing/golden/r18a/panel-scenarios');
const { GOLDENS, legacyPanel } = require('../testing/golden/r18a/panel-page');

const skip = golden.missingDeps(['jsdom']) || false;

for (const [name, run] of Object.entries(SCENARIOS)) {
  test(`overview panel: ${name}`, { skip }, async () => {
    const out = await run(golden);
    // Written from the legacy script only; the TypeScript panel is compared, never written.
    if (legacyPanel()) golden.expectGolden(`panel-${name}`, out, { dir: GOLDENS });
    else golden.matchGolden(`panel-${name}`, out, { dir: GOLDENS });
  });
}
