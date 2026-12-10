// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Session Overview page (session-overview.js and, after its conversion, the
// TypeScript modules) against its goldens: open, close and toggle with 0, 1, 3
// and 12 sessions, statuses, selection by click and keys, Maximize, paging,
// filters, sort, groups, sizes, a project's scope, the refresh timer,
// showSession while open, onAppRestored, terminals coming and going, the card
// menus, the header, closed cards, the dock beside the cards and the saved
// choices. The goldens were written from the legacy session-overview.js
// (phase A); once it is gone the TypeScript Overview must give the same HTML,
// window.api calls, page calls, state and saved prefs.
// Scenarios and the ordering pitfalls note: testing/golden/r18a/overview-scenarios.js.
const { test } = require('node:test');
const golden = require('../testing/golden');
const { SCENARIOS, GOLDENS, legacyOverview } = require('../testing/golden/r18a/overview-scenarios');

const skip = golden.missingDeps(['jsdom']) || false;

for (const [name, run] of Object.entries(SCENARIOS)) {
  test(`overview page: ${name}`, { skip }, async () => {
    const out = await run(golden);
    // Written from the legacy script only; the TypeScript Overview is compared, never written.
    if (legacyOverview()) golden.expectGolden(`overview-${name}`, out, { dir: GOLDENS });
    else golden.matchGolden(`overview-${name}`, out, { dir: GOLDENS });
  });
}
