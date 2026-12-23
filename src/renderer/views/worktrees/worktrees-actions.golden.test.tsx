// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Worktrees tab's actions (wtApi,
// wtSetNotice, wtReload, wtLaunchTarget, wtStartSession, wtOpenFolder,
// wtCopyPath, wtOpenInGitTab, wtOpenInGitGraph, wtToggleGroup, wtRun, wtAttach,
// wtDetach, wtUnlock, wtRepair, wtRepairMoved) against their TS twin. Each
// scenario runs the same inputs through both and records the window.api calls
// (channel, arguments, and the notice showing when the call is made), the calls
// into the page (launch, Git tab, Git Graph, the paint functions, the dialog),
// the return value, the notice slot and the tab's state. The legacy records are
// the goldens in testing/golden/r7/__goldens__/worktrees-actions-*.json; without
// the legacy file the twin runs against them alone.
// Run: npx vitest run src/renderer/views/worktrees/worktrees-actions
/// <reference types="node" />
import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'vitest';
import path from 'node:path';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import { createWorktreeActions, wtApi, wtHomeDir, wtTabState } from './worktrees-actions';
import type { WtPageDeps } from './page-deps';
import { pagePart, pointPageLoosely } from '../../../../testing/worktrees-page';
import type { WtActionProject, WtActions, WtApiResult, WtDialogOptions, WtTabState } from './worktrees-actions';
import type { Worktree, WorktreeRepo, WtNotice } from './worktrees-list';
import { golden } from '../../../../testing/golden-api';
import type { LaunchTarget } from '../projects/types';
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
  const to = source.indexOf(end, from);
  return source.slice(from, to + end.length);
}

// --- The world both sides see: a recording page and a scripted window.api ---

type Trace = unknown[];
interface World {
  trace: Trace;
  apiCalls: unknown[];
  responses: Record<string, unknown>;
  dialogAnswer: unknown;
  /** The state of the project the scenario runs on, read when an api call is recorded. */
  stateOf: (id: string) => WtTabState;
  active: { projectId: string | null; tab: string; view: string };
  sessionOptions: Record<string, unknown> | null;
}

const world: World = {
  trace: [], apiCalls: [], responses: {}, dialogAnswer: true, stateOf: () => partly<WtTabState>({}),
  active: { projectId: null, tab: 'git', view: 'worktrees' }, sessionOptions: null,
};

const clone = <T,>(value: T): T => (value === undefined ? value : JSON.parse(JSON.stringify(value)) as T);
const norm = (node: Node) => golden.normalizeHtml(node, { inner: true });
const stateView = (state: WtTabState) => clone({ ...state, rows: undefined, askedAt: undefined });

const gitTabStates = new Map<string, { selectedRepo: string | null }>();
const gitGraphStates = new Map<string, { selectedRepo: string | null; selectedHash: string | null; detailsData: unknown; repositories: unknown }>();

