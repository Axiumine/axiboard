// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Captures the legacy Node Knowledge tab as a whole (src/renderer/legacy/
// project-knowledge-view.js, -explore.js, -analysis.js, -lens.js, -agents.js and
// -links.js over the shared knowledge-model.js) into testing/golden/r9/__goldens__/
// knowledge-*.json: per scenario (knowledge.fixtures.ts), the view's normalized HTML
// after each step, the window.api calls, the dialogs, alerts and page actions the
// tab triggered, the Lens host and the focus. Written when missing or with
// UPDATE_GOLDENS=1.
// Run: node --import tsx --test testing/golden/r9/knowledge.capture.test.ts
/// <reference types="node" />
/// <reference lib="dom" />
process.env.TZ = 'UTC';

import { test } from 'node:test';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { SCENARIOS } from './knowledge.fixtures';
import { LEGACY_SCRIPTS, TIME, beforeScripts, createAnswers, createDriver, pageHtml, results } from './knowledge.page';
import type { Golden } from '../types';
import { must } from '../../must';

const require = createRequire(__filename);
const golden: Golden = require('../index.js');
const legacyDir = path.join(__dirname, '../../../src/renderer/legacy');
// R23a: a helper the pages no longer load is read from testing/classic.
const { legacyOrClassic }: { legacyOrClassic(dir: string, ...parts: string[]): string } = createRequire(import.meta.url)('../../classic/pages.js');
// Without the legacy files (removed by R9 phase B) there is nothing to capture: the goldens stay as committed.
const skip = golden.missingDeps() || LEGACY_SCRIPTS.some((file) => !fs.existsSync(legacyOrClassic(legacyDir, file)));

for (const [name, scenario] of Object.entries(SCENARIOS)) {
  test(`knowledge tab legacy golden: ${name}`, { skip }, async () => {
    const answers = createAnswers();
    const legacy = await golden.loadLegacy({
      html: pageHtml(LEGACY_SCRIPTS),
      results: results(answers),
      time: TIME,
      beforeScripts,
    });
    const { driver, steps } = createDriver(legacy, scenario.variant ?? 'full', answers);
    await scenario.run(driver);
    await golden.settle();
    driver.snap('end');
    if (legacy.errors.length) throw must(legacy.errors[0], 'the first error of the page');
    golden.expectGolden(`knowledge-${name}`, { steps }, { dir: path.join(__dirname, '__goldens__') });
    legacy.close();
  });
}
