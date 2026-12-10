// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The + and ⋯ of the Session Overview's group headers (session-overview-groups.js
// and, after its conversion, the TypeScript module) against their goldens: which
// groups have them, + (folder popover, project menu), ⋯ and the right click
// (folder, worktree, project), collapsing, redraws and unmounting. The goldens
// were written from the legacy script (phase A); once it is gone the module must
// give the same HTML, window.api calls, page calls, state and saved prefs.
// Scenarios: testing/golden/r18b/groups-scenarios.js.
const { test } = require('node:test');
const golden = require('../testing/golden');
const { SCENARIOS, GOLDENS, legacyGroups } = require('../testing/golden/r18b/groups-scenarios');

const skip = golden.missingDeps(['jsdom']) || false;

for (const [name, run] of Object.entries(SCENARIOS)) {
  test(`overview groups: ${name}`, { skip }, async () => {
    const out = await run(golden);
    // Written from the legacy script only; the TypeScript module is compared, never written.
    if (legacyGroups()) golden.expectGolden(`groups-${name}`, out, { dir: GOLDENS });
    else golden.matchGolden(`groups-${name}`, out, { dir: GOLDENS });
  });
}