function installPage(missing: string[] = []) {
  const set = (name: keyof WtPageDeps, fn: (...args: never[]) => unknown) => {
    if (missing.includes(name)) Reflect.deleteProperty(window, name); else Reflect.set(window, name, fn);
    // The twin reads the page through the view's seams (page-deps.ts).
    pointPageLoosely(name, fn);
    if (name === 'gitTabState' || name === 'gitGraphState' || name === 'gitGraphSaveUiPrefs') pagePart(name, !missing.includes(name));
  };
  set('selectedProject', () => (world.active.projectId ? { id: world.active.projectId } : null));
  set('projectTab', () => world.active.tab);
  set('projectGitView', () => world.active.view);
  set('launchTargetFor', (project: { id: string }) => ({ projectId: project.id, projectPath: '/work/demo', trackId: 't1' }));
  set('launchTerminalSession', (target: unknown) => { world.trace.push(['launchTerminalSession', clone(target)]); return 'terminal-started'; });
  set('resolveDefaultSessionOptions', async (target: unknown) => {
    world.trace.push(['resolveDefaultSessionOptions', clone(target)]);
    return clone(world.sessionOptions) ?? { runtime: 'claude', worktree: true, worktreeName: 'wt-1', model: 'fast' };
  });
  set('launchNewSession', (target: unknown, options: unknown) => { world.trace.push(['launchNewSession', clone(target), clone(options)]); return 'session-started'; });
  set('setProjectGitView', (project: { id: string }, view: string) => { world.trace.push(['setProjectGitView', project.id, view]); });
  set('setProjectTab', (project: { id: string }, tab: string) => { world.trace.push(['setProjectTab', project.id, tab]); });
  set('showProjectTab', (project: { id: string }, tab: string) => { world.trace.push(['showProjectTab', project.id, tab]); });
  set('renderOverview', () => { world.trace.push(['renderOverview']); });
  set('gitTabState', (id: string) => {
    if (!gitTabStates.has(id)) gitTabStates.set(id, { selectedRepo: null });
    return gitTabStates.get(id);
  });
  set('gitGraphState', (id: string) => {
    if (!gitGraphStates.has(id)) gitGraphStates.set(id, { selectedRepo: '/work/demo/other', selectedHash: 'abc', detailsData: { x: 1 }, repositories: [1] });
    return gitGraphStates.get(id);
  });
  set('gitGraphSaveUiPrefs', (id: string, state: unknown) => { world.trace.push(['gitGraphSaveUiPrefs', id, clone(state)]); });
}

function installApi(missing: string[] = []) {
  const names = [
    'getProjectWorktrees', 'openPath', 'writeClipboard', 'setWorktreeSettings', 'attachWorktreeToProject', 'detachWorktreeFromProject',
    'unlockWorktree', 'repairWorktrees', 'browseFolder',
  ];
  const api: Record<string, unknown> = { platform: 'linux' };
  for (const name of names) {
    if (missing.includes(name)) continue;
    api[name] = (...args: unknown[]): unknown => {
      const projectId = typeof args[0] === 'string' ? args[0] : world.active.projectId;
      const state = projectId ? world.stateOf(projectId) : null;
      const slot = document.querySelector('#wt-notice');
      world.apiCalls.push({ name, args: clone(args), notice: clone(state?.notice ?? null), slot: slot ? norm(slot) : null });
      const response = world.responses[name];
      const answered: unknown = typeof response === 'function' ? Reflect.apply(response, undefined, args) : response;
      if (typeof response === 'function') return answered;
      if (response instanceof Error) throw response;
      return response;
    };
  }
  Reflect.set(window, 'api', api);
}

// --- Legacy side ---

interface LegacyFns {
  wtApi(name: string, ...args: unknown[]): Promise<WtApiResult>;
  wtTabState(id: string): WtTabState;
  wtSetNotice(project: WtActionProject, notice: unknown): void;
  wtReload(project: WtActionProject, options?: { notice?: boolean }): Promise<void>;
  wtLaunchTarget(project: WtActionProject, wt: Worktree): LaunchTarget;
  wtStartSession(project: WtActionProject, wt: Worktree, runtime: string): Promise<unknown>;
  wtOpenFolder(project: WtActionProject, p: string): Promise<void>;
  wtCopyPath(project: WtActionProject, p: string): Promise<void>;
  wtOpenInGitTab(project: WtActionProject, folder: unknown): void;
  wtOpenInGitGraph(project: WtActionProject, folder: unknown): void;
  wtToggleGroup(project: WtActionProject, repo: WorktreeRepo): void;
  wtAttach(project: WtActionProject, wt: Worktree): Promise<WtApiResult | null>;
  wtDetach(project: WtActionProject, repo: WorktreeRepo, wt: Worktree): Promise<WtApiResult | null>;
  wtUnlock(project: WtActionProject, wt: Worktree): Promise<WtApiResult | null>;
  wtRepair(project: WtActionProject, repo: WorktreeRepo, paths: string[]): Promise<WtApiResult | null>;
  wtRepairMoved(project: WtActionProject, repo: WorktreeRepo): Promise<WtApiResult | null>;
  homeDir(): string;
}

