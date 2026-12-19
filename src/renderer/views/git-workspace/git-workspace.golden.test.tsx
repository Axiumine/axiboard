// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Git workspace shell and the helpers other legacy views call by name
// (project-git-view.js): gitTabState, projectGitView, setProjectGitView,
// renderProjectGitWorkspace, gitDiffLines, buildGitChangeTree, gitTreeRows,
// gitChangesConfirm. One driver calls them by name on index.html, with the
// TypeScript ones published under those names (testing/page-names), against the legacy goldens.
// Goldens: testing/golden/r11/__goldens__/git-workspace.json, captured from the
// legacy file before it was deleted (git history has the capture).
// Run: npx vitest run src/renderer/views/git-workspace/git-workspace.golden.test.tsx
/// <reference types="node" />
process.env.TZ = 'UTC';

import { test } from 'vitest';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const golden = require('../../../../testing/golden/index.js');

const GOLDENS = path.join(import.meta.dirname, '../../../../testing/golden/r11/__goldens__');
const skip = !!golden.missingDeps();
const TIMEOUT = 60_000;
const NOW = Date.UTC(2026, 0, 1, 15, 30);
const ok = (value: unknown) => () => Promise.resolve(value);

const PAGE = {
  remoteAccessStatus: ok({ enabled: false, running: false, port: null, error: null, clients: [], paired: 0 }),
  getProjects: ok([]),
  getProjectTree: ok([]),
  // The project's repository is on GitHub: the bar has its views.
  getProjectForges: ok({ ok: true, repositories: [{ path: '/work/api', github: true, gitlab: false, otherHosts: [] }] }),
};

const DIFFS = [
  '',
  'diff --git a/a.js b/a.js\nindex 1..2 100644\n--- a/a.js\n+++ b/a.js\n@@ -1,3 +1,3 @@\n const a = 1;\n-const b = <2>;\n+const b = "3";\n\\ No newline at end of file',
  'diff --git a/x b/y\nsimilarity index 90%\nrename from x\nrename to y\nnew file mode 100644\ndeleted file mode 100644\n@@ -0,0 +1 @@\n+only & added\n\n@@ -5 +5 @@\n-gone\n',
];

const CHANGES = [
  { path: 'src/b.js', status: 'modified' }, { path: 'src/A.js', status: 'added' }, { path: 'readme.md', status: 'modified' },
  { path: 'src/file10.js', status: 'modified' }, { path: 'src/file2.js', status: 'modified' }, { path: 'assets/img/logo.png', status: 'added' },
  { path: 'deep/one/two/three.txt', status: 'untracked' }, { path: 'docs/new.md', status: 'renamed', oldPath: 'docs/old.md' }, { path: '', status: 'modified' },
];

interface View {
  document: Document;
  fake: { take(): { method: string; args: unknown[] }[] };
  html(selector?: string): string;
  click(selector: string): Promise<unknown>;
  keydown(selector: string, key: string, init?: Record<string, unknown>): Promise<unknown>;
  run(fn: (win: Record<string, unknown>) => unknown): Promise<unknown>;
  settle(): Promise<void>;
  close?(): void;
}

type Fn = (...args: unknown[]) => unknown;
// Sets and Maps of either realm (the page's or the test's), by their tag.
const tag = (v: unknown) => Object.prototype.toString.call(v);
const plain = (value: unknown) => JSON.parse(JSON.stringify(value, (_k, v) => (
  tag(v) === '[object Set]' ? { set: [...(v as Set<unknown>)] } : tag(v) === '[object Map]' ? { map: [...(v as Map<unknown, unknown>)] } : v)));

