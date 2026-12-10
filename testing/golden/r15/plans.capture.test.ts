// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Captures the legacy Plans tab (src/renderer/legacy/plans-memory-view.js over
// plans-list.js and utils.js) into testing/golden/r15/__goldens__/plans-*.json:
// per scenario, the steps (the list's normalized HTML, the controls, the main
// area's viewers, the saved choices, what the page was told, the window.api
// calls, the dialogs and the console). Written when missing or with
// UPDATE_GOLDENS=1.
// Run: node testing/run-node-tests.mjs testing/golden/r15/plans.capture.test.ts
/// <reference types="node" />
/// <reference lib="dom" />
process.env.TZ = 'UTC';

import { test } from 'node:test';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { createRequire } from 'node:module';
import { NOW, PAGE_STUBS, SCENARIOS, pageHtml, playScenario } from './plans.fixtures';
import type { Env } from './plans.fixtures';

const require = createRequire(__filename);
const golden = require('../index.js');
const legacyDir = path.join(__dirname, '../../../src/renderer/legacy');
// R23a: a helper the pages no longer load is read from testing/classic.
const { legacyOrClassic } = createRequire(import.meta.url)('../../classic/pages.js') as { legacyOrClassic(dir: string, ...parts: string[]): string };
// Without the legacy file (removed by R15 phase B) there is nothing to capture: the goldens stay as committed.
const skip = golden.missingDeps() || !fs.existsSync(legacyOrClassic(legacyDir, 'plans-memory-view.js'));

for (const [name, make] of Object.entries(SCENARIOS)) {
  test(`plans legacy golden: ${name}`, { skip }, async () => {
    const scenario = make();
    const legacy = await golden.loadLegacy({
      html: pageHtml(['session-config.js', 'utils.js', 'plans-list.js', 'plans-memory-view.js']),
      results: scenario.results, localStorage: scenario.localStorage, time: NOW, dialogs: { confirm: scenario.confirm ?? true },
      beforeScripts: (env: { dom: { getInternalVMContext(): vm.Context } }) => {
        new vm.Script(PAGE_STUBS).runInContext(env.dom.getInternalVMContext());
      },
    });
    const steps = await playScenario(legacy as Env, scenario, value => golden.cloneArg(value));
    golden.expectGolden(`plans-${name}`, { steps }, { dir: path.join(__dirname, '__goldens__') });
    legacy.close();
  });
}
