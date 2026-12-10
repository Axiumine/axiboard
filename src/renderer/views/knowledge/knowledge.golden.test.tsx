// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Node Knowledge tab as a whole, wired (the tab, the Lens, the links and the agents installed by
// island.ts, their names published by testing/page-names) against the goldens captured from the legacy tab
// (testing/golden/r9/knowledge.capture.test.ts): the same page (index.html's supporting scripts,
// without the tab's own files), the same scenarios, the same view
// HTML, window.api calls, dialogs, alerts and Lens host after each step.
//
// Run: npx vitest run src/renderer/views/knowledge/knowledge.golden
/// <reference types="node" />
process.env.TZ = 'UTC';

import { describe, expect, test } from 'vitest';
import path from 'node:path';
import { createRequire } from 'node:module';
import * as React from 'react';
import { SCENARIOS } from '../../../../testing/golden/r9/knowledge.fixtures';
import { TIME, beforeScripts, createAnswers, createDriver, pageHtml, results } from '../../../../testing/golden/r9/knowledge.page';
import type { GoldenEnv } from '../../../../testing/golden/r9/knowledge.page';
import { installKnowledgeIsland } from './island';
import { installKnowledgeIsland as publishKnowledgeNames } from '../../../../testing/page-names/views/knowledge/island';
import { knLensReset } from './lens';
import { knSideCache } from './links';
import { pageDeps } from './page-deps';
import { clearKnowledgeViews } from './registry';
import * as state from './state';

const require = createRequire(import.meta.url);
const golden = require('../../../../testing/golden/index.js');
const { bindPageDeps } = require('../../../../testing/page-deps.js') as { bindPageDeps(deps: object, source?: () => unknown): () => void };
const GOLDENS = path.join(import.meta.dirname, '../../../../testing/golden/r9/__goldens__');
const skip = !!golden.missingDeps();
const TIMEOUT = 60_000;

describe('node knowledge tab, React against the legacy goldens', () => {
  for (const [name, scenario] of Object.entries(SCENARIOS)) {
    test(name, { skip, timeout: TIMEOUT }, async () => {
      state.knowledgeTabs.clear();
      clearKnowledgeViews();
      knSideCache.clear();
      knLensReset();
      const answers = createAnswers();
      const page = await golden.loadLegacy({
        html: pageHtml([]),
        results: results(answers),
        time: TIME,
        beforeScripts,
      });
      const env = await golden.renderReact(React.createElement(React.Fragment), { env: page, lexical: true });
      const win = env.window as unknown as Record<string, unknown>;
      // The tab asks the page through page-deps.ts: the scenario's window is the page (its functions, and the
      // lexical projectViewer and projectEditors of projects-view.js and project-files-view.js the driver sets on it).
      const unbind = bindPageDeps(pageDeps, () => win);
      installKnowledgeIsland();
      publishKnowledgeNames();
      const { driver, steps } = createDriver(env as GoldenEnv, scenario.variant ?? 'full', answers);
      await scenario.run(driver);
      await golden.settle();
      driver.snap('end');
      if (env.errors.length) throw env.errors[0];
      golden.matchGolden(`knowledge-${name}`, { steps }, { dir: GOLDENS });
      expect(true).toBe(true);
      unbind();
      await env.unmount();
    });
  }
});