const FNS = [
  'wtApi', 'wtTabState', 'wtSetNotice', 'wtReload', 'wtLaunchTarget', 'wtStartSession', 'wtOpenFolder', 'wtCopyPath', 'wtOpenInGitTab',
  'wtOpenInGitGraph', 'wtToggleGroup', 'wtAttach', 'wtDetach', 'wtUnlock', 'wtRepair', 'wtRepairMoved',
];

function loadLegacy(): LegacyFns {
  for (const file of ['session-config.js', 'repo-colors.js', 'repo-selection.js']) window.eval(read(file));
  for (const file of ['action-icons.js', 'icons.js']) window.eval(read(file));
  const view = read('project-worktrees-view.js');
  const projects = read('projects-view.js');
  const program = [
    read('utils.js'),
    block(projects, 'const PICONS = {', '\n};\n'),
    block(projects, 'function pathBasename(', '\n}\n'),
    block(projects, 'function isPathInside(', '\n}\n'),
    read('git-repo-tabs.js'),
    view.slice(0, view.indexOf('// A worktree made outside the app')),
    // the parts that paint or open a dialog are recorded, as the twin's environment records them
    `wtFormDialog = async function (options) { window.__recordDialog(options); return window.__dialogAnswer(); };
     paintWorktreesTab = function (project, state, body) { window.__recordPaint('tab', state); };
     paintWorktreeList = function (project, state, body) { window.__recordPaint('list', state); };`,
    `;window.__legacy = { ${FNS.join(', ')}, homeDir: () => wtHomeDir };`,
  ].join('\n');
  Reflect.set(window, '__recordDialog', recordDialog);
  Reflect.set(window, '__recordPaint', recordPaint);
  Reflect.set(window, '__dialogAnswer', () => world.dialogAnswer);
  window.eval(program);
  return unchecked<LegacyFns>(Reflect.get(window, '__legacy')); // the global the eval'd script sets
}

function recordDialog(options: WtDialogOptions) {
  world.trace.push(['formDialog', { title: options.title, html: options.html, confirm: options.confirm, danger: options.danger, wide: options.wide }]);
}
function recordPaint(kind: string, state: WtTabState) {
  world.trace.push(['paint', kind, stateView(state), document.querySelector('#wt-list') ? 'list-present' : 'no-list']);
}

// --- The two implementations behind one shape ---

interface Impl {
  actions: Pick<WtActions, 'setNotice' | 'reload' | 'launchTarget' | 'startSession' | 'openFolder' | 'copyPath' | 'openInGitTab' | 'openInGitGraph' | 'toggleGroup' | 'attach' | 'detach' | 'unlock' | 'repair' | 'repairMoved'>;
  api: (name: string, ...args: unknown[]) => Promise<WtApiResult>;
  tabState: (id: string) => WtTabState;
  homeDir: () => string;
}

let legacyFns: LegacyFns | null = null;

function legacyImpl(l: LegacyFns): Impl {
  return {
    actions: {
      setNotice: l.wtSetNotice, reload: l.wtReload, launchTarget: l.wtLaunchTarget, startSession: l.wtStartSession,
      openFolder: l.wtOpenFolder, copyPath: l.wtCopyPath, openInGitTab: l.wtOpenInGitTab, openInGitGraph: l.wtOpenInGitGraph,
      toggleGroup: l.wtToggleGroup, attach: l.wtAttach, detach: l.wtDetach, unlock: l.wtUnlock,
      repair: l.wtRepair, repairMoved: l.wtRepairMoved,
    },
    api: l.wtApi, tabState: l.wtTabState, homeDir: l.homeDir,
  };
}

function twinImpl(): Impl {
  const actions = createWorktreeActions({
    paintTab: (_project, state) => recordPaint('tab', state),
    paintList: (_project, state) => recordPaint('list', state),
    formDialog: (options) => { recordDialog(options); return Promise.resolve(world.dialogAnswer); },
  });
  return { actions, api: wtApi, tabState: wtTabState, homeDir: wtHomeDir };
}

// --- Scenarios ---

const BODY_WITH_LIST = '<div id="wt-notice"></div><div id="wt-list"></div>';
const BODY_NO_LIST = '<div id="wt-notice"></div>';
const SHOP = '/work/demo/shop';

