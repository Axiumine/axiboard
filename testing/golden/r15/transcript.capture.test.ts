// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Captures the legacy message viewer and stopped session panel
// (src/renderer/legacy/message-search.js, jsonl-viewer.js, stopped-session.js)
// into testing/golden/r15/__goldens__/transcript-*.json: per scenario, the
// viewer's normalized HTML after each step, the window.api calls, what the page
// was told (setActiveSession, openSession...), the search highlights, the scroll
// and the console. Written when missing or with UPDATE_GOLDENS=1.
// Run: node --import tsx --test testing/golden/r15/transcript.capture.test.ts
/// <reference types="node" />
/// <reference lib="dom" />
process.env.TZ = 'UTC';

import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { LEGACY_SCRIPTS, NOW, PAGE_STUBS, SCENARIOS, playScenario } from './transcript.fixtures';
import { captureTest, golden, legacyOrClassic } from '../capture';

/** What the harness can normalize: HTML text, a node of the page, or nothing. */
const isHtmlInput = (v: unknown): v is string | Node | null | undefined => v === null || v === undefined || typeof v === 'string' || (typeof v === 'object' && 'nodeType' in v);
function htmlInput(v: unknown): string | Node | null | undefined {
  if (!isHtmlInput(v)) throw new TypeError('not a node or HTML text');
  return v;
}

const legacyDir = path.join(__dirname, '../../../src/renderer/legacy');
// Without the legacy files (removed by R15 phase B) there is nothing to capture: the goldens stay as committed.
const skip = golden.missingDeps() || !fs.existsSync(legacyOrClassic(legacyDir, 'jsonl-viewer.js'));

const page = (): string => {
  const scripts = LEGACY_SCRIPTS.map((src) => `<script src="${src}"></script>`).join('');
  return golden.legacyPageHtml('index').replace('</body>', `${scripts}</body>`);
};

for (const [name, make] of Object.entries(SCENARIOS)) {
  captureTest(`transcript legacy golden: ${name}`, { skip }, async () => {
    const scenario = make();
    const legacy = await golden.loadLegacy({
      html: page(),
      results: scenario.results,
      time: NOW,
      beforeScripts: (env) => {
        new vm.Script(PAGE_STUBS).runInContext(env.dom.getInternalVMContext());
      },
    });
    const steps = await playScenario(legacy, scenario, (element) => golden.normalizeHtml(htmlInput(element)));
    golden.expectGolden(name, { steps }, { dir: path.join(__dirname, '__goldens__') });
    legacy.close();
  });
}
