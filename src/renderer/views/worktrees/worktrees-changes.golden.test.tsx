// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The changes panel's and the merged list's pure helpers
// against their TS twin: the same inputs give the same words and the same
// markup. The legacy outputs are the goldens in
// testing/golden/r7/__goldens__/worktrees-changes-dialog-*.json; without the
// legacy file the test runs against the goldens alone.
// Run: npx vitest run src/renderer/views/worktrees/worktrees-changes
/// <reference types="node" />
process.env.TZ = 'UTC';

import { afterAll, beforeAll, describe, expect, test, vi } from 'vitest';
import path from 'node:path';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import * as twin from './worktrees-changes';
import { pagePart, pointPage, resetWorktreesPage } from '../../../../testing/worktrees-page';
import type { WtChange, WtChangesInfo, WtCommit, WtMergedResult, WtUnpushed } from './worktrees-changes';
import type { LiveSession, WorktreeRepo } from './worktrees-list';
import { golden } from '../../../../testing/golden-api';
import { unchecked } from '../../../../testing/stand-in';


const GOLDENS = path.join(import.meta.dirname, '../../../../testing/golden/r7/__goldens__');
const LEGACY_DIR = path.join(import.meta.dirname, '../../legacy');
// R23a: a helper the pages no longer load is read from testing/classic.
const { legacyOrClassic } = createRequire(import.meta.url)('../../../../testing/classic/pages.js') as { legacyOrClassic(dir: string, ...parts: string[]): string };
const hasLegacy = fs.existsSync(legacyOrClassic(LEGACY_DIR, 'project-worktrees-view.js')) && process.env.WORKTREES_GOLDENS_ONLY !== '1';

type Helpers = Pick<typeof twin, 'wtChangeLetter' | 'wtChangeState' | 'wtUnpushedBase' | 'wtChangesVerdict' | 'wtStatsText' | 'wtChangeRowHtml'
  | 'wtChangesSectionHtml' | 'wtCommitRowHtml' | 'wtCommitsSectionHtml' | 'wtChangesBodyHtml' | 'wtDiffHtml' | 'wtPatternsText'> & {
  wtMergedListHtml(result: WtMergedResult, repo: WorktreeRepo, live?: Map<string, LiveSession[]>): string;
};

const read = (file: string) => fs.readFileSync(legacyOrClassic(LEGACY_DIR, file), 'utf8');

function block(source: string, start: string, end: string): string {
  const from = source.indexOf(start);
  if (from < 0) throw new Error(`${start} not found`);
  const to = source.indexOf(end, from);
  return source.slice(from, to + end.length);
}

const EXPORTS = ['wtChangeLetter', 'wtChangeState', 'wtUnpushedBase', 'wtChangesVerdict', 'wtStatsText', 'wtChangeRowHtml', 'wtChangesSectionHtml',
  'wtCommitRowHtml', 'wtCommitsSectionHtml', 'wtChangesBodyHtml', 'wtDiffHtml', 'wtMergedListHtml', 'wtPatternsText'];

let legacy: Helpers | null = null;

function loadLegacy(): Helpers {
  for (const file of ['session-config.js', 'repo-colors.js', 'repo-selection.js']) window.eval(read(file));
  const view = read('project-worktrees-view.js');
  const projects = read('projects-view.js');
  const program = [
    read('utils.js'),
    block(projects, 'const PICONS = {', '\n};\n'),
    block(projects, 'function pathBasename(', '\n}\n'),
    block(projects, 'function isPathInside(', '\n}\n'),
    view.slice(0, view.indexOf('// A worktree made outside the app')),
    `;window.__legacyChanges = { ${EXPORTS.join(', ')} };`,
  ].join('\n');
  window.eval(program);
  return unchecked<Helpers>(Reflect.get(window, '__legacyChanges')); // the global the eval'd script sets
}

const NOW = Date.UTC(2026, 0, 1, 15, 30);
const ago = (minutes: number) => NOW - minutes * 60_000;
const spies: { mockRestore(): void }[] = [];

function setGit(on: boolean) {
  // The twin reads the Git tab's calls through the view's page seams (page-deps.ts).
  pagePart('fileIcons', on);
  pagePart('gitDiffLines', on);
  if (on) {
    pointPage('fileIconHtml', (name) => `<i data-file-icon="${name}"></i>`);
    pointPage('gitDiffLines', (diff) => `<span data-lines="${String(diff).split('\n').length}"></span>`);
    Reflect.set(window, 'fileIconHtml', (name: string) => `<i data-file-icon="${name}"></i>`);
    Reflect.set(window, 'gitDiffLines', (diff: string) => `<span data-lines="${diff.split('\n').length}"></span>`);
  } else {
    Reflect.deleteProperty(window, 'fileIconHtml');
    Reflect.deleteProperty(window, 'gitDiffLines');
  }
}

