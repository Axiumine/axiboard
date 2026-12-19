// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// @ts-check
'use strict';
// The scenarios of the Session Overview's panel (panel-scenarios.js), one share
// of them per test file. Under V8's coverage every jsdom window a scenario opens
// stays in memory until the process ends (about 75 MB each, as the coverage keeps
// the feedback of every function it has seen), so 32 of them in one process run
// out of Node's default heap on a runner with 8 GB; four files of 8 do not.
const { test } = require('node:test');
const golden = require('../index');
const { SCENARIOS } = require('./panel-scenarios');
const { GOLDENS, legacyPanel } = require('./panel-page');

/** How many test files share the scenarios. */
const PARTS = 4;

/**
 * Registers the tests of share `part` (1 to PARTS): every PARTS-th scenario, from the part-th.
 * @param {number} part
 */
function definePanelSuite(part) {
  const skip = golden.missingDeps(['jsdom']) || false;
  Object.entries(SCENARIOS).forEach(([name, run], index) => {
    if (index % PARTS !== part - 1) return;
    test(`overview panel: ${name}`, { skip }, async () => {
      const out = await run(golden);
      // Written from the legacy script only; the TypeScript panel is compared, never written.
      if (legacyPanel()) golden.expectGolden(`panel-${name}`, out, { dir: GOLDENS });
      else golden.matchGolden(`panel-${name}`, out, { dir: GOLDENS });
    });
  });
}

module.exports = { definePanelSuite, PARTS };
