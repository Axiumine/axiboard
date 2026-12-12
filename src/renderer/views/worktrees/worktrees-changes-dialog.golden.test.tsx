// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The "Uncommitted and unpushed" panel (legacy wtChangesDialog in
// the former project-worktrees-view.js) against its TS twin: the same scenarios
// (open, read, open a file's diff, read again, every way out, errors) give the
// same dialog HTML after each step, the same window.api calls and the same
// follow-ups. The legacy outputs are the goldens in
// testing/golden/r7/__goldens__/worktrees-changes-dialog-open-*.json; without
// the legacy file the test runs against the goldens alone.
// The files as a folder tree came after the legacy panel: the goldens hold the tree.
// Run: npx vitest run src/renderer/views/worktrees/worktrees-changes-dialog
/// <reference types="node" />
process.env.TZ = 'UTC';

import { afterAll, afterEach, beforeAll, describe, expect, test, vi } from 'vitest';
import path from 'node:path';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import * as twin from './worktrees-changes-dialog';
import { pointPage, resetWorktreesPage } from '../../../../testing/worktrees-page';
import type { WtChangesProject } from './worktrees-changes-dialog';
import type { Worktree, WorktreeRepo } from './worktrees-list';

const require = createRequire(import.meta.url);
// eslint-disable-next-line @typescript-eslint/no-require-imports
const golden = require('../../../../testing/golden/index.js');

const GOLDENS = path.join(import.meta.dirname, '../../../../testing/golden/r7/__goldens__');
const LEGACY_DIR = path.join(import.meta.dirname, '../../legacy');
// R23a: a helper the pages no longer load is read from testing/classic.
const { legacyOrClassic } = createRequire(import.meta.url)('../../../../testing/classic/pages.js') as { legacyOrClassic(dir: string, ...parts: string[]): string };
const hasLegacy = fs.existsSync(legacyOrClassic(LEGACY_DIR, 'project-worktrees-view.js')) && process.env.WORKTREES_GOLDENS_ONLY !== '1';

interface LegacyDialog {
  wtChangesDialog(project: WtChangesProject, repo: WorktreeRepo, wt: Worktree): Promise<unknown>;
  wtTabState(projectId: string): { dialogOpen: boolean };
  setHome(dir: string): void;
}

const read = (file: string) => fs.readFileSync(legacyOrClassic(LEGACY_DIR, file), 'utf8');

function block(source: string, start: string, end: string): string {
  const from = source.indexOf(start);
  if (from < 0) throw new Error(`${start} not found`);
  const to = source.indexOf(end, from);
  return source.slice(from, to + end.length);
}

let legacy: LegacyDialog | null = null;

function loadLegacy(): LegacyDialog {
  for (const file of ['session-config.js', 'repo-colors.js', 'repo-selection.js']) window.eval(read(file));
  const view = read('project-worktrees-view.js');
  const projects = read('projects-view.js');
  const program = [
    read('utils.js'),
    block(projects, 'const PICONS = {', '\n};\n'),
    block(projects, 'function pathBasename(', '\n}\n'),
    block(projects, 'function isPathInside(', '\n}\n'),
    read('git-repo-tabs.js'),
    view.slice(0, view.indexOf('// A worktree made outside the app')),
    ';window.__legacyDialog = { wtChangesDialog, wtTabState, setHome: (dir) => { wtHomeDir = dir; } };',
  ].join('\n');
  window.eval(program);
  return (window as unknown as { __legacyDialog: LegacyDialog }).__legacyDialog;
}

// --- Fixtures: made-up demo data ---

const HOME = '/home/demo';
const SHOP = `${HOME}/projects/shop`;
const wtMain: Worktree = { path: SHOP, branch: 'main', isMain: true, exists: true, attached: true };
const wtFeat: Worktree = { path: `${SHOP}.worktrees/feat-cart`, branch: 'feat/cart <1>', exists: true };
const wtDetached: Worktree = { path: '/srv/demo/elsewhere/hotfix', branch: null, detached: true, head: 'abcdef1234567890', exists: true };
const repo: WorktreeRepo = { id: `${SHOP}/.git`, name: 'shop', mainPath: SHOP, worktrees: [wtMain, wtFeat] };
const project: WtChangesProject = { id: 'p1', folders: [{ path: SHOP }, { path: `${SHOP}.worktrees/feat-cart` }] };
const projectNoFolders: WtChangesProject = { id: 'p2' };

