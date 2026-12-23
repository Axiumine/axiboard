// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Worktrees tab's prune, merged-worktrees and settings dialogs
// (wtPruneDialog, wtMergedDialog,
// wtSettingsDialog) against their TS twin. Both run through the legacy dialog
// frame (wtFormDialog) in jsdom; each scenario opens the dialog, drives it
// (clicks, inputs, Escape) and records the dialog's normalized HTML at each
// step, the window.api calls (with the notice showing at the time), the
// notice slot, the state and the page's paint calls. The legacy records are the
// goldens in testing/golden/r7/__goldens__/worktrees-actions-dialogs-*.json.
// Since the legacy file is gone the twin is checked against the goldens alone,
// over the real React frame and builders.
// Run: npx vitest run src/renderer/views/worktrees/worktrees-action-dialogs
/// <reference types="node" />
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import path from 'node:path';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import { createWorktreeActions, wtTabState } from './worktrees-actions';
import type { WtActionProject, WtApiResult, WtTabState } from './worktrees-actions';
import { createWorktreeActionDialogs } from './worktrees-action-dialogs';
import type { WtActionDialogs } from './worktrees-action-dialogs';
import type { WorktreeRepo } from './worktrees-list';
import { wtFormDialog } from './WtFormDialog';
import { wtPreviewTemplate } from './worktrees-create';
import { wtPatternsText } from './worktrees-changes';
import { pointPage, resetWorktreesPage, setPageSessions } from '../../../../testing/worktrees-page';
import { golden } from '../../../../testing/golden-api';
import { fieldsIn } from '../../../common/unknown-values';
import { partly, unchecked } from '../../../../testing/stand-in';


const GOLDENS = path.join(import.meta.dirname, '../../../../testing/golden/r7/__goldens__');
const LEGACY_DIR = path.join(import.meta.dirname, '../../legacy');
// R23a: a helper the pages no longer load is read from testing/classic.
const { legacyOrClassic } = createRequire(import.meta.url)('../../../../testing/classic/pages.js') as { legacyOrClassic(dir: string, ...parts: string[]): string };
const hasLegacy = fs.existsSync(legacyOrClassic(LEGACY_DIR, 'project-worktrees-view.js')) && process.env.WORKTREES_GOLDENS_ONLY !== '1';
const read = (file: string) => fs.readFileSync(legacyOrClassic(LEGACY_DIR, file), 'utf8');

function block(source: string, start: string, end: string): string {
  const from = source.indexOf(start);
  if (from < 0) throw new Error(`${start} not found`);
  return source.slice(from, source.indexOf(end, from) + end.length);
}

const clone = <T,>(value: T): T => (value === undefined ? value : JSON.parse(JSON.stringify(value)) as T);
const norm = (node: Node) => golden.normalizeHtml(node, { inner: true, formState: true }) as string;
const stateView = (state: WtTabState) => clone({ ...state, rows: undefined, askedAt: undefined });

// --- The world ---

interface World {
  trace: unknown[];
  apiCalls: unknown[];
  responses: Record<string, unknown>;
  stateOf: (id: string) => WtTabState;
  projectId: string | null;
}
const world: World = { trace: [], apiCalls: [], responses: {}, stateOf: () => partly<WtTabState>({}), projectId: null };

function installApi() {
  const names = ['getProjectWorktrees', 'previewWorktreePrune', 'pruneWorktrees', 'getMergedWorktrees', 'listWorktreeBranches', 'removeWorktree', 'setWorktreeSettings'];
  const api: Record<string, unknown> = { platform: 'linux' };
  for (const name of names) {
    if (name in fieldsIn(world.responses.__missing)) continue;
    api[name] = (...args: unknown[]): unknown => {
      const state = world.projectId ? world.stateOf(world.projectId) : null;
      const slot = document.querySelector('#wt-notice');
      world.apiCalls.push({
        name, args: clone(args), notice: clone(state?.notice ?? null), dialogOpen: state?.dialogOpen ?? null, slot: slot ? norm(slot) : null,
        confirm: document.querySelector('.add-project-add-btn')?.textContent ?? null,
      });
      const response = world.responses[name];
      const answered: unknown = typeof response === 'function' ? Reflect.apply(response, undefined, args) : response;
      if (typeof response === 'function') return answered;
      if (response instanceof Error) throw response;
      return response;
    };
  }
  Reflect.set(window, 'api', api);
}

