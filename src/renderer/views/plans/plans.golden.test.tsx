// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Plans tab (controller.tsx, PlansList.tsx, plans-list.ts, installed
// through install.ts) against the goldens captured from the legacy
// plans-memory-view.js (testing/golden/r15/plans.capture.test.ts): the same
// steps give the same list markup, controls, viewers, saved choices, calls the
// page was told of, window.api calls, dialogs and console output.
// Run: npx vitest run src/renderer/views/plans
/// <reference types="node" />
process.env.TZ = 'UTC';

import { describe, expect, test, vi } from 'vitest';
import path from 'node:path';
import vm from 'node:vm';
import { createRequire } from 'node:module';
import * as React from 'react';
import { NOW, PAGE_STUBS, SCENARIOS, pageHtml, playScenario } from '../../../../testing/golden/r15/plans.fixtures';
import type { Env } from '../../../../testing/golden/r15/plans.fixtures';
import { installPlans } from '../../../../testing/page-names/views/plans/install';
import { installPlans as startPlans } from './install';

// R23: the Plans tab imports what it read by name. The world's lexical globals (renderReact's `lexical`, on
// globalThis) and its window functions stay what it reaches: the imported modules are mocked over them.
vi.mock('../../app/shell/state', async (actual) => {
  const g = globalThis as unknown as Record<string, unknown>;
  return { ...(await actual()), app: new Proxy({}, { get: (_t, key) => (typeof key === 'string' ? g[key] : undefined) }) };
});
vi.mock('../../app/shell/core', async (actual) => ({ ...(await actual()), planPanel: () => (globalThis as unknown as Record<string, unknown>).planPanel }));
vi.mock('../transcript/viewer', async (actual) => ({ ...(await actual()), getJsonlSearch: () => (globalThis as unknown as Record<string, unknown>).jsonlSearch }));
vi.mock('../../ui/icons', async (actual) => {
  const out = { ...(await actual()) } as Record<string, unknown>;
  Object.defineProperty(out, 'PICONS', { get: () => (globalThis as unknown as Record<string, unknown>).PICONS, enumerable: true });
  return out;
});
vi.mock('../../ui/context-menu', async (actual) => ({ ...(await actual()), ...(await import('../../../../testing/window-forward')).callsToWindow(['showContextMenu']) }));
vi.mock('../project-page/routing', async (actual) => ({ ...(await actual()), ...(await import('../../../../testing/window-forward')).callsToWindow(['hideProjectChrome']) }));
vi.mock('../projects/drawers-render', async (actual) => ({ ...(await actual()), ...(await import('../../../../testing/window-forward')).callsToWindow(['selectProject']) }));
vi.mock('../../app/nav/nav-back', async (actual) => ({ ...(await actual()), ...(await import('../../../../testing/window-forward')).callsToWindow(['noteScreen']) }));
vi.mock('../overview/overview', async (actual) => ({ ...(await actual()), ...(await import('../../../../testing/window-forward')).callsToWindow(['closeSessionOverview']) }));

const require = createRequire(import.meta.url);
const golden = require('../../../../testing/golden/index.js');
const GOLDENS = path.join(import.meta.dirname, '../../../../testing/golden/r15/__goldens__');
const skip = !!golden.missingDeps();

describe('Plans tab, TypeScript/React twin against the legacy goldens', () => {
  for (const [name, make] of Object.entries(SCENARIOS)) {
    test(name, { skip, timeout: 60_000 }, async () => {
      const scenario = make();
      const env = await golden.renderReact(React.createElement('div'), {
        html: pageHtml(), results: scenario.results, localStorage: scenario.localStorage, time: NOW,
        dialogs: { confirm: scenario.confirm ?? true },
        lexical: ['cachedPlans', 'cachedProjectTreeAll', 'activeTab', 'jsonlSearch', 'planPanel', 'PICONS'],
      });
      new vm.Script(PAGE_STUBS).runInContext(env.dom.getInternalVMContext());
      startPlans();
      installPlans();
      const steps = await playScenario(env as Env, scenario, value => golden.cloneArg(value));
      golden.matchGolden(`plans-${name}`, { steps }, { dir: GOLDENS });
      expect(true).toBe(true);
      await env.unmount();
    });
  }
});