const INFO = {
  ok: true, branch: 'feat/cart', head: 'abc1234', behind: 1, stats: { insertions: 9, deletions: 2 }, lastCommit: { subject: 'Add <cart>' },
  changes: [
    { path: 'src/app.ts', status: 'modified', indexStatus: 'M', worktreeStatus: ' ' },
    { path: 'src/new "x".ts', status: 'untracked', indexStatus: '?', worktreeStatus: '?' },
    { path: 'README.md', status: 'modified', worktreeStatus: 'M' },
  ],
  unpushed: { kind: 'upstream', base: 'origin/feat', total: 1, commits: [{ hash: 'abcdef1234567890', subject: 'Wip & more', author: 'Demo Dev', time: Date.UTC(2026, 0, 1, 12) }] },
};
const INFO2 = { ...INFO, changes: [INFO.changes[2]], unpushed: { kind: 'none', total: 0 }, behind: 0 };
const INFO_CLEAN = { ok: true, branch: 'main', head: 'abc1234', changes: [], unpushed: { kind: 'upstream', base: 'origin/main', total: 0, commits: [] } };

// --- Driving: the same steps on both ---

type ApiAnswer = unknown | ((...args: unknown[]) => unknown);
interface Spec {
  wt: Worktree;
  project?: WtChangesProject;
  /** getWorktreeChanges answers in turn, the last one repeated. */
  changes: ApiAnswer[];
  /** getWorktreeFileDiff answers by file path. */
  diffs?: Record<string, ApiAnswer>;
  /** Leave the diff request pending until a step releases it. */
  holdDiff?: boolean;
  /** No getWorktreeFileDiff in window.api. */
  noDiffApi?: boolean;
  /** Steps: a selector to click, 'escape', or 'release'. */
  steps: string[];
}

let recorded: unknown[][] = [];
const held: { release: (() => void) | null } = { release: null };

const flush = async () => { for (let i = 0; i < 20; i++) await Promise.resolve(); };
const norm = (node: Node) => golden.normalizeHtml(node, { inner: true }) as string;
const clone = <T,>(value: T): T => JSON.parse(JSON.stringify(value)) as T;

function installApi(spec: Spec) {
  const queue = [...spec.changes];
  const api: Record<string, unknown> = {
    getWorktreeChanges: (...args: unknown[]) => {
      recorded.push(['getWorktreeChanges', ...args]);
      const answer = queue.length > 1 ? queue.shift() : queue[0];
      if (typeof answer === 'function') return (answer as (...a: unknown[]) => unknown)(...args);
      return Promise.resolve(clone(answer));
    },
  };
  if (!spec.noDiffApi) {
    api.getWorktreeFileDiff = (...args: unknown[]) => {
      recorded.push(['getWorktreeFileDiff', ...args]);
      const answer = spec.diffs?.[args[2] as string] ?? { ok: true, diff: `diff of ${String(args[2])} <b>` };
      if (spec.holdDiff) return new Promise((resolve) => { held.release = () => resolve(clone(answer)); });
      return Promise.resolve(clone(answer));
    };
  }
  Reflect.set(window, 'api', api);
}

function installStubs() {
  const names = ['wtRemoveDialog', 'wtOpenInGitTab', 'wtReload'];
  for (const name of names) Reflect.set(window, name, (...args: unknown[]) => { recorded.push([name, ...clone(args)]); return `${name} result`; });
}

async function run(use: 'legacy' | 'twin', spec: Spec) {
  document.body.innerHTML = '';
  recorded = [];
  held.release = null;
  installApi(spec);
  installStubs();
  const proj = spec.project ?? project;
  const twinState = { dialogOpen: false };
  const dialogOpen = () => (use === 'legacy' ? (legacy as LegacyDialog).wtTabState(proj.id).dialogOpen : twinState.dialogOpen);
  const done = use === 'legacy'
    ? (legacy as LegacyDialog).wtChangesDialog(proj, repo, clone(spec.wt))
    : twin.wtChangesDialog(proj, repo, clone(spec.wt), {
      tabState: () => twinState,
      removeDialog: (...args) => { recorded.push(['wtRemoveDialog', ...clone(args)]); return 'wtRemoveDialog result'; },
      openInGitTab: (...args) => { recorded.push(['wtOpenInGitTab', ...clone(args)]); return 'wtOpenInGitTab result'; },
      reload: (...args) => { recorded.push(['wtReload', ...clone(args)]); return 'wtReload result'; },
      homeDir: () => HOME,
    });
  const frames: unknown[] = [];
  const take = (label: string) => {
    frames.push({
      label, html: norm(document.body), calls: recorded, dialogOpen: dialogOpen(),
      focus: (document.activeElement as HTMLElement | null)?.getAttribute('data-act') ?? null,
    });
    recorded = [];
  };
  take('reading');
  await flush();
  take('read');
  for (const step of spec.steps) {
    if (step === 'escape') document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    else if (step === 'other-key') document.dispatchEvent(new KeyboardEvent('keydown', { key: 'a', bubbles: true }));
    else if (step === 'release') (held as { release: (() => void) | null }).release?.();
    else (document.querySelector(step) as HTMLElement).click();
    await flush();
    take(step);
  }
  if (document.querySelector('.add-project-overlay')) {
    (document.querySelector('[data-act="close"]') as HTMLElement).click();
    await flush();
    take('closed');
  }
  const result = await done;
  return { frames, result };
}