function recordPaint(kind: string, state: WtTabState) {
  world.trace.push(['paint', kind, stateView(state)]);
}

// --- Legacy ---

interface LegacyFns {
  wtTabState(id: string): WtTabState;
  wtPruneDialog(project: WtActionProject, repo: WorktreeRepo): Promise<unknown>;
  wtMergedDialog(project: WtActionProject, repo: WorktreeRepo): Promise<unknown>;
  wtSettingsDialog(project: WtActionProject): Promise<unknown>;
}
let legacyFns: LegacyFns | null = null;

function loadLegacy(): LegacyFns {
  for (const file of ['session-config.js', 'repo-colors.js', 'repo-selection.js', 'action-icons.js', 'icons.js']) window.eval(read(file));
  const view = read('project-worktrees-view.js');
  const projects = read('projects-view.js');
  const program = [
    read('utils.js'),
    block(projects, 'const PICONS = {', '\n};\n'),
    block(projects, 'function pathBasename(', '\n}\n'),
    block(projects, 'function isPathInside(', '\n}\n'),
    block(projects, 'function dialogListHtml(', '\n}\n'),
    read('git-repo-tabs.js'),
    view.slice(0, view.indexOf('// A worktree made outside the app')),
    `paintWorktreesTab = function (project, state, body) { window.__recordPaint('tab', state); };
     paintWorktreeList = function (project, state, body) { window.__recordPaint('list', state); };`,
    ';window.__legacy = { wtTabState, wtPruneDialog, wtMergedDialog, wtSettingsDialog };',
  ].join('\n');
  Reflect.set(window, '__recordPaint', recordPaint);
  window.eval(program);
  return unchecked<LegacyFns>(Reflect.get(window, '__legacy')); // the global the eval'd script sets
}

interface Impl {
  prune: WtActionDialogs['prune'];
  merged: WtActionDialogs['merged'];
  settings: (project: WtActionProject) => Promise<unknown>;
  tabState: (id: string) => WtTabState;
}

function legacyImpl(l: LegacyFns): Impl {
  return { prune: l.wtPruneDialog, merged: l.wtMergedDialog, settings: l.wtSettingsDialog, tabState: l.wtTabState };
}
function twinImpl(): Impl {
  const actions = createWorktreeActions({
    paintTab: (_project, state) => recordPaint('tab', state),
    paintList: (_project, state) => recordPaint('list', state),
  });
  const dialogs = createWorktreeActionDialogs(actions, {
    formDialog: o => wtFormDialog(o),
    previewTemplate: (t, r, ref, root) => wtPreviewTemplate(t, r, ref, root),
    patternsText: l => wtPatternsText(l),
  });
  return { ...dialogs, tabState: wtTabState };
}

// --- Driver ---

const flush = (ms = 15) => new Promise<void>(resolve => setTimeout(resolve, ms));

interface Driver {
  snap(label: string): void;
  flush(ms?: number): Promise<void>;
  click(sel: string): Promise<void>;
  change(sel: string, value: string): Promise<void>;
  input(sel: string, value: string): Promise<void>;
  escape(): Promise<void>;
}

function driver(steps: unknown[], projectId: string, tabState: (id: string) => WtTabState): Driver {
  const el = <T extends Element>(sel: string): T => {
    const found = document.querySelector<T>(sel);
    if (!found) throw new Error(`no ${sel}`);
    return found;
  };
  return {
    snap: (label) => {
      const overlay = document.querySelector('.add-project-overlay');
      steps.push({ label, dialog: overlay ? norm(overlay) : null, dialogOpen: tabState(projectId).dialogOpen });
    },
    flush,
    click: async (sel) => { el<HTMLElement>(sel).click(); await flush(); },
    change: async (sel, value) => {
      const node = el<HTMLSelectElement>(sel);
      node.value = value;
      node.dispatchEvent(new Event('change', { bubbles: true }));
      await flush();
    },
    input: async (sel, value) => {
      const node = el<HTMLInputElement>(sel);
      node.value = value;
      node.dispatchEvent(new Event('input', { bubbles: true }));
      await flush();
    },
    escape: async () => { document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); await flush(); },
  };
}

// --- Scenarios ---

