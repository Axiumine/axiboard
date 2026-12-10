// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The project page shell (projects-view.js from "Main area: which project view to show" to the
// end, and project-window.js; after their conversion, the TypeScript modules under
// views/project-page/) against its goldens: routing between the project's views, working mode,
// folder git, the Overview page and its tab bar, the project window, track cards, Plan and Todos,
// the side cards, Settings and the Move popover. The goldens were written from the legacy
// scripts (phase A); once they are gone the TypeScript page must give the same HTML, window.api
// calls, stand-in calls, dialogs and saved choices. R20B_CONVERTED=1 runs the converted island
// beside the legacy file for what it publishes (see testing/golden/r20b/project-page.js).
// Scenarios: testing/golden/r20b/scenarios.js.
const { test } = require('node:test');
const golden = require('../testing/golden');
const { SCENARIOS, GOLDENS, legacyProjectPage } = require('../testing/golden/r20b/scenarios');

const skip = golden.missingDeps(['jsdom']) || false;

for (const [name, run] of Object.entries(SCENARIOS)) {
  test(`project page: ${name}`, { skip }, async () => {
    const out = await run(golden);
    // Written from the legacy scripts only; the TypeScript page is compared, never written.
    if (legacyProjectPage()) golden.expectGolden(`project-page-${name}`, out, { dir: GOLDENS });
    else golden.matchGolden(`project-page-${name}`, out, { dir: GOLDENS });
  });
}
