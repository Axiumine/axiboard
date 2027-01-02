// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// @ts-check
'use strict';
// Declares the tests of a quarter of the scenarios of the project page: every fourth one, from `part`.
const { test } = require('node:test');
const golden = require('..');
const { SCENARIOS, GOLDENS, legacyProjectPage } = require('./scenarios');

const skip = golden.missingDeps(['jsdom']) || false;

/** @param {0 | 1 | 2 | 3} part */
module.exports = (part) => {
  for (const [name, run] of Object.entries(SCENARIOS).filter((_, index) => index % 4 === part)) {
    test(`project page: ${name}`, { skip }, async () => {
      const out = await run(/** @type {import('./types').Golden} */ (/** @type {unknown} */ (golden)));
      // Written from the legacy scripts only; the TypeScript page is compared, never written.
      if (legacyProjectPage()) golden.expectGolden(`project-page-${name}`, out, { dir: GOLDENS });
      else golden.matchGolden(`project-page-${name}`, out, { dir: GOLDENS });
    });
  }
};
