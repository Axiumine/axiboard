// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The New project dialog (NewProjectDialog.tsx, new-project-controller.ts)
// against the goldens captured from the legacy one (testing/golden/r16/
// new-project.capture.test.ts, written from projects-view.js): the same steps
// give the same dialog markup, window.api calls, effects on the page (project
// selection, tab, reload, alert), and focus.
// Run: npx vitest run src/renderer/views/new-project
/// <reference types="node" />
process.env.TZ = 'UTC';

import { describe, expect, test, vi } from 'vitest';
import path from 'node:path';
import * as React from 'react';
import * as modelModule from '../../../common/new-project-model';
import { PAGE_BODY, SCENARIOS, makeHost } from '../../../../testing/golden/r16/new-project.fixtures';
import type { Driver, PageSetup } from '../../../../testing/golden/r16/new-project.fixtures';
import { showNewProjectDialog } from './NewProjectDialog';
import { instance, must } from '../../../../testing/must';
import { golden } from '../../../../testing/golden-api';
import { fieldsIn } from '../../../common/unknown-values';

// R23e: the controller imports what it calls after Create; the world's stubs on window stand for it.
vi.mock('../../app/shell/state', async (a) => (await import('../../../../testing/window-forward')).stateFromWindow(await a()));
vi.mock('../../app/shell/projects', async (a) => ({ ...(await a()), ...(await import('../../../../testing/window-forward')).callsToWindow(['loadProjects']) }));
vi.mock('../project-page/routing', async (a) => ({ ...(await a()), ...(await import('../../../../testing/window-forward')).callsToWindow(['showProjectOverview']) }));
vi.mock('../projects/helpers-island', async (a) => (await import('../../../../testing/window-forward')).projectHelpersFromWindow(await a()));

const GOLDENS = path.join(import.meta.dirname, '../../../../testing/golden/r16/__goldens__');
const skip = !!golden.missingDeps();
const TIMEOUT = 60_000;

/** The classic script new-project-model.js: its CommonJS exports, or the window global it sets when there is no module. */
const exported = fieldsIn(modelModule).default;
const MODEL = fieldsIn(exported).projectFolders ? exported : fieldsIn(window).NewProjectModel;

describe('new project dialog, React twin against the legacy goldens', () => {
  for (const [name, build] of Object.entries(SCENARIOS)) {
    test(name, { skip, timeout: TIMEOUT }, async () => {
      const { results, run } = build();
      const effects: unknown[] = [];
      const host = makeHost(effects);
      const env = await golden.renderReact(React.createElement('div'), {
        html: `<!doctype html><html><body>${PAGE_BODY}</body></html>`,
        results,
        time: Date.UTC(2026, 0, 1, 12),
        globals: { ...host, NewProjectModel: MODEL },
        lexical: ['projectsUi', 'activeTab'],
      });
      env.document.querySelector('.sidebar-tab')?.addEventListener('click', () => {
        effects.push({ projectsTabClicked: true });
      });
      const steps: unknown[] = [];
      const pick = (selector: string, nth = 0): Element => must(env.document.querySelectorAll(selector)[nth], `a match ${nth} of ${selector}`);
      const driver: Driver = {
        setup(s: PageSetup) {
          if (s.activeTab !== undefined) Reflect.set(env.window, 'activeTab', s.activeTab);
          if (s.projectsTab === false) env.document.querySelector('.sidebar-tab')?.remove();
        },
        open: (options) =>
          env.run(() => {
            void showNewProjectDialog(options);
          }),
        click: async (sel, nth = 0) => {
          await env.click(pick(sel, nth));
        },
        input: async (sel, value, nth = 0) => {
          await env.input(pick(sel, nth), value);
        },
        check: async (sel, on, nth = 0) => {
          const el = instance(pick(sel, nth), HTMLInputElement);
          if (el.checked !== on) await env.click(el);
        },
        keydown: async (sel, key) => {
          await env.keydown(sel, key);
        },
        focus: (sel) => {
          instance(pick(sel), HTMLElement).focus();
          return Promise.resolve();
        },
        act: (fn) =>
          env.run(() => {
            fn();
          }),
        settle: () => golden.settle(),
        snap(label) {
          const overlay = env.document.querySelector('.add-project-overlay');
          const active = env.document.activeElement;
          steps.push({
            label,
            html: overlay ? env.html('.add-project-overlay') : null,
            calls: env.fake.take(),
            effects: effects.splice(0),
            dialogs: env.dialogs.splice(0),
            selectedProject: host.projectsUi.selectedProjectId,
            focus: active && active !== env.document.body ? active.id || active.className : null,
            overlays: env.document.querySelectorAll('.add-project-overlay').length,
          });
        },
      };
      await run(driver);
      await golden.settle();
      steps.push({ label: 'end', calls: env.fake.take(), effects: effects.splice(0), dialogs: env.dialogs.splice(0), overlays: env.document.querySelectorAll('.add-project-overlay').length });
      expect(() => golden.matchGolden(`new-project-${name}`, { steps }, { dir: GOLDENS })).not.toThrow();
      await env.unmount();
    });
  }
});