const mk = (fields: Partial<Worktree> & { path: string }): Worktree => ({ exists: true, attached: false, kind: 'classic', ...fields });
const repoShop: WorktreeRepo = { id: `${SHOP}/.git`, name: 'shop', mainPath: SHOP, attachedFolders: [SHOP], worktrees: [] };
const repoNested: WorktreeRepo = { id: '/work/demo/pkg/.git', name: 'pkg', mainPath: '/work/demo/pkg', nested: true, worktrees: [] };
const wtMain = mk({ path: SHOP, branch: 'main', isMain: true, kind: 'main', attached: true });
const wtFeat = mk({ path: `${SHOP}.worktrees/feat-cart`, branch: 'feat/cart', attached: false });
const wtDetached = mk({ path: `${SHOP}.worktrees/ab`, branch: null, head: 'abcdef1234567890', detached: true });
const wtBare = mk({ path: `${SHOP}.git`, bare: true });

let counter = 0;
const nextProject = (): WtActionProject => ({ id: `p${++counter}`, folders: [{ path: SHOP }, { path: `${SHOP}.worktrees/feat-cart` }] });

interface Setup {
  body?: string | null;
  responses?: Record<string, unknown>;
  dialogAnswer?: unknown;
  missingApi?: string[];
  missingPage?: string[];
  state?: Partial<WtTabState>;
  options?: Record<string, unknown> | null;
  /** not the project on screen */
  inactive?: boolean;
  tab?: string;
  view?: string;
}

/** Run one scenario through an implementation and record everything it did. */
async function execute(impl: Impl, setup: Setup, run: (impl: Impl, project: WtActionProject) => Promise<unknown> | unknown) {
  const project = nextProject();
  world.trace = [];
  world.apiCalls = [];
  world.responses = setup.responses ?? {};
  world.dialogAnswer = setup.dialogAnswer ?? true;
  world.sessionOptions = setup.options ?? null;
  world.stateOf = impl.tabState;
  world.active = { projectId: setup.inactive ? 'another' : project.id, tab: setup.tab ?? 'git', view: setup.view ?? 'worktrees' };
  installApi(setup.missingApi);
  installPage(setup.missingPage);
  gitTabStates.clear();
  gitGraphStates.clear();
  document.body.innerHTML = setup.body === null ? '' : `<div id="git-workspace-view">${setup.body ?? BODY_WITH_LIST}</div>`;
  Object.assign(impl.tabState(project.id), setup.state ?? {});
  const result = await run(impl, project);
  const slot = document.querySelector('#wt-notice');
  const body = document.querySelector('#git-workspace-view');
  const state = stateView(impl.tabState(project.id));
  return clone({
    result: result === undefined ? '(undefined)' : result,
    api: world.apiCalls,
    page: world.trace.map(entry => JSON.parse(JSON.stringify(entry).split(project.id).join('PROJECT')) as unknown),
    slotHtml: slot ? norm(slot) : null,
    bodyHtml: body ? norm(body) : null,
    state,
    homeDir: impl.homeDir(),
    gitTab: [...gitTabStates.entries()].map(([id, s]) => [id === project.id ? 'PROJECT' : id, s]),
    gitGraph: [...gitGraphStates.entries()].map(([id, s]) => [id === project.id ? 'PROJECT' : id, s]),
  });
}

function scrub<T>(value: T, project: string): T {
  return JSON.parse(JSON.stringify(value).split(project).join('PROJECT')) as T;
}

/** Legacy run -> golden; twin run compared with it and with the golden. */
async function check(name: string, setup: Setup, run: (impl: Impl, project: WtActionProject) => Promise<unknown> | unknown) {
  const goldenName = `worktrees-actions-${name}`;
  counter += 1000;
  const startCounter = counter;
  let expected: unknown = null;
  if (legacyFns) {
    expected = scrub(await execute(legacyImpl(legacyFns), setup, run), `p${startCounter + 1}`);
    golden.expectGolden(goldenName, expected, { dir: GOLDENS });
  }
  counter = startCounter;
  const actual = scrub(await execute(twinImpl(), setup, run), `p${startCounter + 1}`);
  if (legacyFns) expect(actual).toEqual(expected);
  golden.matchGolden(goldenName, actual, { dir: GOLDENS });
}

