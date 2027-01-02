// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The session dialogs and launch helpers (dialogs.tsx, new-session-popover.ts,
// session-launch.ts) against the goldens captured from the legacy ones
// (testing/golden/r16/dialogs.capture.test.ts, written from the former dialogs.js):
// the same steps give the same markup, window.api calls, calls to the page's
// other functions, state changes and results.
// Run: npx vitest run src/renderer/views/dialogs
/// <reference types="node" />
process.env.TZ = 'UTC';

import { describe, expect, test, vi } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import * as React from 'react';
import { SCENARIOS, createWorld, installLayout, outcomeOf, placeAnchor, stepOf } from '../../../../testing/golden/r16/dialogs.fixtures';
import type { Driver, Op } from '../../../../testing/golden/r16/dialogs.fixtures';
import { showAddProjectDialog, showNewSessionDialog, showResumeSessionDialog } from './dialogs';
import { installDialogs } from '../../../../testing/page-names/views/dialogs/island';
import { showNewSessionPopover } from './new-session-popover';
import { forkSession, launchTerminalSession, openRawTerminalSession, resolveDefaultSessionOptions, runtimeLabel } from './session-launch';
import type { LaunchSession } from './session-launch';
import { golden } from '../../../../testing/golden-api';
import { instance } from '../../../../testing/must';
import { unchecked } from '../../../../testing/stand-in';
import { wireTerminal } from '../../app/wire/terminal';

wireTerminal();

// R23e: the launch helpers import the modules they call; the world's stubs on window stand for them.
vi.mock('../../app/shell/state', async (actual) => (await import('../../../../testing/window-forward')).stateFromWindow(await actual()));
vi.mock('../../app/shell/projects', async () => (await import('../../../../testing/window-forward')).callsToWindow(['loadProjects']));
vi.mock('../../app/shell/running', async () => (await import('../../../../testing/window-forward')).callsToWindow(['pollActiveSessions']));
vi.mock('../../app/shell/sidebar-controls', async () => (await import('../../../../testing/window-forward')).callsToWindow(['refreshSidebar']));
vi.mock('../../terminal/terminal-manager', async () => (await import('../../../../testing/window-forward')).callsToWindow(['createTerminalEntry', 'persistTerminalSession', 'showSession']));
// Without the actual module: it imports session-launch back (a cycle the mock would lose). A session of these dialogs
// has no launch (the form opens with the defaults of its folder): launchOf says none.
vi.mock('../../app/shell/open-session', async () => ({ ...(await import('../../../../testing/window-forward')).callsToWindow(['launchNewSession', 'openSession']), launchOf: () => undefined }));
vi.mock('../session-window/session-window', async (actual) => ({ ...(await actual()), ...(await import('../../../../testing/window-forward')).callsToWindow(['endTerminalReplay']) }));
// Without the actual module too: through the agents' menus it imports session-launch back, which would get the real one.
vi.mock('../projects/helpers-island', async () => (await import('../../../../testing/window-forward')).projectHelpersFromWindow({}));

const require = createRequire(import.meta.url);
// R23a: icons.js is no longer a page script; testing/classic keeps it.
const { legacyOrClassic } = require('../../../../testing/classic/pages.js') as { legacyOrClassic(dir: string, ...parts: string[]): string };
const { LEXICAL } = unchecked<{ LEXICAL: string[] }>(require('../../../../testing/golden/render-react.js'));
const GOLDENS = path.join(import.meta.dirname, '../../../../testing/golden/r16/__goldens__');
const skip = !!golden.missingDeps();

type RecordCall = ReturnType<typeof createWorld>['rec'];

/** The new-session and resume dialogs, the callbacks the step asks for recording their calls. */
function openForm(op: Extract<Op, { op: 'newSession' | 'resume' }>, rec: RecordCall): unknown {
  if (op.op === 'newSession') return showNewSessionDialog(op.project, op.runtime, { overrides: op.overrides, onStart: op.onStart ? (options: unknown) => rec('onStart', options) : undefined });
  return showResumeSessionDialog(unchecked<LaunchSession>(op.session), op.resumeWith ? (session: unknown, options: unknown) => rec('resumeWith', session, options) : undefined);
}

function openAddProject(given: Extract<Op, { op: 'addProject' }>['onAdded'], rec: RecordCall): void {
  if (given === undefined) {
    showAddProjectDialog();
    return;
  }
  showAddProjectDialog({ onAdded: given === true ? (added: unknown) => rec('onAdded', added) : given });
}