beforeAll(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(Date.UTC(2026, 0, 1, 15, 30));
  window.eval(read('action-icons.js'));
  window.eval(read('icons.js'));
  Reflect.set(window, 'fileIconHtml', (name: string) => `<i data-file-icon="${name}"></i>`);
  Reflect.set(window, 'gitDiffLines', (diff: string) => `<span data-lines="${diff.split('\n').length}"></span>`);
  // The twin reads them through the view's page seams.
  pointPage('fileIconHtml', (name) => `<i data-file-icon="${name}"></i>`);
  pointPage('gitDiffLines', (diff) => `<span data-lines="${String(diff).split('\n').length}"></span>`);
  if (hasLegacy) {
    legacy = loadLegacy();
    legacy.setHome(HOME);
  }
});

afterEach(() => { document.body.innerHTML = ''; });

afterAll(() => {
  vi.useRealTimers();
  resetWorktreesPage();
  for (const name of ['wtRemoveDialog', 'wtOpenInGitTab', 'wtReload', 'fileIconHtml', 'gitDiffLines', 'api', '__legacyDialog', 'ICONS']) Reflect.deleteProperty(globalThis, name);
});

function check(name: string, spec: Spec) {
  return async () => {
    const actual = clone(await run('twin', spec));
    if (legacy) {
      const expected = clone(await run('legacy', spec));
      expect(actual).toEqual(expected);
      golden.expectGolden(`worktrees-changes-dialog-open-${name}`, expected, { dir: GOLDENS });
    }
    golden.matchGolden(`worktrees-changes-dialog-open-${name}`, actual, { dir: GOLDENS });
  };
}

const FILE0 = '.wt-ch-file[data-file="0"]';
const FILE1 = '.wt-ch-file[data-file="1"]';
const FILE2 = '.wt-ch-file[data-file="2"]';

describe('the panel', () => {
  test('main worktree, no folder attached: no Remove, no Git tab button, closed with Close', check('main-no-folder', { wt: wtMain, project: projectNoFolders, changes: [INFO_CLEAN], steps: [] }));
  test('a feature worktree: diffs open, collapse, come from the cache, fail', check('diffs', {
    wt: wtFeat, changes: [INFO],
    diffs: { 'src/new "x".ts': { ok: false, error: 'binary <file>' }, 'README.md': { ok: true, diff: '' } },
    steps: [FILE0, FILE0, FILE0, FILE1, FILE2, FILE1],
  }));
  test('a diff without an error text, a truncated one', check('diff-odd-answers', {
    wt: wtFeat, changes: [INFO], diffs: { 'src/app.ts': { ok: false }, 'src/new "x".ts': { ok: true, diff: 'x', truncated: true } }, steps: [FILE0, FILE1],
  }));
  test('no diff api', check('no-diff-api', { wt: wtFeat, changes: [INFO], noDiffApi: true, steps: [FILE0] }));
  test('read again: busy, new data, the cache is dropped', check('reload', {
    wt: wtFeat, changes: [INFO, INFO2], steps: [FILE0, '[data-act="reload"]', '.wt-ch-file[data-file="0"]'],
  }));
  test('read again while a diff is loading: the old answer is ignored', check('reload-race', {
    wt: wtFeat, changes: [INFO, INFO], holdDiff: true, steps: [FILE0, '[data-act="reload"]', 'release'],
  }));
  test('a clean worktree', check('clean', { wt: wtFeat, changes: [INFO_CLEAN], steps: [] }));
  test('a detached worktree', check('detached', { wt: wtDetached, changes: [{ ...INFO, detached: true, operation: 'rebase' }], steps: [] }));
});

describe('errors', () => {
  test('the answer says why', check('error-text', { wt: wtFeat, changes: [{ ok: false, error: 'not a <git> repo' }], steps: [] }));
  test('the answer says nothing', check('error-empty', { wt: wtFeat, changes: [{ ok: false }], steps: [] }));
  test('the call throws', check('error-throws', { wt: wtFeat, changes: [() => Promise.reject(new Error('boom'))], steps: [] }));
  test('an error, then a good read', check('error-then-ok', { wt: wtFeat, changes: [{ ok: false, error: 'busy' }, INFO], steps: ['[data-act="reload"]'] }));
  test('a good read, then an error: the old body stays under the error', check('ok-then-error', { wt: wtFeat, changes: [INFO, { ok: false, error: 'gone' }], steps: ['[data-act="reload"]'] }));
});

describe('ways out', () => {
  test('Remove worktree…', check('exit-remove', { wt: wtFeat, changes: [INFO], steps: ['[data-act="remove"]'] }));
  test('Open in the Git tab', check('exit-git-tab', { wt: wtFeat, changes: [INFO], steps: ['[data-act="git-tab"]'] }));
  test('Escape', check('exit-escape', { wt: wtFeat, changes: [INFO], steps: ['other-key', 'escape'] }));
  test('Close', check('exit-close', { wt: wtFeat, changes: [INFO], steps: ['[data-act="close"]'] }));
});