beforeAll(() => {
  installPage();
  installApi();
  if (hasLegacy) legacyFns = loadLegacy();
});

beforeEach(() => {
  Reflect.deleteProperty(window, 'confirm');
});

afterAll(() => {
  document.body.innerHTML = '';
  for (const name of ['__legacy', '__recordDialog', '__recordPaint', '__dialogAnswer', 'api']) Reflect.deleteProperty(window, name);
});

const OK_LIST = { ok: true, repositories: [{ id: 'r1', name: 'shop', mainPath: SHOP, worktrees: [] }], settings: { sortOrder: 'nameAsc' }, homeDir: '/home/demo' };

describe('wtApi', () => {
  const cases: [string, Setup][] = [
    ['value', { responses: { openPath: { ok: true } } }],
    ['missing-method', { missingApi: ['openPath'] }],
    ['returns-undefined', { responses: { openPath: undefined } }],
    ['returns-null', { responses: { openPath: null } }],
    ['returns-zero', { responses: { openPath: 0 } }],
    ['throws-error', { responses: { openPath: new Error('boom <b>') } }],
    ['throws-empty-message', { responses: { openPath: new Error('') } }],
    ['rejects-string', { responses: { openPath: () => Promise.reject('plain text') } }],
    ['rejects-error', { responses: { openPath: () => Promise.reject(new Error('later')) } }],
  ];
  for (const [name, setup] of cases) {
    test(name, () => check(`api-${name}`, setup, (impl) => impl.api('openPath', '/work/demo/x', { a: 1 })));
  }
});

describe('wtSetNotice', () => {
  const notices: [string, WtNotice | null][] = [
    ['busy', { kind: 'busy', text: 'Working <hard>…' }],
    ['ok-with-output', { kind: 'ok', text: 'Done "now"', output: 'line 1\nline <2>' }],
    ['error', { kind: 'error', text: 'Failed & stopped', output: null }],
    ['null', null],
  ];
  for (const [name, notice] of notices) {
    test(`on screen: ${name}`, () => check(`notice-${name}`, {}, (impl, project) => { impl.actions.setNotice(project, notice); }));
  }
  test('not on screen: the state keeps it', () => check('notice-inactive', { inactive: true }, (impl, project) => { impl.actions.setNotice(project, { kind: 'info', text: 'kept' }); }));
  test('no body', () => check('notice-no-body', { body: null }, (impl, project) => { impl.actions.setNotice(project, { kind: 'info', text: 'kept' }); }));
  test('other tab', () => check('notice-other-tab', { tab: 'changes' }, (impl, project) => { impl.actions.setNotice(project, { kind: 'info', text: 'kept' }); }));
  test('other git view', () => check('notice-other-view', { view: 'history' }, (impl, project) => { impl.actions.setNotice(project, { kind: 'info', text: 'kept' }); }));
  test('no slot', () => check('notice-no-slot', { body: '<div id="wt-list"></div>' }, (impl, project) => { impl.actions.setNotice(project, { kind: 'info', text: 'kept' }); }));
  test('the close button clears it', () => check('notice-dismiss', {}, (impl, project) => {
    impl.actions.setNotice(project, { kind: 'error', text: 'Oops', output: 'x' });
    document.querySelector<HTMLElement>('#wt-notice .wt-notice-close')?.click();
    return impl.tabState(project.id).notice;
  }));
  test('busy has no close button', () => check('notice-busy-no-close', {}, (impl, project) => {
    impl.actions.setNotice(project, { kind: 'busy', text: 'Wait' });
    return document.querySelectorAll('#wt-notice .wt-notice-close').length;
  }));
});

