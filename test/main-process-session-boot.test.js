// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
const test = require('node:test');
const assert = require('node:assert/strict');
const { runScenarios } = require('../testing/main-process/run-scenarios');

// main.ts started under Electron as Node; the scenarios are in testing/main-process.
test('main.ts: what the session boot hands to its parts', () => {
  const run = runScenarios('session-boot.scenarios.js');
  assert.equal(run.status, 0, run.report);
});