const SHOP = '/work/demo/shop';
const repoShop: WorktreeRepo = { id: `${SHOP}/.git`, name: 'shop', mainPath: SHOP, attachedFolders: [SHOP], worktrees: [] };
const repoBroken: WorktreeRepo = { id: '/work/demo/lib/.git', name: 'lib', mainPath: '/work/demo/lib.git', error: 'not a repo', worktrees: [] };
const FEAT = `${SHOP}.worktrees/feat-cart`;

const OK_LIST = { ok: true, repositories: [{ id: 'r1', name: 'shop', mainPath: SHOP, worktrees: [] }], settings: { sortOrder: 'nameAsc' } };

interface Setup {
  responses?: Record<string, unknown>;
  missingApi?: string[];
  state?: Partial<WtTabState>;
  root?: string | null;
  running?: boolean;
}

let counter = 0;

async function execute(impl: Impl, setup: Setup, run: (impl: Impl, project: WtActionProject & { root?: string | null }, h: Driver) => Promise<unknown>) {
  const project = { id: `p${++counter}`, root: setup.root === undefined ? '/work/demo' : setup.root, folders: [{ path: SHOP }] };
  world.trace = [];
  world.apiCalls = [];
  world.responses = { ...(setup.responses ?? {}), __missing: Object.fromEntries((setup.missingApi ?? []).map(n => [n, true])) };
  world.stateOf = impl.tabState;
  world.projectId = project.id;
  installApi();
  if (setup.running) {
    Reflect.set(globalThis, 'activePtyIds', new Set(['s1']));
    Reflect.set(globalThis, 'sessionMap', new Map([['s1', { sessionId: 's1', projectPath: FEAT, name: 'x' }]]));
    setPageSessions({ active: new Set(['s1']), sessions: new Map([['s1', { sessionId: 's1', projectPath: FEAT, name: 'x' }]]) });
  } else {
    Reflect.deleteProperty(globalThis, 'activePtyIds');
    Reflect.deleteProperty(globalThis, 'sessionMap');
    setPageSessions({ active: new Set(), sessions: null });
  }
  document.body.innerHTML = '<div id="git-workspace-view"><div id="wt-notice"></div><div id="wt-list"></div></div>';
  Reflect.set(window, 'selectedProject', () => ({ id: project.id }));
  Reflect.set(window, 'projectTab', () => 'git');
  Reflect.set(window, 'projectGitView', () => 'worktrees');
  // The twin reads the page through the view's seams (page-deps.ts).
  pointPage('selectedProject', () => ({ id: project.id }));
  pointPage('projectTab', () => 'git');
  pointPage('projectGitView', () => 'worktrees');
  Object.assign(impl.tabState(project.id), setup.state ?? {});
  const steps: unknown[] = [];
  const result = await run(impl, project, driver(steps, project.id, impl.tabState));
  await flush();
  const slot = document.querySelector('#wt-notice');
  const state = stateView(impl.tabState(project.id));
  const out = clone({
    result: result === undefined ? '(undefined)' : result,
    steps,
    api: world.apiCalls,
    page: world.trace,
    slotHtml: slot ? norm(slot) : null,
    overlays: document.querySelectorAll('.add-project-overlay').length,
    state,
  });
  document.body.innerHTML = '';
  return JSON.parse(JSON.stringify(out).split(project.id).join('PROJECT')) as unknown;
}

async function check(name: string, setup: Setup, run: (impl: Impl, project: WtActionProject & { root?: string | null }, h: Driver) => Promise<unknown>) {
  const goldenName = `worktrees-actions-dialogs-${name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/-+$/, '')}`;
  counter += 1000;
  const start = counter;
  let expected: unknown = null;
  if (legacyFns) {
    expected = await execute(legacyImpl(legacyFns), setup, run);
    golden.expectGolden(goldenName, expected, { dir: GOLDENS });
  }
  counter = start;
  const actual = await execute(twinImpl(), setup, run);
  if (legacyFns) expect(actual).toEqual(expected);
  golden.matchGolden(goldenName, actual, { dir: GOLDENS });
}

beforeAll(() => {
  installApi();
  if (hasLegacy) legacyFns = loadLegacy();
});

