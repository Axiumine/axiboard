// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Worktrees tab's dialogs (WtFormDialog.tsx, worktrees-dialogs.tsx) against
// the goldens captured from the legacy ones (testing/golden/r7/
// worktrees-dialogs.capture.test.ts, written from project-worktrees-view.js):
// the same steps give the same dialog markup, window.api calls, notices and
// reloads, focus, and the value the dialog resolves with.
// Run: npx vitest run src/renderer/views/worktrees/worktrees-dialogs
/// <reference types="node" />
process.env.TZ = 'UTC';

import { describe, expect, test } from 'vitest';
import path from 'node:path';
import * as React from 'react';
import { PROJECT, REPO, SCENARIOS } from '../../../../testing/golden/r7/worktrees-dialogs.fixtures';
import type { Driver, OpenArgs, Setup } from '../../../../testing/golden/r7/worktrees-dialogs.fixtures';
import { wtFormDialog } from './WtFormDialog';
import { wtForceDeleteBranchDialog, wtLockDialog, wtMoveDialog, wtRemoveDialog } from './worktrees-dialogs';
import type { WtDialogHost, WtDialogTabState } from './worktrees-dialogs';
import type { LiveSession, Worktree, WorktreeRepo } from './worktrees-list';
import { golden } from '../../../../testing/golden-api';
import { must } from '../../../../testing/must';

const GOLDENS = path.join(import.meta.dirname, '../../../../testing/golden/r7/__goldens__');
const skip = !!golden.missingDeps();
const TIMEOUT = 60_000;

describe('worktrees dialogs, React twin against the legacy goldens', () => {
  for (const [name, scenario] of Object.entries(SCENARIOS)) {
    test(name, { skip, timeout: TIMEOUT }, async () => {
      const env = await golden.renderReact(React.createElement('div'), { results: scenario.results, time: Date.UTC(2026, 0, 1, 12) });
      const effects: unknown[] = [];
      const steps: unknown[] = [];
      const tab: WtDialogTabState = { repositories: null, settings: null, dialogOpen: false };
      let live = new Map<string, LiveSession[]>();
      const host: WtDialogHost = {
        tabState: () => tab,
        setNotice: (_project, notice) => {
          effects.push({ notice });
        },
        reload: async () => {
          effects.push({ reload: true });
        },
        sessionsByWorktree: () => live,
      };
      let pending: Promise<unknown> | null = null;
      const repo: WorktreeRepo = REPO;
      const driver: Driver = {
        setup(s: Setup) {
          live = new Map(Object.entries(s.live || {}).map(([p, list]) => [p, list.map((session) => ({ ...session }))]));
          tab.repositories = [repo];
          tab.settings = s.settings || null;
        },
        open(args: OpenArgs) {
          // Inside act (as the legacy run is), so the dialog's first render is flushed.
          return env.run(() => {
            if (args.kind === 'form') pending = wtFormDialog(args.options);
            else if (args.kind === 'lock') pending = wtLockDialog(PROJECT, args.wt as Worktree, host);
            else if (args.kind === 'move') pending = wtMoveDialog(PROJECT, args.wt as Worktree, host);
            else if (args.kind === 'remove') pending = wtRemoveDialog(PROJECT, repo, args.wt as Worktree, host);
            else pending = wtForceDeleteBranchDialog(PROJECT, repo, { branch: args.branch, why: args.why }, host);
          });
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
        check: (sel, on) =>
          env.run((w: Window & typeof globalThis) => {
            const el = must(w.document.querySelector<HTMLInputElement>(sel), sel);
            el.checked = on;
            el.dispatchEvent(new w.Event('change', { bubbles: true }));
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
            dialogOpen: tab.dialogOpen,
            focus: active && active !== env.document.body ? active.id || active.className : null,
            overlays: env.document.querySelectorAll('.add-project-overlay').length,
          });
        },
        async result() {
          await golden.settle();
          return pending;
        },
      };
      driver.setup({});
      await scenario.run(driver);
      await golden.settle();
      const result = await driver.result();
      steps.push({ label: 'end', calls: env.fake.take(), effects: effects.splice(0), dialogOpen: tab.dialogOpen, overlays: env.document.querySelectorAll('.add-project-overlay').length });
      golden.matchGolden(`worktrees-dialogs-${name}`, { steps, result }, { dir: GOLDENS });
      expect(true).toBe(true);
      await env.unmount();
    });
  }
});
