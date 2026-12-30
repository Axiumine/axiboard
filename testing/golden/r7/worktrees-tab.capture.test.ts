// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Captures the legacy Worktrees tab as a whole (src/renderer/legacy/project-worktrees-view.js:
// renderProjectWorktreesTab, paintWorktreesTab, paintWorktreeList, wtPaintTabs over
// git-repo-tabs.js, applyWorktreeSessionCounts, the window focus refresh) into
// testing/golden/r7/__goldens__/worktrees-tab-*.json: per scenario
// (worktrees-tab.fixtures.ts), the view's normalized HTML after each step, the
// window.api calls, the menus and dialogs the tab opened, and its state.
// Written when missing or with UPDATE_GOLDENS=1.
// Run: node --import tsx --test testing/golden/r7/worktrees-tab.capture.test.ts
/// <reference types="node" />
/// <reference lib="dom" />
process.env.TZ = 'UTC';

import { test } from 'node:test';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { SCENARIOS } from './worktrees-tab.fixtures';
import { LEGACY_SCRIPTS, TIME, beforeScripts, createAnswers, createDriver, pageHtml, results } from './worktrees-tab.page';
import type { Golden } from '../types';
import { must } from '../../must';

const require = createRequire(__filename);
const golden: Golden = require('../index.js');
const legacyDir = path.join(__dirname, '../../../src/renderer/legacy');
// R23a: a helper the pages no longer load is read from testing/classic.
const { legacyOrClassic }: { legacyOrClassic(dir: string, ...parts: string[]): string } = createRequire(import.meta.url)('../../classic/pages.js');
const skip = golden.missingDeps() || !fs.existsSync(legacyOrClassic(legacyDir, 'project-worktrees-view.js'));

/** The scenario's project: p1, p2... in the order of SCENARIOS, whichever runs. */
const projectIdOf = (name: string) => `p${Object.keys(SCENARIOS).indexOf(name) + 1}`;
for (const [name, scenario] of Object.entries(SCENARIOS)) {
  test(`worktrees tab legacy golden: ${name}`, { skip }, async () => {
    const answers = createAnswers();
    const legacy = await golden.loadLegacy({
      html: pageHtml(LEGACY_SCRIPTS),
      results: results(answers),
      time: TIME,
      beforeScripts,
    });
    const { driver, steps } = createDriver(legacy, projectIdOf(name), answers);
    await scenario.run(driver);
    await golden.settle();
    driver.snap('end');
    if (legacy.errors.length) throw must(legacy.errors[0], 'the first error of the page');
    golden.expectGolden(`worktrees-tab-${name}`, { steps }, { dir: path.join(__dirname, '__goldens__') });
    legacy.close();
  });
}
