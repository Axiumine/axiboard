// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
const test = require('node:test');
const assert = require('node:assert/strict');
const { runScenarios } = require('../testing/main-process/run-scenarios');

// src/main/main.ts as Axiboard Server runs it, under Electron as Node, with a fake electron (testing/main-process/boot.js).
test('main.ts: the voice scenarios of Axiboard Server pass', () => {
  const run = runScenarios('server-voice.scenarios.js');
  assert.equal(run.status, 0, run.report);
});