describe('wtReload', () => {
  test('first load paints the whole tab', () => check('reload-first', { body: BODY_NO_LIST, responses: { getProjectWorktrees: OK_LIST } }, (impl, project) => impl.actions.reload(project)));
  test('first load with a notice', () => check('reload-first-notice', { body: BODY_NO_LIST, responses: { getProjectWorktrees: OK_LIST } }, (impl, project) => impl.actions.reload(project, { notice: true })));
  test('second load paints the list', () => check('reload-second', { state: { repositories: [] }, responses: { getProjectWorktrees: OK_LIST } }, (impl, project) => impl.actions.reload(project)));
  test('second load, notice cleared when busy', () => check('reload-second-notice', { state: { repositories: [] }, responses: { getProjectWorktrees: OK_LIST } }, async (impl, project) => {
    await impl.actions.reload(project, { notice: true });
    return impl.tabState(project.id).notice;
  }));
  test('second load keeps an other notice', () => check('reload-keeps-notice', { state: { repositories: [], notice: { kind: 'ok', text: 'kept' } }, responses: { getProjectWorktrees: OK_LIST } }, (impl, project) => impl.actions.reload(project, { notice: true })));
  test('list element missing: whole tab again', () => check('reload-no-list', { body: BODY_NO_LIST, state: { repositories: [] }, responses: { getProjectWorktrees: OK_LIST } }, (impl, project) => impl.actions.reload(project)));
  test('no body: state only', () => check('reload-no-body', { body: null, responses: { getProjectWorktrees: OK_LIST } }, (impl, project) => impl.actions.reload(project)));
  test('not on screen', () => check('reload-inactive', { inactive: true, responses: { getProjectWorktrees: OK_LIST } }, (impl, project) => impl.actions.reload(project)));
  test('no repositories, no settings, no home', () => check('reload-bare-ok', { state: { repositories: [], settings: { collapsedGroups: ['a'] } }, responses: { getProjectWorktrees: { ok: true } } }, (impl, project) => impl.actions.reload(project)));
  test('error the first time: the empty state', () => check('reload-error-first', { responses: { getProjectWorktrees: { ok: false, error: 'git <failed> & "so"' } } }, (impl, project) => impl.actions.reload(project)));
  test('error without text', () => check('reload-error-default-text', { responses: { getProjectWorktrees: { ok: false } } }, (impl, project) => impl.actions.reload(project)));
  test('error the first time, no body', () => check('reload-error-first-no-body', { body: null, responses: { getProjectWorktrees: { ok: false, error: 'x' } } }, (impl, project) => impl.actions.reload(project)));
  test('error after a load: a notice', () => check('reload-error-later', { state: { repositories: [] }, responses: { getProjectWorktrees: { ok: false, error: 'Lost it' } } }, (impl, project) => impl.actions.reload(project)));
  test('api missing', () => check('reload-api-missing', { missingApi: ['getProjectWorktrees'] }, (impl, project) => impl.actions.reload(project)));
  test('api throws', () => check('reload-api-throws', { state: { repositories: [] }, responses: { getProjectWorktrees: new Error('crash') } }, (impl, project) => impl.actions.reload(project)));
  test('the older request is dropped', () => check('reload-stale', { state: { repositories: [] }, responses: { getProjectWorktrees: OK_LIST } }, async (impl, project) => {
    await Promise.all([impl.actions.reload(project, { notice: true }), impl.actions.reload(project)]);
    return impl.tabState(project.id).request;
  }));
});

describe('launch', () => {
  test('wtLaunchTarget', () => check('launch-target', {}, (impl, project) => impl.actions.launchTarget(project, wtFeat)));
  test('a terminal', () => check('launch-terminal', {}, (impl, project) => impl.actions.startSession(project, wtFeat, 'terminal')));
  test('claude: never another worktree', () => check('launch-claude', {}, (impl, project) => impl.actions.startSession(project, wtFeat, 'claude')));
  test('codex with other defaults', () => check('launch-codex', { options: { runtime: 'x', foo: 1 } }, (impl, project) => impl.actions.startSession(project, wtFeat, 'codex')));
  test('opencode', () => check('launch-opencode', {}, (impl, project) => impl.actions.startSession(project, wtMain, 'opencode')));
});

