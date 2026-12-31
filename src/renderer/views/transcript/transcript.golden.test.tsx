// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The message viewer and the stopped session panel (views/transcript,
// views/stopped-session) against the goldens captured from the legacy
// message-search.js, jsonl-viewer.js and stopped-session.js
// (testing/golden/r15/transcript.capture.test.ts): the same steps give the same
// markup, window.api calls, page calls, search highlights, scroll and console.
// Run: npx vitest run src/renderer/views/transcript
/// <reference types="node" />
process.env.TZ = 'UTC';

import { afterEach, describe, expect, test, vi } from 'vitest';
import path from 'node:path';
import fs from 'node:fs';
import vm from 'node:vm';
import * as React from 'react';
import { NOW, PAGE_LEXICAL, PAGE_STUBS, SCENARIOS, playScenario } from '../../../../testing/golden/r15/transcript.fixtures';
import { installStoppedSession } from '../stopped-session/install';
import { installTranscript } from './install';
import { installStoppedSession as publishStoppedSessionNames } from '../../../../testing/page-names/views/stopped-session/install';
import { installTranscript as publishTranscriptNames } from '../../../../testing/page-names/views/transcript/install';
import { golden } from '../../../../testing/golden-api';
import { instance } from '../../../../testing/must';
import { wireSessions } from '../../app/wire/sessions';

wireSessions();

const GOLDENS = path.join(import.meta.dirname, '../../../../testing/golden/r15/__goldens__');
const skip = !!golden.missingDeps();
const TIMEOUT = 60_000;

/** earlier-messages.js (shared with the phone) as the page loaded it (testing/classic since R23a: the page's island publishes it). */
const EARLIER = path.join(import.meta.dirname, '../../../../testing/classic/earlier-messages.js');

// R23: the viewer and the panel import what they called by name; the world's page stubs stay what they reach
// (testing/window-forward.ts: each mocked export calls window[name] when used, nothing when it is missing;
// testing/module-calls.ts: the same for every function of a module, without loading the original, see there).
// app/shell/state.ts over the world's lexical globals (renderReact's `lexical` puts them on globalThis): app.x,
// sessionMap(), el(name) and the Maps are what the viewer read by name.
vi.mock('../../app/shell/state', async (actual) => {
  const read = (name: PropertyKey): unknown => Reflect.get(globalThis, name);
  const live = (name: string): unknown =>
    new Proxy(
      {},
      {
        get: (_t, key) => {
          const found = read(name);
          const held: object = typeof found === 'object' && found !== null ? found : {};
          const value: unknown = Reflect.get(held, key);
          return typeof value === 'function' ? (...args: unknown[]): unknown => Reflect.apply(value, held, args) : value;
        },
      },
    );
  return {
    ...(await actual()),
    app: new Proxy({}, { get: (_t, key) => (typeof key === 'string' ? read(key) : undefined) }),
    sessionMap: () => read('sessionMap'),
    el: (name: string) => read(name),
    openSessions: live('openSessions'),
  };
});
vi.mock('../../app/shell/core', async () => (await import('../../../../testing/module-calls')).callsForModule('src/renderer/app/shell/core.ts'));
vi.mock('../../app/shell/activity', async () => (await import('../../../../testing/module-calls')).callsForModule('src/renderer/app/shell/activity.ts'));
vi.mock('../../app/shell/open-session', async () => (await import('../../../../testing/module-calls')).callsForModule('src/renderer/app/shell/open-session.ts'));
vi.mock('../../ui/utils', async (actual) => ({ ...(await actual()), ...(await import('../../../../testing/window-forward')).callsToWindow(['cliCanFork']) }));
vi.mock('../dialogs/dialogs', async () => (await import('../../../../testing/module-calls')).callsForModule('src/renderer/views/dialogs/dialogs.tsx'));
vi.mock('../projects/menus-items', async () => (await import('../../../../testing/module-calls')).callsForModule('src/renderer/views/projects/menus-items.ts'));
// (Not over importOriginal: evaluating the Plans tab imports the viewer, which would bind to the original module.)
vi.mock('../plans/controller', async () => ({
  currentPlan: {},
  ...(await import('../../../../testing/window-forward')).callsToWindow([
    'loadPlans',
    'setPlansSearchMatch',
    'setPlanListPref',
    'clearPlanFilters',
    'fillPlanSelect',
    'planFilterSummary',
    'syncPlanListControls',
    'planFilterMenuItems',
    'showPlanFilterMenu',
    'initPlans',
    'renderPlans',
    'markActivePlan',
    'adoptPlanInto',
    'openPlan',
    'hideViewerPanels',
    'hideAllViewers',
    'hidePlanViewer',
  ]),
}));
vi.mock('../project-page/routing', async () => (await import('../../../../testing/module-calls')).callsForModule('src/renderer/views/project-page/routing.ts'));
vi.mock('../task-runner/task-runner', async () => (await import('../../../../testing/module-calls')).callsForModule('src/renderer/views/task-runner/task-runner.ts'));

afterEach(() => {
  vi.restoreAllMocks();
});

describe('message viewer and stopped session, TypeScript twin against the legacy goldens', () => {
  for (const [name, make] of Object.entries(SCENARIOS)) {
    test(name, { skip, timeout: TIMEOUT }, async () => {
      const scenario = make();
      const env = await golden.renderReact(React.createElement('div'), {
        html: golden.legacyPageHtml('index'),
        results: scenario.results,
        time: NOW,
        lexical: PAGE_LEXICAL,
      });
      // The page's console, as the legacy page's jsdom console was recorded.
      vi.spyOn(console, 'warn').mockImplementation((...args: unknown[]) => {
        env.console.push({ level: 'warn', args: args.map(String) });
      });
      const context = env.dom.getInternalVMContext();
      new vm.Script(PAGE_STUBS).runInContext(context);
      new vm.Script(fs.readFileSync(EARLIER, 'utf8')).runInContext(context);
      installTranscript();
      installStoppedSession();
      publishTranscriptNames();
      publishStoppedSessionNames();
      const steps = await playScenario(env, scenario, (element) => golden.normalizeHtml(instance(element, Node)));
      expect(() => golden.matchGolden(name, { steps }, { dir: GOLDENS })).not.toThrow();
      await env.unmount();
    });
  }
});
