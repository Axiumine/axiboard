// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The second half of the project page's goldens: see project-page-golden.test.js.
const { test } = require('node:test');
const golden = require('../testing/golden');
const { SCENARIOS, GOLDENS, legacyProjectPage } = require('../testing/golden/r20b/scenarios');

const skip = golden.missingDeps(['jsdom']) || false;
const all = Object.entries(SCENARIOS);

for (const [name, run] of all.slice(Math.ceil(all.length / 2))) {
  test(`project page: ${name}`, { skip }, async () => {
    const out = await run(golden);
    // Written from the legacy scripts only; the TypeScript page is compared, never written.
    if (legacyProjectPage()) golden.expectGolden(`project-page-${name}`, out, { dir: GOLDENS });
    else golden.matchGolden(`project-page-${name}`, out, { dir: GOLDENS });
  });
}
