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
import * as React from 'react';
import { NOW, PAGE_STUBS, SCENARIOS, pageHtml, playScenario } from '../../../../testing/golden/r15/plans.fixtures';
import type { Env } from '../../../../testing/golden/r15/plans.fixtures';
import { installPlans } from '../../../../testing/page-names/views/plans/install';
import { installPlans as startPlans } from './install';
import { golden as harness } from '../../../../testing/golden-api';
import type { Golden } from '../../../../testing/golden-api';
import { unchecked } from '../../../../testing/stand-in';

// R23: the Plans tab imports what it read by name. The world's lexical globals (renderReact's `lexical`, on
// globalThis) and its window functions stay what it reaches: the imported modules are mocked over them.
vi.mock('../../app/shell/state', async (actual) => {
  const g = (await import('../../../../testing/must')).byName(globalThis);
  return { ...(await actual()), app: new Proxy({}, { get: (_t, key) => (typeof key === 'string' ? g[key] : undefined) }) };
});
vi.mock('../../app/shell/core', async (actual) => ({ ...(await actual()), planPanel: (): unknown => Reflect.get(globalThis, 'planPanel') }));
vi.mock('../transcript/jsonl-search', async (actual) => ({ ...(await actual()), getJsonlSearch: (): unknown => Reflect.get(globalThis, 'jsonlSearch') }));
vi.mock('../../ui/icons', async (actual) => {
  const icons = await actual<typeof import('../../ui/icons')>();
  const out = { ...icons };
  // Its own until the world is there, for a module that reads them as it loads.
  Object.defineProperty(out, 'PICONS', { get: (): unknown => Reflect.get(globalThis, 'PICONS') ?? icons.PICONS, enumerable: true });
  return out;
});
vi.mock('../../ui/context-menu', async (actual) => ({ ...(await actual()), ...(await import('../../../../testing/window-forward')).callsToWindow(['showContextMenu']) }));
vi.mock('../project-page/routing', async (actual) => ({ ...(await actual()), ...(await import('../../../../testing/window-forward')).callsToWindow(['hideProjectChrome']) }));
vi.mock('../projects/drawers-render', async (actual) => ({ ...(await actual()), ...(await import('../../../../testing/window-forward')).callsToWindow(['selectProject']) }));
vi.mock('../../app/nav/note-screen', async (actual) => ({ ...(await actual()), ...(await import('../../../../testing/window-forward')).callsToWindow(['noteScreen']) }));
vi.mock('../overview/overview', async (actual) => ({ ...(await actual()), ...(await import('../../../../testing/window-forward')).callsToWindow(['closeSessionOverview']) }));

const golden = unchecked<Golden & { cloneArg(value: unknown): unknown }>(harness);
const GOLDENS = path.join(import.meta.dirname, '../../../../testing/golden/r15/__goldens__');
const skip = !!golden.missingDeps();

describe('Plans tab, TypeScript/React twin against the legacy goldens', () => {
  for (const [name, make] of Object.entries(SCENARIOS)) {
    test(name, { skip, timeout: 60_000 }, async () => {
      const scenario = make();
      const env = await golden.renderReact(React.createElement('div'), {
        html: pageHtml(),
        results: scenario.results,
        localStorage: scenario.localStorage,
        time: NOW,
        dialogs: { confirm: scenario.confirm ?? true },
        lexical: ['cachedPlans', 'cachedProjectTreeAll', 'activeTab', 'jsonlSearch', 'planPanel', 'PICONS'],
      });
      new vm.Script(PAGE_STUBS).runInContext(unchecked<{ dom: { getInternalVMContext(): vm.Context } }>(env).dom.getInternalVMContext());
      startPlans();
      installPlans();
      const steps = await playScenario(unchecked<Env>(env), scenario, (value) => golden.cloneArg(value));
      golden.matchGolden(`plans-${name}`, { steps }, { dir: GOLDENS });
      expect(true).toBe(true);
      await env.unmount();
    });
  }
});
