// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The project flows (flows.ts, flows-dialogs.tsx) against the goldens captured from the
// legacy ones (testing/golden/r16/project-flows.capture.test.ts, written from
// projects-view.js): the same steps give the same dialog markup, window.api calls,
// alerts and confirms, what the flows asked of the other scripts, focus, and answers.
// Run: npx vitest run src/renderer/views/project-flows
/// <reference types="node" />
process.env.TZ = 'UTC';

import { describe, expect, test } from 'vitest';
import path from 'node:path';
import { createRequire } from 'node:module';
import * as React from 'react';
import { NOW, SCENARIOS, createWorld, plainValue } from '../../../../testing/golden/r16/project-flows.fixtures';
import type { Driver, Started } from '../../../../testing/golden/r16/project-flows.fixtures';
import { createProjectFlows } from './flows';
import type { ProjectFlows } from './flows';
import type { FlowsEnv } from './flows-env';

const require = createRequire(import.meta.url);
const golden = require('../../../../testing/golden/index.js');
const GOLDENS = path.join(import.meta.dirname, '../../../../testing/golden/r16/__goldens__');
const skip = !!golden.missingDeps();
const TIMEOUT = 60_000;

describe('project flows, TypeScript and React twin against the legacy goldens', () => {
  for (const [name, scenario] of Object.entries(SCENARIOS)) {
    test(name, { skip, timeout: TIMEOUT }, async () => {
      const env = await golden.renderReact(React.createElement('div'), { results: scenario.results, time: NOW, dialogs: { confirm: scenario.confirm ?? true } });
      const world = createWorld(env.document);
      const flows = createProjectFlows(world as unknown as FlowsEnv);
      flows.installFocusRepaint();
      const steps: unknown[] = [];
      const fn = (fnName: string): ((...args: unknown[]) => unknown) => (flows as unknown as Record<string, (...args: unknown[]) => unknown>)[fnName];

      const driver: Driver = {
        world,
        async call(fnName, ...args) {
          let out: unknown;
          await env.run(() => { out = fn(fnName)(...args); });
          return out;
        },
        async start(fnName, ...args): Promise<Started> {
          const box: Started = { done: Promise.resolve() };
          await env.run(() => { box.done = Promise.resolve(fn(fnName)(...args)); });
          return box;
        },
        click: (sel) => env.click(sel),
        input: (sel, value) => env.input(sel, value),
        keydown: (sel, key) => env.keydown(sel, key),
        // A user's click on a box that is not in that state yet: React's change events follow the click.
        check: (sel, on) => env.run((w: Window & typeof globalThis) => {
          const el = w.document.querySelector(sel) as HTMLInputElement;
          if (el.checked !== on) el.click();
        }),
        focusWindow: () => env.run((w: Window & typeof globalThis) => { w.dispatchEvent(new w.Event('focus')); }),
        tick: (ms) => env.tick(ms),
        now: () => (env.window.Date as unknown as { now(): number }).now(),
        settle: () => golden.settle(),
        snap(label, extra) {
          const active = env.document.activeElement as HTMLElement | null;
          const overlays = Array.from(env.document.querySelectorAll('.add-project-overlay')) as Element[];
          steps.push({
            label,
            html: overlays.map((el) => golden.normalizeHtml(el)),
            calls: env.fake.take(),
            effects: world.effects.splice(0),
            dialogs: env.dialogs.splice(0),
            focus: active && active !== env.document.body ? (active.id || active.className) : null,
            extra: extra === undefined ? undefined : plainValue(extra),
          });
        },
      };
      await scenario.run(driver);
      await golden.settle();
      steps.push({ label: 'end', calls: env.fake.take(), effects: world.effects.splice(0), dialogs: env.dialogs.splice(0), overlays: env.document.querySelectorAll('.add-project-overlay').length });
      golden.matchGolden(`project-flows-${name}`, { steps }, { dir: GOLDENS });
      expect(true).toBe(true);
      await env.unmount();
    });
  }
});

export type { ProjectFlows };
