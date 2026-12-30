// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The project Git Changes tab (project-git-view.js), its Commit Staged Changes
// dialog (git-commit-dialog.js) and the dialog's Write commit message button
// (git-commit-message-button.js) against their React rewrite: the same canned
// window.api gives the same tab body, dialog, toast and api calls, at load and
// after each interaction. Goldens: testing/golden/r11/__goldens__/git-changes-*.json,
// captured from the legacy view before it was deleted (git history has the capture).
// Run: npx vitest run src/renderer/views/git-changes/git-changes.golden.test.tsx
/// <reference types="node" />
process.env.TZ = 'UTC';

import { test } from 'vitest';
import path from 'node:path';
import { createRequire } from 'node:module';
import { unchecked } from '../../../../testing/stand-in';
import { golden } from '../../../../testing/golden-api';
import { must } from '../../../../testing/must';
import { wireGitChanges } from '../../app/wire/git-changes';

wireGitChanges();

const require = createRequire(import.meta.url);

const GOLDENS = path.join(import.meta.dirname, '../../../../testing/golden/r11/__goldens__');
const missing: string = golden.missingDeps();
const skip = !!missing;
const TIMEOUT = 60_000;
const NOW = Date.UTC(2026, 0, 1, 15, 30);

type Results = Record<string, unknown>;
const ok = (value: unknown) => () => Promise.resolve(value);
const fail = (message: string) => () => Promise.reject(new Error(message));

const PROJECT = { id: 'p1', name: 'Demo shop', path: '/work/shop' };

const commits = [{ subject: 'Add the <cart> page', shortHash: 'abc1234', author: 'Ada', date: new Date(NOW - 3600_000).toISOString() }];
const change = (p: string, status: string, indexStatus: string, worktreeStatus: string, extra: Record<string, unknown> = {}) => ({ path: p, status, indexStatus, worktreeStatus, ...extra });

const TYPICAL_CHANGES = [
  change('src/cart/total.js', 'modified', 'M', ' '),
  change('src/cart/view.js', 'modified', 'M', 'M'),
  change('src/api.js', 'modified', ' ', 'M'),
  change('README.md', 'deleted', ' ', 'D'),
  change('docs/new name.md', 'renamed', 'R', ' ', { oldPath: 'docs/old.md' }),
  change('notes/todo.txt', 'untracked', '?', '?'),
  change('src/merge.js', 'conflicted', 'U', 'U'),
];

const repo = (over: Record<string, unknown>) => ({
  path: '/work/shop',
  git: true,
  branch: 'main',
  upstream: 'origin/main',
  ahead: 0,
  behind: 0,
  head: 'abc1234',
  detached: false,
  operation: null,
  commits,
  stats: { insertions: 0, deletions: 0 },
  changes: [],
  ...over,
});

const typicalRepo = repo({ ahead: 2, behind: 1, stats: { insertions: 12, deletions: 3 }, operation: 'merge', changes: TYPICAL_CHANGES });
const SAMPLE_DIFF = 'diff --git a/src/api.js b/src/api.js\n--- a/src/api.js\n+++ b/src/api.js\n@@ -1,3 +1,3 @@\n const a = 1;\n-const b = 2;\n+const b = 3;\n const c = <4>;\n';

const info = (repositories: unknown[]) => ok({ ok: true, repositories });
// What the rest of the page asks for at load, so that its scripts start quietly.
const PAGE: Results = {
  remoteAccessStatus: ok({ enabled: false, running: false, port: null, error: null, clients: [], paired: 0 }),
  getProjects: ok([]),
  getProjectTree: ok([]),
};

export const SCENARIOS: Record<string, Results> = {
  clean: { getProjectGitInfo: info([repo({})]) },
  typical: {
    getProjectGitInfo: info([typicalRepo]),
    getProjectGitDiff: ok({ ok: true, diff: SAMPLE_DIFF, truncated: false }),
    stageProjectGitFiles: ok({ ok: true }),
    discardProjectGitFiles: ok({ ok: true }),
    runGitGraphAction: ok({ ok: true, hash: '0123456789abcdef', branch: 'main' }),
    getProjectGitCommitMessage: ok({ ok: true, message: 'Update the cart\n\n- total.js\n- view.js' }),
  },
  multi: {
    getProjectGitInfo: info([repo({ path: '/work/shop', ahead: null, behind: null, changes: [change('a.txt', 'added', 'A', ' ')] }), { path: '/work/assets', git: false }, repo({ path: '/work/api', branch: '', detached: true, head: 'fe12ab3', commits: [], changes: [] })]),
  },
  none: { getProjectGitInfo: info([]) },
  failed: { getProjectGitInfo: ok({ ok: false, error: 'git is not installed' }) },
  rejected: { getProjectGitInfo: fail('main process <gone>') },
};

export interface View {
  document: Document;
  fake: { take(): { method: string; args: unknown[] }[]; setResult(method: string, result: unknown): void };
  html(selector?: string): string;
  click(selector: string): Promise<unknown>;
  input(selector: string, value: string): Promise<unknown>;
  keydown(selector: string, key: string, init?: Record<string, unknown>): Promise<unknown>;
  run(fn: (win: Record<string, unknown>) => unknown): Promise<unknown>;
  tick(ms: number): Promise<void>;
  settle(): Promise<void>;
}