/** Calls every helper by its global name with the same inputs; returns what they gave. */
export async function exercise(view: View) {
  const out: Record<string, unknown> = {};
  const call = (name: string, ...args: unknown[]) => view.run(win => plain((win[name] as Fn)(...args)));

  out.diffPlain = await Promise.all(DIFFS.map(d => call('gitDiffLines', d)));
  out.diffNamedNoHighlighter = await call('gitDiffLines', DIFFS[1], { filename: 'a.js' });
  await view.run((win) => { win.cmHighlightLines = (text: string, file: string) => text.split('\n').map((l, i) => `<i data-f="${file}">${i}:${l.replace(/</g, '&lt;')}</i>`); });
  out.diffNamedHighlighted = await Promise.all(DIFFS.map(d => call('gitDiffLines', d, { filename: 'a.js' })));
  await view.run((win) => { win.cmHighlightLines = () => null; });
  out.diffHighlighterRefuses = await call('gitDiffLines', DIFFS[1], { filename: 'a.js' });
  await view.run((win) => { delete win.cmHighlightLines; });

  out.tree = await call('buildGitChangeTree', CHANGES);
  out.treeRowsOpen = await view.run(win => plain((win.gitTreeRows as Fn)((win.buildGitChangeTree as Fn)(CHANGES), new Set(), '')));
  out.treeRowsCollapsed = await view.run(win => plain((win.gitTreeRows as Fn)((win.buildGitChangeTree as Fn)(CHANGES), new Set(['src', 'deep/one/two']), 'repo', 2)));

  // The workspace view of a project, and moving between views.
  out.viewDefault = await call('projectGitView', 'p1');
  out.viewNone = await view.run(win => [(win.projectGitView as Fn)(null), (win.projectGitView as Fn)({}), (win.projectGitView as Fn)(undefined)]);
  out.stateFresh = await call('gitTabState', 'p1');
  await view.run((win) => {
    const st = (win.gitTabState as Fn)('p1') as { selectedRepo: string | null };
    st.selectedRepo = '/work/api';
    (win.setProjectGitView as Fn)('p1', 'changes');
    (win.setProjectGitView as Fn)({ id: 'p1' }, 'nope');
    (win.setProjectGitView as Fn)(null, 'pulls');
  });
  out.viewAfterSet = await call('projectGitView', { id: 'p1' });
  await view.run((win) => { (win.setProjectGitView as Fn)('p1', 'actions'); (win.setProjectGitView as Fn)('p1', 'worktrees'); });
  out.viewAfterMoves = await call('projectGitView', 'p1');
  out.stateAfterMoves = await view.run((win) => {
    const st = (win.gitTabState as Fn)('p1') as Record<string, unknown>;
    return plain({ workspaceView: st.workspaceView, selectedRepo: st.selectedRepo, selectedRepos: st.selectedRepos });
  });

  // The shell: its nav, the view it hands the body to, and a click on another view.
  await view.run((win) => {
    const doc = win.document as Document;
    const body = doc.createElement('div');
    body.id = 'r11-ws-root';
    doc.body.appendChild(body);
    for (const name of ['renderProjectGitTab', 'renderProjectWorktreesTab', 'renderProjectPullRequestsTab', 'renderProjectActionsTab', 'renderProjectGitGraphTab']) {
      win[name] = (project: { id: string }, el: HTMLElement) => { el.setAttribute('data-drawn-by', name); el.textContent = `${name}(${project.id})`; };
    }
    (win.setProjectGitView as Fn)('p2', 'pulls');
    (win.renderProjectGitWorkspace as Fn)({ id: 'p2' }, body);
  });
  out.shellPulls = view.html('#r11-ws-root');
  await view.click('#r11-ws-root .git-workspace-nav-btn[data-git-view="pulls"]');
  out.shellSameClick = view.html('#r11-ws-root');
  // Changes has no view of its own any more: the History's Uncommitted Changes are its panel.
  for (const name of ['worktrees', 'actions', 'history']) {
    await view.click(`#r11-ws-root .git-workspace-nav-btn[data-git-view="${name}"]`);
    out[`shell-${name}`] = view.html('#r11-ws-root');
  }

  // The confirm dialog: Escape, Cancel, the button; and no body.
  const confirm = async (act: (v: View) => Promise<unknown>) => {
    await view.run((win) => {
      win.__r11Answer = 'pending';
      void ((win.gitChangesConfirm as Fn)({ title: 'Discard <all>?', detail: 'It goes to the "Trash".', confirm: 'Discard & go' }) as Promise<boolean>)
        .then((v) => { win.__r11Answer = v; });
    });
    const shown = view.html('.gg-confirm-overlay');
    const focused = (view.document.activeElement as HTMLElement | null)?.className || null;
    await act(view);
    await view.settle();
    const answer = await view.run(win => win.__r11Answer);
    return { shown, focused, answer, left: view.document.querySelectorAll('.gg-confirm-overlay').length };
  };
  out.confirmEscape = await confirm(v => v.keydown('.gg-confirm-dialog', 'Escape'));
  out.confirmCancel = await confirm(v => v.click('.gg-confirm-dialog .add-project-cancel-btn'));
  out.confirmYes = await confirm(v => v.click('.gg-confirm-dialog .add-project-add-btn'));
  out.calls = view.fake.take().filter(c => /Git|git/.test(c.method));
  return out;
}

export function legacyPage() {
  // The project page left projects-view.js and project-window.js for the islands bundle (R20b): published once they are gone.
  const { r20bInstallIslands } = require('../../../../testing/r20b-islands-classic.js') as { r20bInstallIslands(win: { eval(code: string): unknown }): void };
  return golden.loadLegacy({ page: 'index', results: PAGE, time: NOW, onScriptError: 'collect', beforeScripts: (env: { window: { eval(code: string): unknown } }) => r20bInstallIslands(env.window) });
}

const tsEntry = path.join(import.meta.dirname, 'workspace.ts');
test('git workspace TypeScript equals legacy', { skip, timeout: TIMEOUT }, async () => {
  const React = await import('react');
  const legacy = await legacyPage();
  const view = await golden.renderReact(React.createElement(React.Fragment), { env: legacy });
  const { pageDeps } = await import(/* @vite-ignore */ tsEntry);
  const { installGitWorkspace } = await import('../../../../testing/page-names/views/git-workspace/workspace');
  installGitWorkspace();
  // The workspace asks the views through pageDeps: the stand-ins the scenario puts on the window are heard.
  const { bindPageDeps } = require('../../../../testing/page-deps.js') as { bindPageDeps(deps: object, source?: () => unknown): () => void };
  bindPageDeps(pageDeps, () => window);
  view.fake.take();
  const out = await exercise(view);
  await view.unmount();
  golden.matchGolden('git-workspace', out, { dir: GOLDENS });
});
