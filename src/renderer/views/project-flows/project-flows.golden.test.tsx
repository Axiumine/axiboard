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
import * as React from 'react';
import { NOW, SCENARIOS, createWorld, plainValue } from '../../../../testing/golden/r16/project-flows.fixtures';
import type { Driver, Started } from '../../../../testing/golden/r16/project-flows.fixtures';
import { createProjectFlows } from './flows';
import type { ProjectFlows } from './flows';
import type { FlowsEnv } from './flows-env';
import { must } from '../../../../testing/must';
import { golden } from '../../../../testing/golden-api';
import { unchecked } from '../../../../testing/stand-in';
import { wireShell } from '../../app/wire/shell';

wireShell();

const GOLDENS = path.join(import.meta.dirname, '../../../../testing/golden/r16/__goldens__');
const skip = !!golden.missingDeps();
const TIMEOUT = 60_000;

describe('project flows, TypeScript and React twin against the legacy goldens', () => {
  for (const [name, scenario] of Object.entries(SCENARIOS)) {
    test(name, { skip, timeout: TIMEOUT }, async () => {
      const env = await golden.renderReact(React.createElement('div'), { results: scenario.results, time: NOW, dialogs: { confirm: scenario.confirm ?? true } });
      const world = createWorld(env.document);
      const flows = createProjectFlows(unchecked<FlowsEnv>(world)); // the world's sessions, tasks and tree are looser than the flows' types
      flows.installFocusRepaint();
      const steps: unknown[] = [];
      const fn = (fnName: string): ((...args: unknown[]) => unknown) => {
        const held: unknown = Reflect.get(flows, fnName);
        if (typeof held !== 'function') throw new TypeError(`${fnName} is not a flow`);
        return (...args) => {
          return Reflect.apply(held, undefined, args) as unknown;
        };
      };

      const driver: Driver = {
        world,
        async call(fnName, ...args) {
          let out: unknown;
          await env.run(() => {
            out = fn(fnName)(...args);
          });
          return out;
        },
        async start(fnName, ...args): Promise<Started> {
          const box: Started = { done: Promise.resolve() };
          await env.run(() => {
            box.done = Promise.resolve(fn(fnName)(...args));
          });
          return box;
        },
        click: async (sel) => {
          await env.click(sel);
        },
        input: async (sel, value) => {
          await env.input(sel, value);
        },
        keydown: async (sel, key) => {
          await env.keydown(sel, key);
        },
        // A user's click on a box that is not in that state yet: React's change events follow the click.
        check: (sel, on) =>
          env.run((w: Window & typeof globalThis) => {
            const el = must(w.document.querySelector<HTMLInputElement>(sel));
            if (el.checked !== on) el.click();
          }),
        focusWindow: () =>
          env.run((w: Window & typeof globalThis) => {
            w.dispatchEvent(new w.Event('focus'));
          }),
        tick: (ms) => env.tick(ms),
        now: () => env.window.Date.now(),
        settle: () => golden.settle(),
        snap(label, extra) {
          const active = env.document.activeElement;
          const overlays = Array.from(env.document.querySelectorAll('.add-project-overlay'));
          steps.push({
            label,
            html: overlays.map((el) => golden.normalizeHtml(el)),
            calls: env.fake.take(),
            effects: world.effects.splice(0),
            dialogs: env.dialogs.splice(0),
            focus: active && active !== env.document.body ? active.id || active.className : null,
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
