// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Captures the legacy session file panel (src/renderer/legacy/file-panel.js
// over the viewers' globals, EditorTabs and the file entry menu) into
// testing/golden/r13b/__goldens__/file-panel-*.json: per scenario, the steps (the
// terminal area's normalized HTML, the window.api calls, what the page was told,
// the saved state and the console). Written when missing or with UPDATE_GOLDENS=1.
// Run: node testing/run-node-tests.mjs testing/golden/r13b/file-panel.capture.test.ts
/// <reference types="node" />
/// <reference lib="dom" />
process.env.TZ = 'UTC';

import { test } from 'node:test';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { createRequire } from 'node:module';
import { NOW, PAGE_STUBS, SCENARIOS, playScenario } from './file-panel.fixtures';
import type { Golden } from '../types';

/** What the harness can normalize: HTML text, a node of the page, or nothing. */
const isHtmlInput = (v: unknown): v is string | Node | null | undefined => v === null || v === undefined || typeof v === 'string' || (typeof v === 'object' && 'nodeType' in v);
function htmlInput(v: unknown): string | Node | null | undefined {
  if (!isHtmlInput(v)) throw new TypeError('not a node or HTML text');
  return v;
}

const require = createRequire(__filename);
const golden: Golden = require('../index.js');
const { viewerScript }: typeof import('../../viewer-classic.js') = require('../../viewer-classic.js');
const legacyDir = path.join(__dirname, '../../../src/renderer/legacy');
// R23a: a helper the pages no longer load is read from testing/classic.
const { legacyOrClassic }: { legacyOrClassic(dir: string, ...parts: string[]): string } = createRequire(import.meta.url)('../../classic/pages.js');
// Without the legacy file (removed by R13b phase B) there is nothing to capture: the goldens stay as committed.
const skip = golden.missingDeps() || !fs.existsSync(legacyOrClassic(legacyDir, 'file-panel.js'));

const page = (): string => golden.legacyPageHtml('index').replace('</body>', '<script src="file-panel.js"></script></body>');

for (const [name, make] of Object.entries(SCENARIOS)) {
  test(`file panel legacy golden: ${name}`, { skip }, async () => {
    const scenario = make();
    const legacy = await golden.loadLegacy({
      html: page(),
      results: scenario.results,
      localStorage: scenario.localStorage,
      time: NOW,
      beforeScripts: (env) => {
        const context = env.dom.getInternalVMContext();
        new vm.Script(viewerScript({ install: ['installViewer'] })).runInContext(context);
        new vm.Script(PAGE_STUBS).runInContext(context);
      },
    });
    const steps = await playScenario(legacy, scenario, (element) => golden.normalizeHtml(htmlInput(element)));
    golden.expectGolden(`file-panel-${name}`, { steps }, { dir: path.join(__dirname, '__goldens__') });
    legacy.close();
  });
}