afterAll(() => {
  document.body.innerHTML = '';
  resetWorktreesPage();
  for (const name of ['__legacy', '__recordPaint', 'api', 'selectedProject', 'projectTab', 'projectGitView', 'activePtyIds', 'sessionMap']) Reflect.deleteProperty(globalThis, name);
});

// The TS twin runs over the real React frame (WtFormDialog) and builders; the legacy capture runs only while the legacy file exists.
const suite = describe;

const OK = '.add-project-add-btn';
const CANCEL = '.add-project-cancel-btn';

suite('wtPruneDialog', () => {
  const preview = (extra: Record<string, unknown>) => ({ previewWorktreePrune: { ok: true, worktrees: [], ...extra }, getProjectWorktrees: OK_LIST });
  const record = (name: string, setup: Setup, steps: (h: Driver) => Promise<void>) =>
    test(name, () => check(`prune-${name}`, setup, async (impl, project, h) => {
      const p = impl.prune(project, repoShop);
      await h.flush();
      await steps(h);
      return Promise.race([p, flush(40).then(() => '(still open)')]);
    }));

  test('preview fails', () => check('prune-preview-error', { responses: { previewWorktreePrune: { ok: false, error: 'No <git>' } } }, (impl, project) => impl.prune(project, repoShop)));
  test('preview fails without text', () => check('prune-preview-error-default', { responses: { previewWorktreePrune: { ok: false } } }, (impl, project) => impl.prune(project, repoShop)));
  test('preview api missing', () => check('prune-preview-missing', { missingApi: ['previewWorktreePrune'] }, (impl, project) => impl.prune(project, repoShop)));
  test('nothing to prune', () => check('prune-nothing', { responses: preview({}) }, (impl, project) => impl.prune(project, repoShop)));

  record('one record, cancel', { responses: preview({ worktrees: [{ path: `${SHOP}.worktrees/gone`, branch: 'old/gone', reason: 'gitdir missing' }] }) }, async (h) => { h.snap('open'); await h.click(CANCEL); h.snap('closed'); });
  record('several records, confirm', { responses: { ...preview({ worktrees: [{ path: `${SHOP}.worktrees/a`, branch: 'a' }, { path: `${SHOP}.worktrees/b` }, { path: '/srv/demo/c', reason: 'x <y>' }], staleFolders: [] }), pruneWorktrees: { ok: true, pruned: 3 } } }, async (h) => { h.snap('open'); await h.click(OK); h.snap('closed'); });
  record('a long list', { responses: { ...preview({ worktrees: Array.from({ length: 11 }, (_, i) => ({ path: `${SHOP}.worktrees/w${i}`, branch: `b${i}` })) }), pruneWorktrees: { ok: true, pruned: 11 } } }, async (h) => { h.snap('open'); await h.click(OK); });
  record('stale folders only, detach ticked', { responses: { ...preview({ staleFolders: [{ path: '/work/demo/gone-folder' }] }), pruneWorktrees: { ok: true, pruned: 0, detached: 1 } } }, async (h) => { h.snap('open'); await h.click(OK); });
  record('stale folders, detach unticked', { responses: { ...preview({ worktrees: [{ path: `${SHOP}.worktrees/a` }], staleFolders: [{ path: '/work/demo/g1' }, { path: '/work/demo/g2' }] }), pruneWorktrees: { ok: true, pruned: 1, detached: 0 } } }, async (h) => { await h.click('#wt-p-detach'); h.snap('unticked'); await h.click(OK); });
  record('stale folders, detached two', { responses: { ...preview({ worktrees: [{ path: `${SHOP}.worktrees/a` }], staleFolders: [{ path: '/work/demo/g1' }, { path: '/work/demo/g2' }] }), pruneWorktrees: { ok: true, pruned: 1, detached: 2 } } }, async (h) => { await h.click(OK); });
  record('prune fails: error shown, stays open', { responses: { ...preview({ worktrees: [{ path: `${SHOP}.worktrees/a` }] }), pruneWorktrees: { ok: false, error: 'locked <x>' } } }, async (h) => { await h.click(OK); h.snap('error'); await h.click(CANCEL); });
  record('prune fails without text', { responses: { ...preview({ worktrees: [{ path: `${SHOP}.worktrees/a` }] }), pruneWorktrees: { ok: false } } }, async (h) => { await h.click(OK); h.snap('error'); await h.escape(); h.snap('after escape'); });
  record('prune throws', { responses: { ...preview({ worktrees: [{ path: `${SHOP}.worktrees/a` }] }), pruneWorktrees: new Error('crash') } }, async (h) => { await h.click(OK); h.snap('error'); await h.escape(); });
});

