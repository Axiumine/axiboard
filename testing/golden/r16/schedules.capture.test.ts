// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Captures the legacy scheduled tasks (src/renderer/legacy/schedules.js: the
// list helpers, the menus, the chip, the launch and the dialog) into
// testing/golden/r16/__goldens__/schedules-*.json: per scenario, the dialog's
// normalized HTML after each step, the values the functions return, the
// window.api calls, what the page was told (context menu, launches, reloads),
// the confirm/alert calls and the console. Written when missing or with
// UPDATE_GOLDENS=1.
// Run: node --import tsx --test testing/golden/r16/schedules.capture.test.ts
/// <reference types="node" />
/// <reference lib="dom" />
process.env.TZ = 'UTC';

import { test } from 'node:test';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { createRequire } from 'node:module';
import { transformSync } from 'esbuild';
import { NOW, SCENARIOS, playScenario } from './schedules.fixtures';
import type { Golden } from '../types';

/** What the harness can normalize: HTML text, a node of the page, or nothing. */
const isHtmlInput = (v: unknown): v is string | Node | null | undefined => v === null || v === undefined || typeof v === 'string' || (typeof v === 'object' && 'nodeType' in v);
function htmlInput(v: unknown): string | Node | null | undefined {
  if (!isHtmlInput(v)) throw new TypeError('not a node or HTML text');
  return v;
}

const require = createRequire(__filename);
const golden: Golden = require('../index.js');
const legacyDir = path.join(__dirname, '../../../src/renderer/legacy');
// R23a: a helper the pages no longer load is read from testing/classic.
const { legacyOrClassic }: { legacyOrClassic(dir: string, ...parts: string[]): string } = createRequire(import.meta.url)('../../classic/pages.js');
const commonDir = path.join(__dirname, '../../../src/common');
// Without the legacy file (removed by R16 phase B) there is nothing to capture: the goldens stay as committed.
const skip = golden.missingDeps() || !fs.existsSync(legacyOrClassic(legacyDir, 'schedules.js'));

/** schedule-time.ts as the page loads it: a classic script, types stripped. */
const scheduleTime = (): string => transformSync(fs.readFileSync(path.join(commonDir, 'schedule-time.ts'), 'utf8'), { loader: 'ts' }).code;

const PAGE = '<!doctype html><html><body><script src="session-config.js"></script><script src="utils.js"></script><script src="schedules.js"></script></body></html>';

for (const [name, make] of Object.entries(SCENARIOS)) {
  test(`schedules legacy golden: ${name}`, { skip }, async () => {
    const scenario = make();
    const legacy = await golden.loadLegacy({
      html: PAGE,
      results: scenario.results,
      time: NOW,
      dialogs: { confirm: scenario.confirm ?? true },
      beforeScripts: (env) => {
        new vm.Script(scheduleTime()).runInContext(env.dom.getInternalVMContext());
      },
    });
    const steps = await playScenario(legacy, scenario, (element) => golden.normalizeHtml(htmlInput(element)));
    golden.expectGolden(`schedules-${name}`, { steps }, { dir: path.join(__dirname, '__goldens__') });
    legacy.close();
  });
}
