// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Captures the legacy "New squad" dialog (src/renderer/legacy/squad-dialog.js)
// into testing/golden/r16/__goldens__/squad-*.json: per scenario, the dialog's
// normalized HTML after each step, the values its functions return, the
// window.api calls, the reloads of the projects and the alert calls.
// Written when missing or with UPDATE_GOLDENS=1.
// Run: node --import tsx --test testing/golden/r16/squad.capture.test.ts
/// <reference types="node" />
/// <reference lib="dom" />
process.env.TZ = 'UTC';

import { test } from 'node:test';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { createRequire } from 'node:module';
import { transformSync } from 'esbuild';
import { SCENARIOS, playScenario } from './squad.fixtures';
import type { Env } from './schedules.fixtures';

const require = createRequire(__filename);
const golden = require('../index.js');
const legacyDir = path.join(__dirname, '../../../src/renderer/legacy');
// R23a: a helper the pages no longer load is read from testing/classic.
const { legacyOrClassic } = createRequire(import.meta.url)('../../classic/pages.js') as { legacyOrClassic(dir: string, ...parts: string[]): string };
const commonDir = path.join(__dirname, '../../../src/common');
// Without the legacy file (removed by R16 phase B) there is nothing to capture: the goldens stay as committed.
const skip = golden.missingDeps() || !fs.existsSync(legacyOrClassic(legacyDir, 'squad-dialog.js'));

/** squad-presets.ts as the page loads it: a classic script, types stripped. */
const squadPresets = (): string => transformSync(fs.readFileSync(path.join(commonDir, 'squad-presets.ts'), 'utf8'), { loader: 'ts' }).code;

const PAGE = '<!doctype html><html><body><script src="session-config.js"></script><script src="utils.js"></script><script src="squad-dialog.js"></script></body></html>';

for (const [name, make] of Object.entries(SCENARIOS)) {
  test(`squad legacy golden: ${name}`, { skip }, async () => {
    const scenario = make();
    const legacy = await golden.loadLegacy({
      html: PAGE, results: scenario.results, time: Date.UTC(2026, 0, 1, 12),
      beforeScripts: (env: { dom: { getInternalVMContext(): vm.Context } }) => {
        new vm.Script(squadPresets()).runInContext(env.dom.getInternalVMContext());
      },
    });
    const steps = await playScenario(legacy as Env, scenario);
    golden.expectGolden(`squad-${name}`, { steps }, { dir: path.join(__dirname, '__goldens__') });
    legacy.close();
  });
}