beforeAll(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(NOW);
  const toLocaleString = Date.prototype.toLocaleString;
  spies.push(vi.spyOn(Date.prototype, 'toLocaleString').mockImplementation(function (this: Date) {
    return toLocaleString.call(this, 'en-US', { timeZone: 'UTC' });
  }));
  if (hasLegacy) legacy = loadLegacy();
  setGit(true);
});

afterAll(() => {
  for (const spy of spies) spy.mockRestore();
  vi.useRealTimers();
  setGit(false);
  resetWorktreesPage();
  Reflect.deleteProperty(globalThis, '__legacyChanges');
});

const clone = <T,>(value: T): T => JSON.parse(JSON.stringify(value)) as T;

function check(name: string, legacyOut: (() => unknown) | null, twinOut: () => unknown) {
  setGit(true);
  const actual = clone(twinOut());
  setGit(true);
  if (legacy && legacyOut) {
    const expected = clone(legacyOut());
    expect(actual).toEqual(expected);
    golden.expectGolden(`worktrees-changes-dialog-${name}`, expected, { dir: GOLDENS });
  }
  golden.matchGolden(`worktrees-changes-dialog-${name}`, actual, { dir: GOLDENS });
}

const L = (): Helpers => {
  if (!legacy) throw new Error('the legacy view is not loaded');
  return legacy;
};

// --- Fixtures: made-up demo data ---

const CHANGES: WtChange[] = [
  { path: 'src/app.ts', status: 'modified', indexStatus: 'M', worktreeStatus: ' ' },
  { path: 'src/<util>.ts', status: 'modified', indexStatus: ' ', worktreeStatus: 'M' },
  { path: 'README.md', status: 'modified', indexStatus: 'M', worktreeStatus: 'M' },
  { path: 'notes "x".txt', status: 'untracked', indexStatus: '?', worktreeStatus: '?' },
  { path: 'lib/new.js', status: 'added', indexStatus: 'A', worktreeStatus: ' ' },
  { path: 'old.js', status: 'deleted', indexStatus: ' ', worktreeStatus: 'D' },
  { path: 'pkg/b.ts', oldPath: 'pkg/a.ts', status: 'renamed', indexStatus: 'R', worktreeStatus: ' ' },
  { path: 'merge.txt', status: 'conflicted', indexStatus: 'U', worktreeStatus: 'U' },
  { path: 'odd.bin', status: 'weird' },
  { path: 'a/b/c/deep & dir/file.md', status: 'modified', worktreeStatus: 'M' },
];

const COMMITS: WtCommit[] = [
  { hash: 'abcdef1234567890', shortHash: 'abcdef1', subject: 'Add <cart> & "tax"', author: 'Demo Dev', time: ago(30), files: 3, insertions: 12, deletions: 4 },
  { hash: '1234567890abcdef', subject: '', author: '', time: ago(3000), files: 1, insertions: 0, deletions: 0 },
  { hash: 'ffff000011112222', subject: 'No time', files: 0 },
  { subject: 'No hash', insertions: 5 },
];

const unpushedCases: Record<string, WtUnpushed | null | undefined> = {
  none: { kind: 'none', total: 0 },
  upstream0: { kind: 'upstream', base: 'origin/feat', total: 0, commits: [] },
  upstream2: { kind: 'upstream', base: 'origin/feat', total: 4, commits: COMMITS },
  upstreamTruncated: { kind: 'upstream', base: 'origin/feat', total: 250, commits: COMMITS.slice(0, 2), truncated: true },
  remotes0: { kind: 'remotes', total: 0, commits: [] },
  remotes1: { kind: 'remotes', total: 1, commits: [COMMITS[0]] },
  local0: { kind: 'local', base: 'main', total: 0, commits: [] },
  local3: { kind: 'local', base: 'main', total: 3, commits: COMMITS.slice(0, 3) },
  unknown: { kind: 'strange', total: 0 },
  missing: undefined,
  nulled: null,
};

const infos: Record<string, WtChangesInfo> = {};
for (const [name, unpushed] of Object.entries(unpushedCases)) {
  infos[`clean-${name}`] = { branch: 'feat/cart', head: 'abc1234', changes: [], unpushed };
  infos[`dirty-${name}`] = { branch: 'feat/cart', head: 'abc1234', changes: CHANGES, changesTotal: 10, stats: { insertions: 40, deletions: 7 }, unpushed, lastCommit: { subject: 'Last <one>' } };
  infos[`detached-${name}`] = { detached: true, head: 'abc1234', changes: CHANGES.slice(0, 1), unpushed, behind: 2 };
}
infos['one-file'] = { branch: 'b', changes: [CHANGES[0]], changesTotal: 1, stats: { insertions: 1 }, unpushed: unpushedCases.upstream0 };
infos['truncated-files'] = { branch: 'b', head: null, changes: CHANGES.slice(0, 3), changesTotal: 120, stats: { deletions: 9 }, unpushed: unpushedCases.upstreamTruncated, behind: 1 };
infos['operation'] = { branch: 'b', operation: 'rebase', changes: [], unpushed: unpushedCases.upstream0 };
infos['no-changes-key'] = { branch: 'b', unpushed: unpushedCases.upstream0 };
infos['changesTotal-zero'] = { branch: 'b', changes: [], changesTotal: 0, unpushed: unpushedCases.upstream0 };
const INFO_NAMES = Object.keys(infos);

