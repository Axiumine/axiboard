// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Captures the legacy Files tab (src/renderer/legacy/files-view.js over
// files-list.js) into testing/golden/r13b/__goldens__/files-*.json, and the
// project note panel (note-panel.js) into note-*.json: per scenario, the steps
// (the list's normalized HTML, the viewers, the saved choices, what the page
// was told, the window.api calls, the dialogs and the console). Written when
// missing or with UPDATE_GOLDENS=1.
// Run: node testing/run-node-tests.mjs testing/golden/r13b/files.capture.test.ts
/// <reference types="node" />
/// <reference lib="dom" />
process.env.TZ = 'UTC';

import { test } from 'node:test';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { createRequire } from 'node:module';
import { FILES_SCENARIOS, NOTE_SCENARIOS, NOW, PAGE_STUBS, pageHtml, playScenario } from './files.fixtures';
import type { Scenario } from './files.fixtures';
import type { Golden } from '../types';

const require = createRequire(__filename);
const golden: Golden = require('../index.js');
const legacyDir = path.join(__dirname, '../../../src/renderer/legacy');
// R23a: a helper the pages no longer load is read from testing/classic.
const { legacyOrClassic }: { legacyOrClassic(dir: string, ...parts: string[]): string } = createRequire(import.meta.url)('../../classic/pages.js');
const GOLDENS = path.join(__dirname, '__goldens__');
// Without the legacy files (removed by R13b phase B) there is nothing to capture: the goldens stay as committed.
const skip = golden.missingDeps() || !fs.existsSync(legacyOrClassic(legacyDir, 'files-view.js')) || !fs.existsSync(legacyOrClassic(legacyDir, 'note-panel.js'));
const SCRIPTS = ['note-panel.js', 'files-list.js', 'files-view.js'];

function capture(prefix: string, scenarios: Record<string, () => Scenario>, roots: string[]): void {
  for (const [name, make] of Object.entries(scenarios)) {
    test(`${prefix} legacy golden: ${name}`, { skip }, async () => {
      const scenario = make();
      const legacy = await golden.loadLegacy({
        html: pageHtml(SCRIPTS),
        results: scenario.results,
        localStorage: scenario.localStorage,
        time: NOW,
        dialogs: { confirm: scenario.confirm ?? true },
        beforeScripts: (env) => {
          new vm.Script(PAGE_STUBS).runInContext(env.dom.getInternalVMContext());
        },
      });
      const steps = await playScenario(legacy, scenario, (value) => golden.cloneArg(value), roots);
      golden.expectGolden(`${prefix}-${name}`, { steps }, { dir: GOLDENS });
      legacy.close();
    });
  }
}

capture('files', FILES_SCENARIOS, ['#memory-content']);
capture('note', NOTE_SCENARIOS, ['.note-float', '#note-window-body', '#note-window-body-2']);