const ROOT = '#r11-git-root';
// Background listeners the page registers at load are not this view's.
const OWN = /Git|gitGraph|GitGraph|Draft/;

/** The tab body, any open dialog and toast, the stored view mode and this view's calls. */
export function shot(view: View) {
  const doc = view.document;
  const dialog = doc.querySelector('.gg-dialog-overlay');
  const toast = doc.querySelector('.git-commit-toast, .toast');
  return {
    html: view.html(ROOT),
    dialog: dialog ? view.html('.gg-dialog-overlay') : '',
    toast: toast ? (toast.textContent || '').trim() : '',
    calls: view.fake.take().filter((call) => OWN.test(call.method)),
  };
}

/** Open the Changes tab of PROJECT in a fresh body. */
export async function openTab(view: View) {
  await view.run((win) => {
    const doc = unchecked<Document>(win.document);
    const body = doc.createElement('div');
    body.id = 'r11-git-root';
    doc.body.appendChild(body);
    // What the shell answers when this project's Git tab shows Changes.
    win.selectedProject = () => PROJECT;
    win.projectTab = () => 'git';
    win.projectGitView = () => 'changes';
    unchecked<(p: unknown, b: Element) => void>(win.renderProjectGitTab)(PROJECT, body);
  });
  await view.settle();
}

/** Click a file row (or one of its buttons) by its data-key, which holds a NUL that no CSS selector can name. */
export async function clickRow(view: View, key: string, act?: string) {
  await view.run((win) => {
    const doc = unchecked<Document>(win.document);
    const row = [...doc.querySelectorAll<HTMLElement>(`${ROOT} .git-file-row`)].find((el) => el.dataset.key === key);
    if (!row) throw new Error(`no row ${JSON.stringify(key)}`);
    const target = act ? row.querySelector(`.git-row-act[data-act="${act}"]`) : row;
    if (!target) throw new Error(`no ${act} button on ${JSON.stringify(key)}`);
    target.dispatchEvent(new (unchecked<typeof MouseEvent>(win.MouseEvent))('click', { bubbles: true, cancelable: true, button: 0 }));
  });
  await view.settle();
}

export async function scenario(view: View, name: string) {
  view.fake.take();
  await openTab(view);
  const out: Record<string, unknown> = { loaded: shot(view) };
  if (name === 'typical') {
    await view.click(`${ROOT} .git-view-btn[data-view="list"]`);
    await view.settle();
    out.listMode = shot(view);
    await clickRow(view, 'unstaged\u0000src/api.js');
    out.selected = shot(view);
    await clickRow(view, 'unstaged\u0000src/api.js', 'stage');
    out.staged = shot(view);
    await clickRow(view, 'unstaged\u0000README.md', 'discard');
    out.discardAsked = shot(view);
    await view.click('.gg-confirm-dialog .add-project-cancel-btn');
    await view.settle();
    out.discardCancelled = shot(view);
    await clickRow(view, 'unstaged\u0000README.md', 'discard');
    await view.click('.gg-confirm-dialog .add-project-add-btn');
    await view.settle();
    out.discarded = shot(view);
    await view.click(`${ROOT} .git-row-act[data-act="commit"]`);
    await view.settle();
    out.commitOpen = shot(view);
    await view.click('.git-commit-generate-btn');
    await view.settle();
    out.generated = shot(view);
    await view.input('#git-commit-message', 'Fix the <total>\n\nDetails');
    await view.settle();
    out.typed = shot(view);
    await view.click('.gg-dialog-primary');
    await view.settle();
    out.committed = shot(view);
    await view.click(`${ROOT} .git-view-btn[data-view="tree"]`);
    await view.settle();
    out.treeMode = shot(view);
  }
  if (name === 'multi') {
    await view.click(`${ROOT} .git-repo-option[data-index="1"]`);
    await view.settle();
    out.notGit = shot(view);
    await view.click(`${ROOT} .git-repo-option[data-index="2"]`);
    await view.settle();
    out.detached = shot(view);
  }
  return out;
}

export function legacyGitChanges(results: Results) {
  // The project page left projects-view.js and project-window.js for the islands bundle (R20b): published once they are gone.
  const { r20bInstallIslands } = require('../../../../testing/r20b-islands-classic.js') as { r20bInstallIslands(win: { eval(code: string): unknown }): void };
  return golden.loadLegacy({ page: 'index', results: { ...PAGE, ...results }, time: NOW, onScriptError: 'collect', beforeScripts: (env: { window: { eval(code: string): unknown } }) => r20bInstallIslands(env.window) });
}

const renderEntry = path.join(import.meta.dirname, 'render.tsx');
for (const name of Object.keys(SCENARIOS)) {
  test(`git changes React equals legacy: ${name}`, { skip, timeout: TIMEOUT }, async () => {
    const { renderGitChanges } = unchecked<typeof import('./render.tsx')>(await import(/* @vite-ignore */ renderEntry));
    const react = await renderGitChanges(golden, { results: must(SCENARIOS[name]), time: NOW });
    const out = await scenario(react, name);
    await react.unmount();
    golden.matchGolden(`git-changes-${name}`, out, { dir: GOLDENS });
  });
}