suite('wtMergedDialog', () => {
  const item = (branch: string, extra: Record<string, unknown> = {}) => ({ path: `${SHOP}.worktrees/${branch}`, branch, eligible: true, ...extra });
  const merged = { ok: true, base: 'main', worktrees: [item('done-1'), item('done-2', { fresh: true }), item('locked-3', { eligible: false, reason: 'locked' }), { ...item('feat-cart'), path: FEAT }] };
  const branches = { local: [{ name: 'main' }, { name: 'develop' }], remote: [{ name: 'origin/main' }] };
  const base = (extra: Record<string, unknown> = {}): Record<string, unknown> => ({ getMergedWorktrees: merged, listWorktreeBranches: branches, getProjectWorktrees: OK_LIST, removeWorktree: { ok: true }, ...extra });
  const record = (name: string, setup: Setup, steps: (h: Driver) => Promise<void>) =>
    test(name, () => check(`merged-${name}`, setup, async (impl, project, h) => {
      const p = impl.merged(project, repoShop);
      await h.flush();
      await steps(h);
      return Promise.race([p, flush(60).then(() => '(still open)')]);
    }));

  test('lookup fails', () => check('merged-error', { responses: { getMergedWorktrees: { ok: false, error: 'No base' } } }, (impl, project) => impl.merged(project, repoShop)));
  test('lookup fails without text', () => check('merged-error-default', { responses: { getMergedWorktrees: { ok: false } } }, (impl, project) => impl.merged(project, repoShop)));
  test('lookup api missing', () => check('merged-missing', { missingApi: ['getMergedWorktrees'] }, (impl, project) => impl.merged(project, repoShop)));

  record('open, untick all: the button is disabled, cancel', { responses: base() }, async (h) => { h.snap('open'); await h.click('input[data-merged="0"]'); await h.click('input[data-merged="3"]'); h.snap('none ticked'); await h.click(OK); h.snap('after click on a disabled button'); await h.click(CANCEL); });
  record('base not in the branches', { responses: base({ getMergedWorktrees: { ...merged, base: 'trunk' } }) }, async (h) => { h.snap('open'); await h.click(CANCEL); });
  record('no branch list', { responses: base({ listWorktreeBranches: { error: 'no' } }) }, async (h) => { h.snap('open'); await h.click(CANCEL); });
  record('no merged worktree', { responses: base({ getMergedWorktrees: { ok: true, base: 'main', worktrees: [] } }) }, async (h) => { h.snap('open'); await h.click(CANCEL); });
  record('a running session is not ticked', { running: true, state: { repositories: [{ id: 'r1', name: 'shop', mainPath: SHOP, worktrees: [{ path: FEAT, branch: 'feat-cart' }] }] }, responses: base() }, async (h) => { h.snap('open'); await h.click(CANCEL); });
  record('tick one and remove, branches too', { responses: base() }, async (h) => { await h.click('input[data-merged="3"]'); h.snap('ticked'); await h.click(OK); h.snap('closed'); });
  record('remove all eligible, branches kept', { responses: base() }, async (h) => { await h.click('input[data-merged="1"]'); await h.click('#wt-x-branches'); h.snap('ticked'); await h.click(OK); });
  record('a removal fails and a branch stays', { responses: base({ removeWorktree: (_id: string, p: string) => (p.endsWith('done-1') ? { ok: false, error: 'dirty' } : p.endsWith('feat-cart') ? { ok: true, branchError: 'not merged\nmore' } : { ok: false }) }) }, async (h) => { await h.click('input[data-merged="3"]'); await h.click(OK); });
  record('removal throws', { responses: base({ removeWorktree: new Error('boom') }) }, async (h) => { await h.click(OK); });
  record('change the base', { responses: base({ getMergedWorktrees: (_id: string, _p: string, b: string) => (b === 'develop' ? { ok: true, base: 'develop', worktrees: [item('other-1')] } : merged) }) }, async (h) => { await h.change('#wt-x-base', 'develop'); h.snap('develop'); await h.click(CANCEL); });
  record('change the base, it fails', { responses: base({ getMergedWorktrees: (_id: string, _p: string, b: string) => (b === 'develop' ? { ok: false, error: 'No such <branch>' } : merged) }) }, async (h) => { await h.change('#wt-x-base', 'develop'); h.snap('failed'); await h.click(CANCEL); });
  record('change the base, it fails without text', { responses: base({ getMergedWorktrees: (_id: string, _p: string, b: string) => (b === 'develop' ? { ok: false } : merged) }) }, async (h) => { await h.change('#wt-x-base', 'develop'); h.snap('failed'); await h.escape(); });
  record('the older base answer is dropped', { responses: base({ getMergedWorktrees: (_id: string, _p: string, b: string) => (b === 'develop' ? new Promise(r => setTimeout(() => r({ ok: true, base: 'develop', worktrees: [item('slow-1')] }), 25)) : b === 'origin/main' ? { ok: true, base: 'origin/main', worktrees: [item('fast-1')] } : merged) }) }, async (h) => {
    await h.change('#wt-x-base', 'develop');
    await h.change('#wt-x-base', 'origin/main');
    await h.flush(50);
    h.snap('after both');
    await h.click(CANCEL);
  });
});

