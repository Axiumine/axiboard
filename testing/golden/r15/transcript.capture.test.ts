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

import { test } from 'node:test';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { createRequire } from 'node:module';
import { LEGACY_SCRIPTS, NOW, PAGE_STUBS, SCENARIOS, playScenario } from './transcript.fixtures';
import type { Env } from './transcript.fixtures';

const require = createRequire(__filename);
const golden = require('../index.js');
const legacyDir = path.join(__dirname, '../../../src/renderer/legacy');
// R23a: a helper the pages no longer load is read from testing/classic.
const { legacyOrClassic } = createRequire(import.meta.url)('../../classic/pages.js') as { legacyOrClassic(dir: string, ...parts: string[]): string };
// Without the legacy files (removed by R15 phase B) there is nothing to capture: the goldens stay as committed.
const skip = golden.missingDeps() || !fs.existsSync(legacyOrClassic(legacyDir, 'jsonl-viewer.js'));

const page = (): string => golden.legacyPageHtml('index').replace('</body>', `${LEGACY_SCRIPTS.map(src => `<script src="${src}"></script>`).join('')}</body>`);

for (const [name, make] of Object.entries(SCENARIOS)) {
  test(`transcript legacy golden: ${name}`, { skip }, async () => {
    const scenario = make();
    const legacy = await golden.loadLegacy({
      html: page(), results: scenario.results, time: NOW,
      beforeScripts: (env: { dom: { getInternalVMContext(): vm.Context } }) => {
        new vm.Script(PAGE_STUBS).runInContext(env.dom.getInternalVMContext());
      },
    });
    const steps = await playScenario(legacy as Env, scenario, element => golden.normalizeHtml(element));
    golden.expectGolden(name, { steps }, { dir: path.join(__dirname, '__goldens__') });
    legacy.close();
  });
}