describe('open and copy', () => {
  test('open a folder', () => check('open-folder', { responses: { openPath: { ok: true } } }, (impl, project) => impl.actions.openFolder(project, `${SHOP}.worktrees/feat-cart`)));
  test('open a folder, error', () => check('open-folder-error', { responses: { openPath: { error: 'No such <folder>' } } }, (impl, project) => impl.actions.openFolder(project, '/work/demo/gone')));
  test('open a folder, throws', () => check('open-folder-throws', { responses: { openPath: new Error('denied') } }, (impl, project) => impl.actions.openFolder(project, '/work/demo/gone')));
  test('open a folder, api missing', () => check('open-folder-missing', { missingApi: ['openPath'] }, (impl, project) => impl.actions.openFolder(project, '/work/demo/gone')));
  test('copy a path', () => check('copy-path', { responses: { writeClipboard: { ok: true } } }, (impl, project) => impl.actions.copyPath(project, `${SHOP}.worktrees/a&b`)));
  test('copy a path, api missing: still says copied', () => check('copy-path-missing', { missingApi: ['writeClipboard'] }, (impl, project) => impl.actions.copyPath(project, SHOP)));
});

describe('the Git tab and the Git Graph', () => {
  test('Git tab', () => check('git-tab', {}, (impl, project) => impl.actions.openInGitTab(project, { path: SHOP })));
  test('Git tab, no folder', () => check('git-tab-no-folder', {}, (impl, project) => impl.actions.openInGitTab(project, null)));
  test('Git tab, no gitTabState', () => check('git-tab-no-state', { missingPage: ['gitTabState'] }, (impl, project) => impl.actions.openInGitTab(project, { path: SHOP })));
  test('Git Graph, another folder', () => check('graph-other', {}, (impl, project) => impl.actions.openInGitGraph(project, { path: SHOP })));
  test('Git Graph, the same folder', () => check('graph-same', {}, (impl, project) => {
    (Reflect.get(window, 'gitGraphState') as (id: string) => { selectedRepo: string })(project.id).selectedRepo = SHOP;
    impl.actions.openInGitGraph(project, { path: SHOP });
  }));
  test('Git Graph, no folder', () => check('graph-no-folder', {}, (impl, project) => impl.actions.openInGitGraph(project, undefined)));
  test('Git Graph, no gitGraphState', () => check('graph-no-state', { missingPage: ['gitGraphState'] }, (impl, project) => impl.actions.openInGitGraph(project, { path: SHOP })));
  test('Git Graph, no prefs saver', () => check('graph-no-prefs', { missingPage: ['gitGraphSaveUiPrefs'] }, (impl, project) => impl.actions.openInGitGraph(project, { path: SHOP })));
});

describe('wtToggleGroup', () => {
  test('collapse with no settings yet', () => check('toggle-first', { state: { repositories: [] } }, (impl, project) => impl.actions.toggleGroup(project, repoShop)));
  test('collapse one more, keep the settings', () => check('toggle-add', { state: { repositories: [], settings: { sortOrder: 'nameAsc', collapsedGroups: ['x'] } } }, (impl, project) => impl.actions.toggleGroup(project, repoShop)));
  test('expand', () => check('toggle-remove', { state: { repositories: [], settings: { collapsedGroups: [repoShop.id, 'x'] } } }, (impl, project) => impl.actions.toggleGroup(project, repoShop)));
  test('not on screen: no paint', () => check('toggle-inactive', { inactive: true, state: { repositories: [] } }, (impl, project) => impl.actions.toggleGroup(project, repoShop)));
});