suite('wtSettingsDialog', () => {
  const full = { pathTemplate: '$BASE_PATH.worktrees/$REF_NAME', copyPatterns: ['.env*', 'config/local.json'], copyIgnores: ['.env.example'], postCreateCmd: 'npm i "x"', preRemoveCmd: 'npm run <down>', startAfterCreate: 'codex', sortOrder: 'nameAsc' };
  const record = (name: string, setup: Setup, steps: (h: Driver) => Promise<void>) =>
    test(name, () => check(`settings-${name}`, setup, async (impl, project, h) => {
      const p = impl.settings(project);
      await h.flush();
      await steps(h);
      return Promise.race([p, flush(40).then(() => '(still open)')]);
    }));

  record('no settings, no repositories', {}, async (h) => { h.snap('open'); await h.click(CANCEL); });
  record('full settings, a repository for the preview', { state: { settings: full, repositories: [repoBroken, repoShop] } }, async (h) => { h.snap('open'); await h.click(CANCEL); });
  record('settings without a project root', { root: null, state: { settings: full, repositories: [repoShop] } }, async (h) => { h.snap('open'); await h.click(CANCEL); });
  record('only broken repositories: no preview', { state: { settings: {}, repositories: [repoBroken] } }, async (h) => { await h.input('#wt-s-template', 'x'); h.snap('open'); await h.escape(); });
  record('typing in the template updates the preview', { state: { settings: full, repositories: [repoShop] } }, async (h) => {
    await h.input('#wt-s-template', '$BASE_ROOT/wt/$BASE_NAME-$REF_NAME-$INDEX-$PROJECT_ROOT');
    h.snap('typed');
    await h.input('#wt-s-template', '');
    h.snap('emptied');
    await h.click(CANCEL);
  });
  record('save', { state: { settings: full, repositories: [repoShop] }, responses: { setWorktreeSettings: { ok: true, settings: { ...full, pathTemplate: '/x' } }, getProjectWorktrees: OK_LIST } }, async (h) => {
    await h.input('#wt-s-template', '  /work/demo/$REF_NAME  ');
    await h.input('#wt-s-copy', '.env\n.npmrc');
    await h.input('#wt-s-ignore', '');
    await h.input('#wt-s-post', 'make');
    await h.input('#wt-s-pre', 'make clean');
    await h.change('#wt-s-after', 'terminal');
    await h.click(OK);
    h.snap('closed');
  });
  record('save with defaults', { responses: { setWorktreeSettings: { ok: true } } }, async (h) => { await h.click(OK); });
  record('save fails', { state: { settings: full }, responses: { setWorktreeSettings: { ok: false, error: 'Bad <template>' } } }, async (h) => { await h.click(OK); h.snap('error'); await h.click(CANCEL); });
  record('save fails without text', { state: { settings: full }, responses: { setWorktreeSettings: { ok: false } } }, async (h) => { await h.click(OK); h.snap('error'); await h.escape(); });
  record('save api missing', { missingApi: ['setWorktreeSettings'] }, async (h) => { await h.click(OK); h.snap('error'); await h.escape(); });
});

export type { WtApiResult };
