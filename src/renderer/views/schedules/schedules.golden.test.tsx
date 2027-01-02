// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The scheduled tasks (schedules-model.ts, ScheduleDialog.tsx, installed
// through island.ts) against the goldens captured from the legacy
// schedules.js (testing/golden/r16/schedules.capture.test.ts): the same steps
// give the same return values, dialog markup, window.api calls, context menus,
// launches, reloads, confirm/alert calls, console output and focus.
// Run: npx vitest run src/renderer/views/schedules/schedules
/// <reference types="node" />
process.env.TZ = 'UTC';

import { afterEach, describe, expect, test, vi } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import * as React from 'react';
import ts from 'typescript';
import { NOW, SCENARIOS, playScenario } from '../../../../testing/golden/r16/schedules.fixtures';
import { installSchedulesIsland } from './island';
import { installSchedulesIsland as publishScheduleNames } from '../../../../testing/page-names/views/schedules/island';
import { golden } from '../../../../testing/golden-api';
import { instance } from '../../../../testing/must';
import { unchecked } from '../../../../testing/stand-in';

// R23e: the module imports what it calls; the world's stubs on window stand for it.
// Without the actual module: it imports session-launch back (a cycle the mock would lose).
vi.mock('../../app/shell/open-session', async () => (await import('../../../../testing/window-forward')).callsToWindow(['launchNewSession']));
vi.mock('../../app/shell/projects', async () => (await import('../../../../testing/window-forward')).callsToWindow(['loadProjects']));
vi.mock('../../ui/context-menu', async (actual) => ({ ...(await actual()), ...(await import('../../../../testing/window-forward')).callsToWindow(['showContextMenu']) }));
// The session settings form: the world's SessionConfigForm stub on window mounts it.
vi.mock('../session-config-form/SessionConfigForm', async (actual) => ({
  ...(await actual()),
  mountSessionConfigForm: (container: HTMLElement, options: object): unknown => {
    const form: unknown = Reflect.get(window, 'SessionConfigForm');
    const mount: unknown = typeof form === 'object' && form !== null ? Reflect.get(form, 'mount') : undefined;
    if (typeof mount !== 'function') throw new TypeError('the world has no SessionConfigForm');
    return Reflect.apply(mount, form, [container, options]);
  },
}));
vi.mock('../../ui/icons', async (actual) => (await import('../../../../testing/window-forward')).valuesFromWindow({ ...(await actual()) }, ['PICONS']));

const GOLDENS = path.join(import.meta.dirname, '../../../../testing/golden/r16/__goldens__');
const COMMON = path.join(import.meta.dirname, '../../../common');
const skip = !!golden.missingDeps();

/** schedule-time.ts as the page loads it: a classic script, types stripped. */
const scheduleTime = (): string => ts.transpileModule(fs.readFileSync(path.join(COMMON, 'schedule-time.ts'), 'utf8'), { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText;

afterEach(() => {
  vi.restoreAllMocks();
});

/** The line on work with nobody there, which the legacy dialog did not have (ScheduleDialog.permissions.test.tsx). */
const ASKING_MODE = /^ *<div class="asking-mode settings-notice">.*<\/div>\n/gm;

/** As JSON.parse revives it: no "no agent" in what is saved, no call that reads the agents, no line on who would answer. */
function asLegacyHad(key: string, value: unknown): unknown {
  if (typeof value === 'string') return value.replace(ASKING_MODE, '');
  if (key === 'agentProfileId' && value === null) return undefined;
  if (!Array.isArray(value)) return value;
  const list: unknown[] = value;
  return list.filter((one) => unchecked<{ method?: string } | null>(one)?.method !== 'getAgentProfiles');
}

describe('scheduled tasks, React twin against the legacy goldens', () => {
  for (const [name, make] of Object.entries(SCENARIOS)) {
    test(name, { skip }, async () => {
      const scenario = make();
      const env = await golden.renderReact(React.createElement('div'), {
        // The legacy dialog had no "Start from": switched off, the twin's is the same.
        results: { getSetting: { scheduleTemplates: false }, getAgentProfiles: () => Promise.resolve([]), ...scenario.results },
        time: NOW,
        dialogs: { confirm: scenario.confirm ?? true },
        lexical: ['PICONS'],
      });
      // The page's console, as the legacy page's jsdom console was recorded.
      const real = console.error.bind(console);
      vi.spyOn(console, 'error').mockImplementation((...args: unknown[]) => {
        if (String(args[0]).startsWith('[schedule]')) env.console.push({ level: 'error', args: args.map(String) });
        else real(...args);
      });
      new vm.Script(scheduleTime()).runInContext(env.dom.getInternalVMContext());
      installSchedulesIsland();
      publishScheduleNames();
      const steps = await playScenario(env, scenario, (element) => golden.normalizeHtml(instance(element, Node)));
      // The legacy dialog knew no agents and no asking modes: compared without them.
      const asLegacy = JSON.parse(JSON.stringify(steps), asLegacyHad) as unknown;
      expect(() => golden.matchGolden(`schedules-${name}`, { steps: asLegacy }, { dir: GOLDENS })).not.toThrow();
      await env.unmount();
    });
  }
});
