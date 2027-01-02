// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A third of the project page's goldens as tests. A process keeps the coverage of every page it ran, and all of them
// together outgrow its heap: test/project-page-golden-1.test.js to -3 run one third each.
'use strict';
const { test } = require('node:test');
const golden = require('..');
const { SCENARIOS, GOLDENS, legacyProjectPage } = require('./scenarios');

const THIRDS = 3;

/**
 * Registers the tests of one third of the scenarios, in their order.
 * @param {0 | 1 | 2} third
 */
function projectPageTests(third) {
  const skip = golden.missingDeps(['jsdom']) || false;
  const all = Object.entries(SCENARIOS);
  const size = Math.ceil(all.length / THIRDS);
  for (const [name, run] of all.slice(third * size, (third + 1) * size)) {
    test(`project page: ${name}`, { skip }, async () => {
      const out = await run(golden);
      // Written from the legacy scripts only; the TypeScript page is compared, never written.
      if (legacyProjectPage()) golden.expectGolden(`project-page-${name}`, out, { dir: GOLDENS });
      else golden.matchGolden(`project-page-${name}`, out, { dir: GOLDENS });
    });
  }
}

module.exports = { projectPageTests };