describe('session dialogs, TypeScript and React twin against the legacy goldens', () => {
  for (const [name, scenario] of Object.entries(SCENARIOS)) {
    test(name, { skip }, async () => {
      const world = createWorld();
      const env = await golden.renderReact(React.createElement('div'), {
        // What the dialogs ask since sessions can have an agent: none here, as the legacy dialogs knew none.
        results: { getHarnesses: () => Promise.resolve([]), getAgentProfiles: () => Promise.resolve([]), ...scenario.results },
        time: Date.UTC(2026, 0, 1, 12),
        globals: world.globals(),
        lexical: [...LEXICAL, 'cachedAllProjects'],
      });
      const win = env.window;
      // The page's own scripts: the icons and the anchor of the popover, then the dialogs' names on the page (installDialogs, testing/page-names).
      win.eval(fs.readFileSync(legacyOrClassic(golden.legacyRoot(), 'icons.js'), 'utf8'));
      Reflect.set(globalThis, 'ICONS', Reflect.get(win, 'ICONS'));
      const anchorHost = win.document.createElement('button');
      anchorHost.id = 'anchor';
      win.document.body.appendChild(anchorHost);
      installLayout(win);
      installDialogs();

      const steps: unknown[] = [];
      const outcomes: Promise<unknown>[] = [];
      // The legacy New Session dialog had no first message, asked nothing about agents and did not keep the permissions.
      const asLegacy = (el: Element): Element => {
        const copy = instance(el.cloneNode(true), win.Element);
        copy.querySelector('.agp-first-message')?.closest('.settings-field')?.remove();
        copy.querySelector('.last-permissions')?.remove();
        return copy;
      };
      const htmlOf = (selector: string) => [...env.document.querySelectorAll(selector)].map((el) => golden.normalizeHtml(asLegacy(el)));
      // Each dialog and popover reads more than the goldens hold: the agents and their defaults, what the folder has of its
      // own, a dialog the CLIs beside the folder's settings, and a popover those settings, for the mode its rows say. One
      // such read for each opening is left out: a repeated one fails the golden.
      let popovers = 0;
      const takeCalls = () => {
        const calls = env.fake.take();
        // A dialog reads the folder's settings once, however it was opened; the first reads are the popovers'.
        const reads = calls.flatMap((call, i) => (call.method === 'getEffectiveSettings' ? [i] : [])).slice(popovers);
        const [opened = -1] = reads;
        const dialogs = reads.length;
        const left: Record<string, number> = { getHarnesses: dialogs, getAgentProfiles: dialogs + popovers, getAgentDefaults: dialogs + popovers, getSetting: dialogs + popovers, getEffectiveSettings: popovers };
        popovers = 0;
        return calls.filter(({ method }, i) => {
          if (method === 'getHarnesses' && (opened < 0 || i < opened)) return true;
          if (!left[method]) return true;
          left[method] -= 1;
          return false;
        });
      };

      const run = (op: Op): unknown => {
        switch (op.op) {
          case 'newSession':
          case 'resume':
            return openForm(op, world.rec);
          case 'addProject':
            openAddProject(op.onAdded, world.rec);
            return undefined;
          case 'popover':
            popovers += 1;
            showNewSessionPopover(op.project, placeAnchor(win, op));
            return undefined;
          case 'launchTerminal':
            return op.show === undefined ? launchTerminalSession(op.project) : launchTerminalSession(op.project, { show: op.show });
          case 'openRaw':
            if (op.noOptions) return openRawTerminalSession(unchecked(op.session));
            return openRawTerminalSession(unchecked(op.session), op.show === undefined ? {} : { show: op.show });
          case 'fork':
            return forkSession(unchecked(op.session), op.project);
          case 'resolveDefaults':
            return resolveDefaultSessionOptions(op.project);
          case 'runtimeLabel':
            return runtimeLabel(op.runtime);
        }
      };

      const driver: Driver = {
        world,
        call(op) {
          return env.run(() => {
            outcomes.push(outcomeOf(() => run(op)));
          });
        },
        click: async (sel) => {
          await env.click(sel);
        },
        input: async (sel, value) => {
          await env.input(sel, value);
        },
        change: async (sel, value) => {
          await env.change(sel, value);
        },
        keydown: async (sel, key, mods) => {
          await env.keydown(sel, key, mods);
        },
        dispatch: async (sel, type) => {
          await env.dispatch(sel, type, {}, 'MouseEvent');
        },
        tick: (ms) => env.tick(ms),
        settle: () => golden.settle(),
        setResult: (method, result) => env.fake.setResult(method, result),
        removeGlobal: (globalName) => {
          Reflect.set(win, globalName, undefined);
        },
        snap(label) {
          const active = env.document.activeElement?.closest<HTMLElement>('*');
          steps.push(
            stepOf(label, {
              overlayHtml: htmlOf('.new-session-overlay'),
              addProjectHtml: htmlOf('.add-project-overlay'),
              popoverHtml: htmlOf('.new-session-popover'),
              calls: takeCalls(),
              effects: world.effects.splice(0),
              world: world.state(),
              focus: active && active !== env.document.body ? active.id || active.className : null,
            }),
          );
        },
      };
      await scenario.run(driver);
      await golden.settle();
      const results = await Promise.all(outcomes);
      steps.push({ label: 'end', calls: takeCalls(), effects: world.effects.splice(0), world: world.state(), overlays: env.document.querySelectorAll('.new-session-overlay, .add-project-overlay, .new-session-popover').length });
      expect(() => golden.matchGolden(`dialogs-${name}`, { steps, results }, { dir: GOLDENS })).not.toThrow();
      Reflect.deleteProperty(globalThis, 'ICONS');
      await env.unmount();
    });
  }
});
