// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Changes as the History's Uncommitted Changes and the Changes window use
// them: the right-click menu of a diff staged in parts (Stage Selection, the
// hunk under the pointer, Clear Selection), Refresh, and a repository of
// their own.
// Run: npx vitest run src/renderer/views/git-changes/changes-panel.test.tsx
import { afterEach, beforeEach, expect, test } from 'vitest';
import * as DiffModel from '../../../../shared/src/git-diff-model';
import { diffMenuItems, renderProjectGitTab } from './GitChangesView';
import { storeFor, tabState } from './changes-store';
import type { DiffEntry, GitRepo, Item } from './changes-model';

const tick = async () => { for (let i = 0; i < 6; i++) await new Promise(resolve => setTimeout(resolve, 0)); };

const DIFF = [
  'diff --git a/src/a.js b/src/a.js', '--- a/src/a.js', '+++ b/src/a.js',
  '@@ -1,3 +1,3 @@', ' const a = 1;', '-const b = 2;', '+const b = 3;', ' const c = 4;',
  '@@ -10,2 +10,3 @@', ' const x = 1;', '+const y = 2;', ' const z = 3;', '',
].join('\n');

const change = { path: 'src/a.js', status: 'modified', indexStatus: ' ', worktreeStatus: 'M' };
const repo = { path: '/work/shop', git: true, branch: 'main', changes: [change], commits: [], stats: { insertions: 2, deletions: 1 } } as unknown as GitRepo;

let calls: unknown[][];
let project: { id: string };
let n = 0;

beforeEach(() => {
  calls = [];
  project = { id: `panel-${++n}` };
  Object.assign(window, {
    api: {
      getProjectGitInfo: async (...args: unknown[]) => { calls.push(['info', ...args]); return { ok: true, repositories: [repo] }; },
      getProjectGitDiff: async (...args: unknown[]) => { calls.push(['diff', ...args]); return { ok: true, diff: DIFF, diffId: 'd1' }; },
      stageProjectGitLines: async (...args: unknown[]) => { calls.push(['lines', ...args]); return { ok: true }; },
    },
  });
});
afterEach(() => { document.body.replaceChildren(); });

/** The diff's pane as DiffPane draws it: one .git-hunk per hunk, a .git-dl per line (data-index on the changed ones). */
function setup(side: 'unstaged' | 'staged' = 'unstaged') {
  const body = document.createElement('div');
  document.body.appendChild(body);
  const store = storeFor(project, body);
  const parsed = DiffModel.parseUnifiedDiff(DIFF) as DiffModel.ParsedDiff;
  const cached = { diff: DIFF, diffId: 'd1', truncated: false, parsed } as unknown as DiffEntry;
  const item = { side, change } as unknown as Item;
  const pane = document.createElement('div');
  pane.className = 'git-diff-pane';
  parsed.hunks.forEach((hunk, h) => {
    const el = document.createElement('div');
    el.className = 'git-hunk';
    el.dataset.hunk = String(h);
    for (const line of hunk.lines) {
      const row = document.createElement('div');
      row.className = `git-dl ${line.kind}`;
      if (line.kind === 'add' || line.kind === 'remove') row.dataset.index = String(line.index);
      const text = document.createElement('span');
      text.className = 'git-dl-text';
      text.textContent = line.text || ' ';
      row.appendChild(text);
      el.appendChild(row);
    }
    pane.appendChild(el);
  });
  body.appendChild(pane);
  const changed = DiffModel.changedLineIndices(parsed);
  const line = (index: number) => pane.querySelector<HTMLElement>(`.git-dl[data-index="${index}"] .git-dl-text`) as HTMLElement;
  return { store, parsed, cached, item, pane, changed, line };
}

const labels = (items: { label?: string; sep?: boolean }[]) => items.map(i => (i.sep ? '—' : i.label));

test('a right click on a changed line stages that line, and the hunk it is in', async () => {
  const { store, cached, item, pane, changed, parsed, line } = setup();
  const items = diffMenuItems(store, repo, item, cached, new Set(), pane, line(changed[0]));
  expect(labels(items)).toEqual(['Stage Selection', 'Stage Hunk']);
  items[0].onClick!();
  await tick();
  expect(calls.find(c => c[0] === 'lines')).toEqual(['lines', project.id, '/work/shop', 'src/a.js', 'unstaged', 'd1', [changed[0]]]);
  calls.length = 0;
  items[1].onClick!();
  await tick();
  expect(calls.find(c => c[0] === 'lines')).toEqual(['lines', project.id, '/work/shop', 'src/a.js', 'unstaged', 'd1', DiffModel.changedLineIndices(parsed, 0)]);
});

test('the lines picked in the gutter come first, then Clear Selection drops them', async () => {
  const { store, cached, item, pane, changed, line } = setup();
  const picked = new Set([changed[2], changed[0]]);
  const items = diffMenuItems(store, repo, item, cached, picked, pane, line(changed[1]));
  expect(labels(items)).toEqual(['Stage Selection (2 Lines)', 'Stage Hunk', '—', 'Clear Selection']);
  items[3].onClick!();
  expect(picked.size).toBe(0);
  items[0].onClick!();
  await tick();
  expect(calls.find(c => c[0] === 'lines')?.[6]).toEqual([changed[0], changed[2]]);
});

test('without picked lines, the text selected with the mouse says which lines', async () => {
  const { store, cached, item, pane, changed, line } = setup();
  const range = document.createRange();
  range.setStart(line(changed[0]).firstChild as Node, 2);
  range.setEnd(line(changed[1]).firstChild as Node, 3);
  const selection = document.getSelection() as Selection;
  selection.removeAllRanges();
  selection.addRange(range);
  const items = diffMenuItems(store, repo, item, cached, new Set(), pane, pane);
  expect(labels(items)).toEqual(['Stage Selection (2 Lines)']);
  items[0].onClick!();
  await tick();
  expect(calls.find(c => c[0] === 'lines')?.[6]).toEqual([changed[0], changed[1]]);
  selection.removeAllRanges();
});

test('on the staged side the menu unstages', () => {
  const { store, cached, item, pane, changed, line } = setup('staged');
  expect(labels(diffMenuItems(store, repo, item, cached, new Set(), pane, line(changed[0])))).toEqual(['Unstage Selection', 'Unstage Hunk']);
  expect(diffMenuItems(store, repo, item, cached, new Set(), pane, null)).toEqual([]);
});

test('Refresh reads the repository again; a window of one repository has no picker', async () => {
  const other = { ...repo, path: '/work/api', changes: [] };
  (window.api as unknown as Record<string, unknown>).getProjectGitInfo = async (...args: unknown[]) => {
    calls.push(['info', ...args]);
    return { ok: true, repositories: [other, repo] };
  };
  const body = document.createElement('div');
  document.body.appendChild(body);
  renderProjectGitTab(project, body, { repoPath: '/work/shop' });
  await tick();
  expect(tabState(project.id).selectedRepo).toBe('/work/shop');
  expect(body.querySelector('.git-repo-picker')).toBe(null);
  expect(body.querySelector('.git-tab-path')?.textContent).toBe('/work/shop');
  const reads = calls.filter(c => c[0] === 'info').length;
  (body.querySelector('.git-refresh-btn') as HTMLButtonElement).click();
  await tick();
  expect(calls.filter(c => c[0] === 'info').length).toBe(reads + 1);
  expect(tabState(project.id).selectedRepo).toBe('/work/shop');
});
