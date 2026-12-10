// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The task runner (src/renderer/views/task-runner: the task buttons, the popover
// with its React body, the task log view over a fake xterm, run / restart / stop)
// on a page, in the scenarios of testing/golden/r17/task-runner.scenarios.js: the
// normalized popover, buttons, header and terminals, the window.api calls, what the
// runner asks of the page's other scripts and the fake xterm, and its state after
// each step. The goldens (testing/golden/r17/__goldens__/task-runner-*.json) were
// captured from the classic script task-runner.js before it was deleted (commit
// 13985c6e); the module is held to them.
const test = require('node:test');
const path = require('node:path');
const golden = require('../testing/golden');
const { SCENARIOS, runScenario } = require('../testing/golden/r17/task-runner.scenarios');

const skip = golden.missingDeps() || false;
const dir = path.join(__dirname, '../testing/golden/r17/__goldens__');

for (const name of Object.keys(SCENARIOS)) {
  test(`task runner: ${name}`, { skip }, async () => {
    golden.matchGolden(`task-runner-${name}`, await runScenario(name), { dir });
  });
}
