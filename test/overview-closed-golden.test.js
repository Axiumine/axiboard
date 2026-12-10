// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The closed sessions' cards of the Session Overview (session-overview-closed.js
// and, after its conversion, the TypeScript module) against their goldens:
// closed 0 / 1 / many, Include closed and a search, the previews (batches,
// retry, failures, `modified`), Resume, the menus, "+ N older", the keys, pruning
// and unmounting. The goldens were written from the legacy script (phase A);
// once it is gone the module must give the same HTML, window.api calls, page
// calls, state and saved prefs.
// Scenarios: testing/golden/r18b/closed-scenarios.js.
const { test } = require('node:test');
const golden = require('../testing/golden');
const { SCENARIOS, GOLDENS, legacyClosed } = require('../testing/golden/r18b/closed-scenarios');

const skip = golden.missingDeps(['jsdom']) || false;

for (const [name, run] of Object.entries(SCENARIOS)) {
  test(`overview closed cards: ${name}`, { skip }, async () => {
    const out = await run(golden);
    // Written from the legacy script only; the TypeScript module is compared, never written.
    if (legacyClosed()) golden.expectGolden(`closed-${name}`, out, { dir: GOLDENS });
    else golden.matchGolden(`closed-${name}`, out, { dir: GOLDENS });
  });
}