describe('attach, detach, unlock, repair', () => {
  const failures: [string, Record<string, unknown>][] = [
    ['ok', { ok: true, output: 'did it\n' }],
    ['ok-no-output', { ok: true }],
    ['error', { ok: false, error: 'Nope <x>', output: 'fatal: nope' }],
    ['error-no-text', { ok: false }],
    ['null', {}],
  ];
  const list = { getProjectWorktrees: OK_LIST };
  for (const [name, answer] of failures) {
    const reply = name === 'null' ? null : answer;
    test(`attach: ${name}`, () => check(`attach-${name}`, { state: { repositories: [] }, responses: { ...list, attachWorktreeToProject: reply } }, (impl, project) => impl.actions.attach(project, wtFeat)));
    test(`unlock: ${name}`, () => check(`unlock-${name}`, { state: { repositories: [] }, responses: { ...list, unlockWorktree: reply } }, (impl, project) => impl.actions.unlock(project, wtDetached)));
    test(`repair with a path: ${name}`, () => check(`repair-${name}`, { state: { repositories: [] }, responses: { ...list, repairWorktrees: reply } }, (impl, project) => impl.actions.repair(project, repoShop, [wtFeat.path])));
  }
  test('attach: throws', () => check('attach-throws', { state: { repositories: [] }, responses: { ...list, attachWorktreeToProject: new Error('exploded') } }, (impl, project) => impl.actions.attach(project, wtBare)));
  test('attach: api missing', () => check('attach-missing', { state: { repositories: [] }, missingApi: ['attachWorktreeToProject'], responses: list }, (impl, project) => impl.actions.attach(project, wtFeat)));
  test('attach: reload fails after', () => check('attach-reload-fails', { state: { repositories: [] }, responses: { attachWorktreeToProject: { ok: true }, getProjectWorktrees: { ok: false, error: 'later' } } }, (impl, project) => impl.actions.attach(project, wtFeat)));
  test('repair the whole repository', () => check('repair-all', { state: { repositories: [] }, responses: { ...list, repairWorktrees: { ok: true } } }, (impl, project) => impl.actions.repair(project, repoShop, [])));

  test('detach a plain worktree', () => check('detach-plain', { state: { repositories: [] }, responses: { ...list, detachWorktreeFromProject: { ok: true } } }, (impl, project) => impl.actions.detach(project, repoShop, wtFeat)));
  test('detach the main one: asks, confirmed', () => check('detach-main-yes', { state: { repositories: [] }, dialogAnswer: true, responses: { ...list, detachWorktreeFromProject: { ok: true } } }, (impl, project) => impl.actions.detach(project, repoShop, wtMain)));
  test('detach the main one: asks, cancelled', () => check('detach-main-no', { state: { repositories: [] }, dialogAnswer: null, responses: { ...list, detachWorktreeFromProject: { ok: true } } }, (impl, project) => impl.actions.detach(project, repoShop, wtMain)));
  test('detach the main one of a nested repository: no question', () => check('detach-main-nested', { state: { repositories: [] }, responses: { ...list, detachWorktreeFromProject: { ok: true } } }, (impl, project) => impl.actions.detach(project, repoNested, mk({ ...wtMain, path: '/work/demo/pkg' }))));
  test('detach: error', () => check('detach-error', { state: { repositories: [] }, responses: { ...list, detachWorktreeFromProject: { ok: false, error: 'busy' } } }, (impl, project) => impl.actions.detach(project, repoShop, wtFeat)));

  test('repair a moved folder: picked', () => check('moved-picked', { state: { repositories: [] }, responses: { ...list, browseFolder: '/work/demo/moved', repairWorktrees: { ok: true, output: 'repaired' } } }, (impl, project) => impl.actions.repairMoved(project, repoShop)));
  test('repair a moved folder: nothing to repair', () => check('moved-nothing', { state: { repositories: [] }, responses: { ...list, browseFolder: '/work/demo/moved', repairWorktrees: { ok: true } } }, (impl, project) => impl.actions.repairMoved(project, repoShop)));
  test('repair a moved folder: error', () => check('moved-error', { state: { repositories: [] }, responses: { ...list, browseFolder: '/work/demo/moved', repairWorktrees: { ok: false, error: 'not a worktree' } } }, (impl, project) => impl.actions.repairMoved(project, repoShop)));
  for (const [name, answer] of [['cancelled', null], ['empty', ''], ['not a string', { path: '/x' }], ['api missing', undefined]] as const) {
    test(`repair a moved folder: ${name}`, () => check(`moved-${name.replace(/ /g, '-')}`, { state: { repositories: [] }, missingApi: name === 'api missing' ? ['browseFolder'] : [], responses: { ...list, browseFolder: answer } }, (impl, project) => impl.actions.repairMoved(project, repoShop)));
  }
});
