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
import type { LaunchProject, LaunchSession } from './session-launch';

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
vi.mock('../projects/helpers-island', async (actual) => (await import('../../../../testing/window-forward')).projectHelpersFromWindow(await actual()));

const require = createRequire(import.meta.url);
const golden = require('../../../../testing/golden/index.js');
// R23a: icons.js is no longer a page script; testing/classic keeps it.
const { legacyOrClassic } = require('../../../../testing/classic/pages.js') as { legacyOrClassic(dir: string, ...parts: string[]): string };
const { LEXICAL } = require('../../../../testing/golden/render-react.js');
const GOLDENS = path.join(import.meta.dirname, '../../../../testing/golden/r16/__goldens__');
const skip = !!golden.missingDeps();
const TIMEOUT = 60_000;

describe('session dialogs, TypeScript and React twin against the legacy goldens', () => {
  for (const [name, scenario] of Object.entries(SCENARIOS)) {
    test(name, { skip, timeout: TIMEOUT }, async () => {
      const world = createWorld();
      const env = await golden.renderReact(React.createElement('div'), {
        results: scenario.results,
        time: Date.UTC(2026, 0, 1, 12),
        globals: world.globals(),
        lexical: [...LEXICAL, 'cachedAllProjects'],
      });
      const win = env.window as Window & typeof globalThis;
      // The page's own scripts: the icons and the anchor of the popover, then the dialogs' names on the page (installDialogs, testing/page-names).
      win.eval(fs.readFileSync(legacyOrClassic(golden.legacyRoot(), 'icons.js'), 'utf8'));
      (globalThis as unknown as Record<string, unknown>).ICONS = (win as unknown as Record<string, unknown>).ICONS;
      const anchorHost = win.document.createElement('button');
      anchorHost.id = 'anchor';
      win.document.body.appendChild(anchorHost);
      installLayout(win);
      installDialogs();

      const steps: unknown[] = [];
      const outcomes: Promise<unknown>[] = [];
      const htmlOf = (selector: string) => [...env.document.querySelectorAll(selector)].map(el => golden.normalizeHtml(el) as string);

      const run = (op: Op): unknown => {
        const rec = world.rec;
        switch (op.op) {
          case 'newSession':
            return showNewSessionDialog(op.project as LaunchProject, op.runtime, { overrides: op.overrides, onStart: op.onStart ? (options: unknown) => rec('onStart', options) : undefined });
          case 'resume':
            return showResumeSessionDialog(op.session as LaunchSession, op.resumeWith ? (session: unknown, options: unknown) => rec('resumeWith', session, options) : undefined);
          case 'addProject': {
            const onAdded = op.onAdded === true ? (added: unknown) => rec('onAdded', added) : op.onAdded;
            return op.onAdded === undefined ? showAddProjectDialog() : showAddProjectDialog({ onAdded });
          }
          case 'popover': return showNewSessionPopover(op.project as LaunchProject, placeAnchor(win, op));
          case 'launchTerminal': return op.show === undefined ? launchTerminalSession(op.project as LaunchProject) : launchTerminalSession(op.project as LaunchProject, { show: op.show });
          case 'openRaw': return op.noOptions ? openRawTerminalSession(op.session as LaunchSession) : openRawTerminalSession(op.session as LaunchSession, op.show === undefined ? {} : { show: op.show });
          case 'fork': return forkSession(op.session as LaunchSession, op.project as LaunchProject);
          case 'resolveDefaults': return resolveDefaultSessionOptions(op.project);
          case 'runtimeLabel': return runtimeLabel(op.runtime);
        }
      };

      const driver: Driver = {
        world,
        call(op) {
          return env.run(() => { outcomes.push(outcomeOf(() => run(op))); });
        },
        click: sel => env.click(sel),
        input: (sel, value) => env.input(sel, value),
        change: (sel, value) => env.change(sel, value),
        keydown: (sel, key, mods) => env.keydown(sel, key, mods),
        dispatch: (sel, type) => env.dispatch(sel, type, {}, 'MouseEvent'),
        tick: ms => env.tick(ms),
        settle: () => golden.settle(),
        setResult: (method, result) => env.fake.setResult(method, result),
        removeGlobal: globalName => { (win as unknown as Record<string, unknown>)[globalName] = undefined; },
        snap(label) {
          const active = env.document.activeElement as HTMLElement | null;
          steps.push(stepOf(label, {
            overlayHtml: htmlOf('.new-session-overlay'),
            addProjectHtml: htmlOf('.add-project-overlay'),
            popoverHtml: htmlOf('.new-session-popover'),
            calls: env.fake.take(),
            effects: world.effects.splice(0),
            world: world.state(),
            focus: active && active !== env.document.body ? (active.id || active.className) : null,
          }));
        },
      };
      await scenario.run(driver);
      await golden.settle();
      const results = await Promise.all(outcomes);
      steps.push({ label: 'end', calls: env.fake.take(), effects: world.effects.splice(0), world: world.state(), overlays: env.document.querySelectorAll('.new-session-overlay, .add-project-overlay, .new-session-popover').length });
      golden.matchGolden(`dialogs-${name}`, { steps, results }, { dir: GOLDENS });
      expect(true).toBe(true);
      delete (globalThis as unknown as Record<string, unknown>).ICONS;
      await env.unmount();
    });
  }
});