describe('words', () => {
  test('wtChangeLetter, wtChangeState, wtStatsText, wtPatternsText, wtUnpushedBase', () => {
    const run = (h: Helpers) => ({
      letters: CHANGES.map(h.wtChangeLetter),
      states: CHANGES.map(h.wtChangeState),
      stats: [null, undefined, {}, { insertions: 0, deletions: 0 }, { insertions: 3 }, { deletions: 2 }, { insertions: 3, deletions: 2 }].map(h.wtStatsText),
      patterns: [null, undefined, [], ['.env*'], ['.env*', 'config/local.json']].map(h.wtPatternsText),
      bases: Object.values(unpushedCases).map(h.wtUnpushedBase),
    });
    check('words', legacy ? () => run(L()) : null, () => run(twin));
  });

  test('wtChangesVerdict: every case', () => {
    const run = (h: Helpers) => Object.fromEntries(INFO_NAMES.map(name => [name, h.wtChangesVerdict(clone(infos[name]))]));
    check('verdict', legacy ? () => run(L()) : null, () => run(twin));
  });
});

describe('markup', () => {
  test('wtChangeRowHtml with and without the Git tab loaded', () => {
    const run = (h: Helpers) => {
      const withIcons = CHANGES.map((c, i) => h.wtChangeRowHtml(c, i));
      setGit(false);
      return { withIcons, withoutIcons: CHANGES.slice(0, 2).map((c, i) => h.wtChangeRowHtml(c, i)) };
    };
    check('change-row', legacy ? () => run(L()) : null, () => run(twin));
    setGit(true);
  });

  test('wtCommitRowHtml', () => {
    const run = (h: Helpers) => COMMITS.map(c => h.wtCommitRowHtml(clone(c)));
    check('commit-row', legacy ? () => run(L()) : null, () => run(twin));
  });

  test('wtChangesSectionHtml and wtCommitsSectionHtml', () => {
    const run = (h: Helpers) => Object.fromEntries(INFO_NAMES.map(name => [name, [h.wtChangesSectionHtml(clone(infos[name])), h.wtCommitsSectionHtml(clone(infos[name]))]]));
    check('sections', legacy ? () => run(L()) : null, () => run(twin));
  });

  test('wtChangesBodyHtml', () => {
    const run = (h: Helpers) => Object.fromEntries(INFO_NAMES.map(name => [name, h.wtChangesBodyHtml(clone(infos[name]))]));
    check('body', legacy ? () => run(L()) : null, () => run(twin));
  });

  test('wtDiffHtml', () => {
    const diff = 'diff --git a/x b/x\n@@ -1 +1 @@\n-a <b>\n+c & d';
    const run = (h: Helpers) => {
      const withGit = [null, '', diff].map(d => h.wtDiffHtml(d));
      setGit(false);
      const without = [null, diff].map(d => h.wtDiffHtml(d));
      setGit(true);
      return { withGit, without };
    };
    check('diff', legacy ? () => run(L()) : null, () => run(twin));
  });
});

describe('wtMergedListHtml', () => {
  const repo: WorktreeRepo = { id: '/work/demo/app/.git', name: 'app', mainPath: '/work/demo/app' };
  const result: WtMergedResult = {
    base: 'main <base>',
    worktrees: [
      { path: '/work/demo/app.worktrees/done', branch: 'done', eligible: true },
      { path: '/work/demo/app.worktrees/running', branch: 'running<1>', eligible: true },
      { path: '/work/demo/app.worktrees/fresh', branch: 'fresh', eligible: true, fresh: true },
      { path: '/work/demo/app.worktrees/locked "q"', branch: 'locked', eligible: false, reason: 'it is locked' },
      { path: '/elsewhere/other', branch: 'other', eligible: false, reason: 'the current branch', fresh: true },
    ],
  };
  const live = () => new Map<string, LiveSession[]>([['/work/demo/app.worktrees/running', [{ sessionId: 'a' }, { sessionId: 'b' }]], ['/elsewhere/other', [{ sessionId: 'c' }]]]);

  test('the list, an empty one, no live map', () => {
    const run = (h: Helpers) => ({
      list: h.wtMergedListHtml(clone(result), repo, live()),
      empty: h.wtMergedListHtml({ base: 'dev', worktrees: [] }, repo, live()),
      noLive: h.wtMergedListHtml(clone(result), repo),
    });
    check('merged-list', legacy ? () => run(L()) : null, () => run(twin));
  });
});
