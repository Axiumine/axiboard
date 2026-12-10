// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// state.ts, helpers.ts, menu-ctx.ts and data.ts against the legacy
// project-git-graph-view.js (lines 28-1133, which they replace): the same
// inputs give the same results, the same window.api calls, the same calls into
// the painting / details / keyboard modules and the same resulting state.
// The legacy source runs with its painting-side functions replaced by the same
// recording stubs the TypeScript modules are mocked with. The legacy files are
// gone (R12a): their results on these scenarios are the goldens in
// testing/golden/r12-equiv/state-data.equiv.json (equiv-golden.ts says how
// they were captured from git history); with the legacy files present
// (GIT_GRAPH_LEGACY_DIR) the test captures them and compares live.
// Run: npx vitest run src/renderer/views/git-graph/state-data.equiv.test.tsx
/// <reference types="node" />
process.env.TZ = 'UTC';

import { afterAll, afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { escapeAttr, escapeHtml } from '../../ui/utils';
import * as RepoSelection from '../../../../shared/src/repo-selection';
import { computeGitGraphLayout } from '../../../../shared/src/git-graph-layout';
import { gitRepoSelectionOf } from '../worktrees/repo-tabs';
import * as Render from './render';
import * as State from './state';
import * as Helpers from './helpers';
import * as MenuCtx from './menu-ctx';
import * as Data from './data';
import { pageDeps } from './page-deps';
import { encodeForGolden, equivGolden } from './equiv-golden';

// The painting side, recorded: [name, ...arguments after project/state/body].
const hoisted = vi.hoisted(() => {
  const log: unknown[][] = [];
  const holder: { compareBase: unknown } = { compareBase: null };
  const norm = (a: unknown): unknown => (a && typeof a === 'object' ? JSON.parse(JSON.stringify(a)) : a);
  const stub = (name: string, skip: number) => (...args: unknown[]): unknown => {
    log.push([name, ...args.slice(skip).map(norm)]);
    return name === 'gitGraphCompareBase' ? holder.compareBase : undefined;
  };
  return { log, holder, stub };
});
vi.mock('./paint', async () => ({
  // The painting is recorded; the placeholder of a first load is the real one (a leaf module: paint.tsx re-exports it).
  GitGraphReadingRepository: (await import('./reading')).GitGraphReadingRepository,
  gitGraphPaint: hoisted.stub('gitGraphPaint', 3),
  gitGraphClearForSelection: hoisted.stub('gitGraphClearForSelection', 1),
}));
vi.mock('./table', () => ({
  gitGraphCompareBase: hoisted.stub('gitGraphCompareBase', 1),
  gitGraphCompareWithSelected: hoisted.stub('gitGraphCompareWithSelected', 3),
  gitGraphSetSelecting: hoisted.stub('gitGraphSetSelecting', 3),
  gitGraphToggleChecked: hoisted.stub('gitGraphToggleChecked', 3),
}));
vi.mock('./details', () => ({
  gitGraphOpenDetails: hoisted.stub('gitGraphOpenDetails', 3),
  gitGraphOpenFileDiff: hoisted.stub('gitGraphOpenFileDiff', 3),
  gitGraphViewFileAtRevision: hoisted.stub('gitGraphViewFileAtRevision', 3),
  gitGraphOpenUncommittedWindow: hoisted.stub('gitGraphOpenUncommittedWindow', 3),
  gitGraphIsUncommittedOpen: () => false,
}));
vi.mock('./keyboard', () => ({ gitGraphBindKeyboard: hoisted.stub('gitGraphBindKeyboard', 3) }));
vi.mock('./watcher', () => ({ gitGraphEnsureWatcherBound: hoisted.stub('gitGraphEnsureWatcherBound', 0) }));

const require = createRequire(import.meta.url);
const eq = equivGolden('state-data.equiv', ['project-git-graph-view.js', 'git-graph-render.js']);
const LEGACY = path.join(eq.legacyDir, 'project-git-graph-view.js');
const LEGACY_RENDER = path.join(eq.legacyDir, 'git-graph-render.js');
// The tests run on the goldens; the legacy files are read only to capture them.
const skip = false;
afterAll(() => eq.save());
const { log } = hoisted;

type Fn = (...args: unknown[]) => unknown;
type Mod = Record<string, Fn>;
const G = globalThis as unknown as Record<string, unknown>;

// The modules ask the page through page-deps.ts. This page lacks, when the scenario deletes the global, what the
// legacy code did without it: no selected project, no tab, no repository tabs' selection (the primary alone), nothing done.
const { bindPageDeps, pageLacking } = require('../../../../testing/page-deps.js') as {
  bindPageDeps(deps: object, source?: () => unknown): () => void;
  pageLacking(holder: () => unknown, fallbacks: Record<string, unknown>): () => unknown;
};
bindPageDeps(pageDeps, pageLacking(() => G, {
  selectedProject: () => null,
  projectTab: () => undefined,
  projectGitView: () => undefined,
  setProjectGitView: () => undefined,
  setProjectTab: () => undefined,
  renderOverview: () => undefined,
  // Without git-graph-menus.js: the tab's own dispatch and target reader, and no menu builder.
  gitGraphShowContextMenu: (el: Element, ctx: Record<string, unknown>, position: unknown) => MenuCtx.gitGraphDispatchContextMenu(el, ctx, position),
  gitGraphReadTargetAttrs: (el: Element) => Helpers.gitGraphReadTargetData(el),
  ...Object.fromEntries(Object.values(MenuCtx.GG_MENU_BUILDERS).map(name => [name, null])),
  gitGraphShowCheckoutCommitDialog: () => undefined,
  gitGraphRunImmediateAction: () => undefined,
  gitRepoSelectionOf: (state: { selectedRepo?: string }, repos: { path: string }[]) => {
    const primary = (repos.find(r => r.path === state.selectedRepo) || repos[0] || ({} as Partial<{ path: string }>)).path || null;
    return { primary, paths: primary ? [primary] : [] };
  },
}));

const TS: Mod = { ...Render, ...State, ...Helpers, ...MenuCtx, ...Data } as unknown as Mod;
const STUBBED = [
  ['gitGraphPaint', 3], ['gitGraphClearForSelection', 1], ['gitGraphCompareBase', 1], ['gitGraphCompareWithSelected', 3],
  ['gitGraphSetSelecting', 3], ['gitGraphToggleChecked', 3], ['gitGraphOpenDetails', 3], ['gitGraphOpenFileDiff', 3],
  ['gitGraphViewFileAtRevision', 3], ['gitGraphBindKeyboard', 3], ['gitGraphEnsureWatcherBound', 0],
] as const;
// Functions the legacy file does not export but the tests compare.
const EXTRA = [
  'gitGraphUiKey', 'gitGraphLoadUiPrefs', 'gitGraphIsEditableTarget', 'gitGraphSliceQuery', 'gitGraphPerRepoLimit', 'gitGraphMergedRows',
  'gitGraphFetchSlice', 'gitGraphReadSliceConfig', 'gitGraphFinishMulti', 'gitGraphStillActive',
];

/** A fresh instance of the legacy view (its own tab states), the painting side replaced by the recording stubs. */
function loadLegacy(): Mod {
  const lines = fs.readFileSync(LEGACY, 'utf8').split('\n').slice(0, 3022); // lines 1-3022: the view, before its exports
  const stubs = STUBBED.map(([name, skipCount]) => `function ${name}(...args) { return globalThis.__ggStub('${name}', ${skipCount})(...args); }`).join('\n');
  const source = `${lines.join('\n')}\n${stubs}\nmodule.exports = {${[...EXTRA, ...Object.keys(TS).filter(n => /^(gitGraph|renderProject|GG_)/.test(n))
    .map(n => `...(typeof ${n} === 'undefined' ? {} : { ${n} })`)].join(',')}};`;
  const module = { exports: {} as Mod };
  new Function('module', 'exports', 'require', source)(module, module.exports, require);
  return module.exports;
}

const PROJECT = { id: 'p1', name: 'Shop', root: '/work/shop', folders: [{ path: '/work/shop-api' }, { path: '/work/shop-docs' }, { path: '/work/shop' }] };
const REPOS = [{ path: '/work/shop' }, { path: '/work/shop-api' }, { path: '/work/shop-docs', git: false }];

const commit = (hash: string, parents: string[], date: string, extra: Record<string, unknown> = {}) =>
  ({ hash, shortHash: hash.slice(0, 7), parents, subject: `Commit ${hash}`, authorName: 'Ada', authorEmail: 'ada@example.com', authorDate: date, commitDate: date, refs: { heads: [], remotes: [], tags: [] }, ...extra });
const GRAPH = {
  ok: true,
  commits: [
    commit('c3', ['c2', 'f1'], '2025-12-31T10:00:00Z', { isHead: true, refs: { heads: ['main'], remotes: [{ remote: 'origin', name: 'main' }], tags: ['v1'] } }),
    commit('f1', ['c1'], '2025-12-30T10:00:00Z', { refs: { heads: ['feature/x'], remotes: [], tags: [] } }),
    commit('c2', ['c1'], '2025-12-29T10:00:00Z'),
    commit('c1', [], '2025-12-28T10:00:00Z'),
  ],
  refs: {
    heads: [{ name: 'main', hash: 'c3', isHead: true }, { name: 'feature/x', hash: 'f1' }],
    remotes: [{ remote: 'origin', name: 'main', hash: 'c3' }, { remote: 'origin', name: 'feature/x', hash: 'f1' }],
    tags: [{ name: 'v1', hash: 'c3', annotated: true }, { name: 'v0', hash: 'c1' }],
  },
  stashes: [{ hash: 's1', index: 0, baseCommitHash: 'c2', date: '2025-12-29T12:00:00Z', message: 'WIP', branch: 'main' }],
  uncommitted: { changeCount: 2, stagedCount: 1, changes: [{ status: 'untracked' }, { status: 'modified' }] },
  hasMore: true,
};
const API_GRAPH = (_id: unknown, repoPath: unknown) => (repoPath === '/work/shop-api'
  ? {
    ok: true,
    commits: [commit('a2', ['a1'], '2025-12-30T12:00:00Z', { isHead: true }), commit('a1', [], '2025-12-27T10:00:00Z')],
    refs: { heads: [{ name: 'dev', hash: 'a2', isHead: true }], remotes: [], tags: [] },
    stashes: [], uncommitted: null, hasMore: false,
  }
  : GRAPH);

type Responders = Record<string, (...args: unknown[]) => unknown>;
interface Env {
  /** The legacy instance, or the TypeScript modules. */
  m: Mod;
  /** A body for the tab, in the document. */
  body: HTMLElement;
  /** A state for PROJECT, set up the same way for both. */
  state: (setup?: (s: Record<string, unknown>) => void) => Record<string, unknown>;
}

const flush = async (): Promise<void> => { for (let i = 0; i < 6; i += 1) await new Promise(resolve => setTimeout(resolve, 0)); };

/** Replace functions (and DOM nodes) by markers so results can be compared. */
function sanitize(value: unknown, seen = new WeakSet<object>()): unknown {
  if (typeof value === 'function') return '[fn]';
  if (!value || typeof value !== 'object') return value;
  if (value instanceof Node) return value;
  if (seen.has(value)) return '[cycle]';
  seen.add(value);
  if (value instanceof Map) return new Map([...value].map(([k, v]) => [k, sanitize(v, seen)]));
  if (value instanceof Set) return new Set([...value].map(v => sanitize(v, seen)));
  if (Array.isArray(value)) return value.map(v => sanitize(v, seen));
  return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, sanitize(v, seen)]));
}

const SETTINGS_STUBS = ['gitGraphApplyRepoConfigToState', 'gitGraphApplyRepoConfigToSlice', 'gitGraphApplyOnLoadSelection', 'gitGraphApplyGlobalPrefsToState',
  'gitGraphMaybePromptTrust', 'gitGraphPatchRepoConfig', 'gitGraphPatchRepoConfigFor', 'gitGraphPatchGlobalPrefs', 'gitGraphSetFileReviewed',
  'gitGraphMarkFileReviewedIfActive'];

interface Setup { responders?: Responders; noApi?: string[]; noRepoSelection?: boolean; menus?: boolean; inactive?: boolean }

/** Run one scenario on one implementation; return everything observable. */
async function run(impl: 'legacy' | 'ts', setup: Setup, scenario: (env: Env) => unknown): Promise<{ value: unknown; calls: unknown[]; log: unknown[][]; body: string; storage: string }> {
  log.length = 0;
  localStorage.clear();
  hoisted.holder.compareBase = null;
  State.gitGraphTabState.clear();
  const calls: unknown[] = [];
  const responders = setup.responders || {};
  const api: Record<string, Fn> = {};
  for (const name of ['getProjectGitInfo', 'getProjectGitGraph', 'getGitGraphRemotes', 'getGitGraphRepoConfig', 'getGitGraphGlobalPreferences', 'openFileExternally']) {
    if (setup.noApi?.includes(name)) continue;
    api[name] = (...args: unknown[]) => {
      calls.push([name, ...JSON.parse(JSON.stringify(args))]);
      const responder = responders[name];
      return Promise.resolve(responder ? responder(...args) : { ok: true });
    };
  }
  (window as unknown as { api: unknown }).api = api;
  G.__ggStub = (name: string, skipCount: number) => hoisted.stub(name, skipCount);
  G.selectedProject = () => (setup.inactive ? { id: 'other' } : PROJECT);
  G.projectTab = () => 'git';
  G.projectGitView = () => 'history';
  G.pathBasename = (p: string) => String(p || '').split('/').filter(Boolean).pop() || '';
  if (!setup.noRepoSelection) G.gitRepoSelectionOf = gitRepoSelectionOf; else delete G.gitRepoSelectionOf;
  for (const name of SETTINGS_STUBS) {
    G[name] = (...args: unknown[]) => { log.push([name, ...args.map(a => (a && typeof a === 'object' && !(a as { path?: unknown }).path && !(a as { id?: unknown }).id && !(a instanceof Node) ? JSON.parse(JSON.stringify(a)) : typeof a === 'object' ? '[obj]' : a))]); };
  }
  G.gitGraphVisibleRemotes = (remotes: unknown[]) => remotes;
  G.gitGraphSortRepositories = (repos: unknown[], order: unknown) => { log.push(['sort', order]); return [...repos].reverse(); };
  G.gitGraphLoadInitialPreferences = () => { log.push(['initialPreferences']); return Promise.resolve(); };
  const calledMenus: unknown[][] = [];
  if (setup.menus) {
    G.showContextMenu = (items: unknown, position: unknown) => { calledMenus.push(['show', sanitize(items), position]); };
    for (const name of Object.values(MenuCtx.GG_MENU_BUILDERS)) G[name] = (ctx: Record<string, unknown>) => ({ builder: name, ctx: sanitize(ctx) });
  } else {
    delete G.showContextMenu;
    for (const name of Object.values(MenuCtx.GG_MENU_BUILDERS)) delete G[name];
  }
  const m = impl === 'legacy' ? loadLegacy() : TS;
  const body = document.createElement('div');
  document.body.appendChild(body);
  const env: Env = {
    m,
    body,
    state: (init) => {
      const s = m.gitGraphState('p1') as Record<string, unknown>;
      init?.(s);
      return s;
    },
  };
  const value = await scenario(env);
  await flush();
  const out = { value: [sanitize(value), calledMenus], calls, log: log.map(entry => entry.map(a => sanitize(a))), body: body.outerHTML, storage: JSON.stringify({ ...localStorage }) };
  body.remove();
  return out;
}

/** The scenario gives the same observable result on both. */
async function same(setup: Setup, scenario: (env: Env) => unknown): Promise<{ value: unknown; calls: unknown[]; log: unknown[][] }> {
  const legacy = eq.capturing ? await run('legacy', setup, scenario) : null;
  const want = eq.next(() => legacy) as { value: unknown; calls: unknown[]; log: unknown[][]; body: string; storage: string };
  const ts = encodeForGolden(await run('ts', setup, scenario)) as typeof want;
  expect(ts.value).toEqual(want.value);
  expect(ts.calls).toEqual(want.calls);
  expect(ts.log).toEqual(want.log);
  expect(ts.body).toEqual(want.body);
  expect(ts.storage).toEqual(want.storage);
  return want;
}

const renderGlobals = (): Mod => (eq.capturing ? require(LEGACY_RENDER) as Mod : { ...Render } as unknown as Mod);

beforeEach(() => {
  G.escapeAttr = escapeAttr;
  G.escapeHtml = escapeHtml;
  G.RepoSelection = RepoSelection;
  G.computeGitGraphLayout = computeGitGraphLayout;
  // The legacy file reads the render helpers as globals: its own (render.ts's,
  // equal to them per render.equiv, once the legacy file is gone).
  Object.assign(G, renderGlobals());
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(Date.UTC(2026, 0, 1, 15, 30)));
});
afterEach(() => {
  vi.useRealTimers();
  const keep = ['escapeAttr', 'escapeHtml', 'RepoSelection', 'computeGitGraphLayout'];
  for (const name of [...keep, ...Object.keys(renderGlobals()), '__ggStub', 'selectedProject', 'projectTab', 'projectGitView', 'pathBasename', 'gitRepoSelectionOf',
    ...SETTINGS_STUBS, 'gitGraphVisibleRemotes', 'gitGraphSortRepositories', 'gitGraphLoadInitialPreferences', 'showContextMenu', ...Object.values(MenuCtx.GG_MENU_BUILDERS)]) delete G[name];
});

/** A state with several repositories shown and a loaded History, set up the same way on both. */
const multiSetup = (s: Record<string, unknown>): void => {
  s.repositories = [{ path: '/work/shop' }, { path: '/work/shop-api' }, { path: '/work/shop-docs', git: false }];
  s.selectedRepo = '/work/shop';
  s.selectedRepos = ['/work/shop', '/work/shop-api'];
};

describe('state.ts', () => {
  test('the state, its defaults and the tab-state map', { skip }, async () => {
    await same({}, ({ m, state }) => {
      const a = state();
      const again = m.gitGraphState('p1');
      const other = m.gitGraphState('p2');
      return { a, sameObject: a === again, differs: a !== other, order: Object.keys(a) };
    });
    // The map is the one object every caller sees.
    State.gitGraphTabState.clear();
    expect(State.gitGraphTabState.get('p1')).toBeUndefined();
    State.gitGraphState('p1');
    expect(State.gitGraphTabState.get('p1')).toBe(State.gitGraphState('p1'));
    expect(State.GG_INITIAL_LOAD).toBe(300);
    expect(State.GG_LOAD_MORE).toBe(100);
  });

  test('gitGraphApi calls the bridge, and degrades when it lacks the method', { skip }, async () => {
    await same({ responders: { getProjectGitInfo: () => ({ ok: true, repositories: [] }) }, noApi: ['getGitGraphRemotes'] }, async ({ m }) => [
      await (m.gitGraphApi('getProjectGitInfo', 'p1') as Promise<unknown>),
      await (m.gitGraphApi('getGitGraphRemotes', 'p1', '/work/shop') as Promise<unknown>),
      await (m.gitGraphApi('nothing') as Promise<unknown>),
    ]);
    // No bridge at all.
    for (const impl of eq.capturing ? ['legacy', 'ts'] as const : ['ts'] as const) {
      const out = await run(impl, {}, async ({ m }) => {
        const saved = (window as unknown as { api: unknown }).api;
        (window as unknown as { api: unknown }).api = undefined;
        const result = await (m.gitGraphApi('getProjectGitInfo') as Promise<unknown>);
        (window as unknown as { api: unknown }).api = saved;
        return result;
      });
      expect(out.value).toEqual([{ error: 'getProjectGitInfo is not available yet' }, []]);
    }
  });

  test('UI prefs: key, save, load, broken storage', { skip }, async () => {
    await same({}, ({ m, state }) => {
      const s = state((x) => {
        x.selectedRepo = '/work/shop'; x.selectedRepos = ['/work/shop']; x.columns = { date: false, author: true, commit: true };
        x.columnWidths = { date: 120 }; x.branchSelection = ['main']; x.tagSelection = 'all'; x.refSort = 'desc'; x.showRemoteBranches = false; x.order = 'topo'; x.findOpen = true;
      });
      m.gitGraphSaveUiPrefs('p1', s);
      const loaded = m.gitGraphLoadUiPrefs('p1');
      const none = m.gitGraphLoadUiPrefs('nothing');
      localStorage.setItem(m.gitGraphUiKey('bad') as string, '{not json');
      const bad = m.gitGraphLoadUiPrefs('bad');
      const failing = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('full'); });
      let threw = false;
      try { m.gitGraphSaveUiPrefs('p1', s); } catch { threw = true; }
      failing.mockRestore();
      return { key: m.gitGraphUiKey('p1'), loaded, none, bad, threw };
    });
  });

  test('repositories shown: selection, shown, multi, keys, tags, rows and views', { skip }, async () => {
    for (const noRepoSelection of [false, true]) {
      await same({ noRepoSelection }, ({ m, state }) => {
        const single = state((s) => { s.repositories = REPOS; s.selectedRepo = '/work/shop-api'; });
        const multi = m.gitGraphState('p2') as Record<string, unknown>;
        multiSetup(multi);
        multi.slices = new Map([['/work/shop', { path: '/work/shop', tag: 'r0', refs: { heads: [] } }], ['/work/shop-api', { path: '/work/shop-api', tag: 'r1' }]]);
        multi.detailsData = { repoPath: '/work/shop-api' };
        const empty = m.gitGraphState('p3') as Record<string, unknown>;
        return {
          selection: [m.gitGraphSelection(single), m.gitGraphSelection(multi), m.gitGraphSelection(empty)],
          shown: [m.gitGraphShownRepos(single), m.gitGraphShownRepos(multi), m.gitGraphShownRepos(empty)],
          isMulti: [m.gitGraphIsMulti(single), m.gitGraphIsMulti(multi), m.gitGraphIsMulti(empty)],
          keys: [m.gitGraphSelectionKey(single), m.gitGraphSelectionKey(multi), m.gitGraphSelectionKey(empty)],
          tags: [m.gitGraphRepoTag(multi, '/work/shop-api'), m.gitGraphRepoTag(multi, '/nowhere')],
          byTag: [m.gitGraphRepoByTag(multi, 'r1'), m.gitGraphRepoByTag(multi, 'r9'), m.gitGraphRepoByTag(multi, null), m.gitGraphRepoByTag(multi, 'x')],
          primary: [m.gitGraphPrimaryRepo(multi), m.gitGraphPrimaryRepo(empty)],
          rowRepo: [m.gitGraphRowRepo(multi, 'r1:abc'), m.gitGraphRowRepo(multi, 'plain'), m.gitGraphRowRepo(multi, 'r7:abc')],
          rowView: [m.gitGraphRowView(multi, 'r1:abc'), m.gitGraphRowView(multi, 'plain') === multi, m.gitGraphRowView(multi, 'r5:abc') === multi],
          viewByPath: [m.gitGraphViewByPath(multi, '/work/shop-api'), m.gitGraphViewByPath(single, '/work/shop') === single],
          details: [m.gitGraphDetailsRepo(multi), m.gitGraphDetailsRepoPath(multi), m.gitGraphDetailsView(multi), m.gitGraphDetailsRepo(single), m.gitGraphDetailsRepoPath(empty)],
          mixed: [m.gitGraphMixedRepos(['r0:a', 'r1:b']), m.gitGraphMixedRepos(['r0:a', 'r0:b']), m.gitGraphMixedRepos(null), m.gitGraphMixedRepos(['a', 'b'])],
        };
      });
    }
  });

  test('slices: new, settings, sync, adopt, mirror', { skip }, async () => {
    await same({}, ({ m, state }) => {
      const s = state((x) => {
        multiSetup(x);
        x.repoConfig = { issueLinking: null };
        x.branchSelection = ['main']; x.tagSelection = ['v1']; x.showTags = false; x.showStashesPref = false; x.includeReflogCommits = true;
      });
      const slices = s.slices as Map<string, Record<string, unknown>>;
      m.gitGraphSyncSlices(s, m.gitGraphShownRepos(s));
      const afterSync = new Map([...slices].map(([k, v]) => [k, { ...v }]));
      slices.get('/work/shop-api')!.branchSelection = ['dev'];
      slices.get('/work/shop-api')!.repoConfig = { x: 1 };
      slices.get('/work/shop-api')!.refs = { heads: [{ name: 'dev' }] };
      slices.get('/work/shop-api')!.remotes = [{ name: 'origin' }];
      slices.get('/work/shop-api')!.rawCommits = [{ hash: 'a1' }];
      s.selectedRepo = '/work/shop-api';
      m.gitGraphAdoptPrimary(s);
      const adopted = { ...s, slices: undefined };
      m.gitGraphSyncSlices(s, [{ path: '/work/shop-api' }]);
      const left = [...slices.keys()];
      s.selectedRepo = 'gone';
      m.gitGraphAdoptPrimary(s);
      m.gitGraphMirrorPrimary(s);
      return { fresh: m.gitGraphNewSlice('/x'), afterSync, adopted, left, copy: (() => { const t: Record<string, unknown> = {}; m.gitGraphCopySettings(s, t); return t; })() };
    });
  });
});

describe('helpers.ts', () => {
  test('find matches, escape priority, editable target, target data', { skip }, async () => {
    const rows = [
      { hash: 'abc123', subject: 'Fix Cart', authorName: 'Ada', authorDate: '2025-01-01', commitDate: '2025-01-02', refs: { heads: ['main', { name: 'dev' }], remotes: [{ remote: 'origin', name: 'main' }], tags: ['v1'] } },
      { hash: 'r1:def456', sha: 'def456', repoPath: '/work/shop-api', subject: 'Other', refs: undefined },
      { hash: 'zzz', subject: null },
    ];
    await same({}, ({ m }) => {
      const out: unknown[] = [];
      for (const [query, cs] of [['', false], ['cart', false], ['cart', true], ['Cart', true], ['main', false], ['V1', false], ['shop-api', false], ['def456', false], ['2025-01-02', false], ['nothing', false]] as [string, boolean][]) {
        out.push(m.gitGraphFindMatches(rows, query, cs));
      }
      const calls: string[] = [];
      const hook = (name: string, result: boolean) => () => { calls.push(name); return result; };
      out.push(m.gitGraphHandleEscapePriority({ closeDialog: hook('d', true), closeMenu: hook('m', true) }));
      out.push(m.gitGraphHandleEscapePriority({ closeDialog: hook('d', false), closeMenu: hook('m', true) }));
      out.push(m.gitGraphHandleEscapePriority({ closeDialog: hook('d', false), closeMenu: hook('m', false), closeDetails: hook('x', true) }));
      out.push(m.gitGraphHandleEscapePriority({ closeFind: hook('f', true) }));
      out.push(m.gitGraphHandleEscapePriority({ closeFind: hook('f', false) }));
      out.push(m.gitGraphHandleEscapePriority({}));
      const input = document.createElement('input');
      const area = document.createElement('textarea');
      const div = document.createElement('div');
      const editable = { tagName: 'DIV', isContentEditable: true };
      out.push([m.gitGraphIsEditableTarget(null), m.gitGraphIsEditableTarget(input), m.gitGraphIsEditableTarget(area), m.gitGraphIsEditableTarget(div), m.gitGraphIsEditableTarget(editable)]);
      const host = document.createElement('div');
      host.innerHTML = '<span data-gg-kind="branch" data-gg-hash="h1" data-gg-ref-name="main" data-gg-remote="origin" data-gg-ref-type="remote" data-gg-file-path="a/b.txt"><i id="inner"></i></span><b id="plain"></b>';
      out.push([m.gitGraphReadTargetData(host.querySelector('#inner')), m.gitGraphReadTargetData(host.querySelector('#plain')), m.gitGraphReadTargetData(null), m.gitGraphReadTargetData({} as Element)]);
      return { out, calls };
    });
  });
});

describe('menu-ctx.ts', () => {
  const targetEl = (attrs: Record<string, string>, href?: string): HTMLElement => {
    const el = document.createElement('a');
    for (const [k, v] of Object.entries(attrs)) el.setAttribute(`data-gg-${k}`, v);
    if (href) el.setAttribute('href', href);
    return el;
  };

  test('branch keys, remotes, file ctx, children', { skip }, async () => {
    await same({}, ({ m, state }) => {
      const s = state((x) => {
        x.refs = GRAPH.refs;
        x.detailsData = { repoPath: '/work/shop', mode: 'single', kind: 'commit', hash: 'r0:abc', commit: { shortHash: 'abc' }, files: [{ path: 'a.txt', status: 'deleted' }] };
        x.repositories = REPOS; x.selectedRepo = '/work/shop';
      });
      const compare = { ...s, detailsData: { mode: 'compare', toHash: 'r0:#uncommitted', files: [] } };
      return {
        keys: [m.gitGraphAllBranchKeys(s), m.gitGraphAllBranchKeys({ refs: null, repoConfig: null })],
        defaultRemote: [m.gitGraphDefaultRemoteName(null), m.gitGraphDefaultRemoteName([]), m.gitGraphDefaultRemoteName([{ name: 'up' }, { name: 'origin' }]), m.gitGraphDefaultRemoteName([{ name: 'up' }])],
        byLocal: [m.gitGraphRemoteBranchesByLocalName(GRAPH.refs), m.gitGraphRemoteBranchesByLocalName(null)],
        fileCtx: [m.gitGraphBuildFileCtx(s, 'a.txt'), m.gitGraphBuildFileCtx(s, 'missing.txt'), m.gitGraphBuildFileCtx(compare, 'b.txt'), m.gitGraphBuildFileCtx(m.gitGraphState('p9') as Record<string, unknown>, 'x')],
        children: m.gitGraphComputeChildren(GRAPH.commits),
        childrenNone: m.gitGraphComputeChildren(null),
      };
    });
  });

  test('toggling a branch and committing selections (single and several repositories)', { skip }, async () => {
    const init = { responders: { getProjectGitGraph: API_GRAPH } };
    await same(init, async ({ m, state }) => {
      const s = state((x) => { x.repositories = REPOS; x.selectedRepo = '/work/shop'; x.refs = GRAPH.refs; x.rows = []; });
      const body = document.body;
      m.gitGraphToggleBranchKey(PROJECT, s, body, 'main', false);
      const afterUnselect = [s.branchSelection];
      m.gitGraphToggleBranchKey(PROJECT, s, body, 'origin/main', true);
      await flush();
      return [afterUnselect, s.branchSelection, localStorage.getItem('gitGraph.ui.p1')];
    });
    await same(init, async ({ m, state }) => {
      const s = state(multiSetup);
      await (m.gitGraphLoadGraph(PROJECT, s, document.body, { reset: true }) as Promise<void>);
      const slice = (s.slices as Map<string, Record<string, unknown>>).get('/work/shop-api')!;
      m.gitGraphToggleBranchKey(PROJECT, s, document.body, 'dev', true, '/work/shop-api');
      await flush();
      await (m.gitGraphCommitSelections(PROJECT, s, document.body, 'tags', [{ path: '/work/shop', next: ['v1'] }, { path: '/work/shop-api', next: [] }]) as Promise<void>);
      return [slice.branchSelection, slice.tagSelection, s.tagSelection, s.branchSelection];
    });
  });

  test('populateTargetField and buildMenuCtx for every kind of target', { skip }, async () => {
    await same({ responders: { getProjectGitGraph: API_GRAPH } }, async ({ m, state }) => {
      const s = state(multiSetup);
      s.globalPrefs = { dialogDefaults: { a: 1 }, contextMenuActionsVisibility: { b: false } };
      s.codeReview = { key: 'k', reviewedPaths: ['a'] };
      s.checkedHashes = new Set(['r1:x']);
      await (m.gitGraphLoadGraph(PROJECT, s, document.body, { reset: true }) as Promise<void>);
      s.detailsData = { repoPath: '/work/shop', mode: 'single', kind: 'commit', hash: 'r0:c3', commit: { shortHash: 'c3' }, files: [{ path: 'a.txt', status: 'added' }] };
      const out: unknown[] = [];
      const kinds: [Record<string, string>, string?][] = [
        [{ kind: 'commit', hash: 'r0:c3' }], [{ kind: 'uncommitted', hash: 'r0:#uncommitted' }], [{ kind: 'commit', hash: 'r0:nothing' }],
        [{ kind: 'branch', hash: 'r0:c3', 'ref-name': 'main' }], [{ kind: 'branch', 'ref-type': 'remote', hash: 'r0:c3', 'ref-name': 'main', remote: 'origin' }],
        [{ kind: 'remote-branch', hash: 'r0:c3', 'ref-name': 'main', remote: 'origin' }], [{ kind: 'tag', hash: 'r0:c3', 'ref-name': 'v1' }], [{ kind: 'tag', hash: 'r0:c3', 'ref-name': 'zz' }],
        [{ kind: 'stash', hash: 'r0:s1' }], [{ kind: 'stash', hash: 'r0:s9' }], [{ kind: 'file', 'file-path': 'a.txt' }], [{ kind: 'column-header' }], [{ kind: 'link' }, 'https://example.com/x'],
      ];
      for (const [attrs, href] of kinds) {
        const el = targetEl(attrs, href);
        const data = m.gitGraphReadTargetData(el) as Record<string, unknown>;
        const repo = m.gitGraphTargetRepo(s, data);
        out.push(repo);
        if (repo) {
          out.push(m.gitGraphBuildMenuCtx(PROJECT, s, document.body, repo, data));
          const noTarget = m.gitGraphBuildMenuCtx(PROJECT, s, document.body, repo) as Record<string, unknown>;
          out.push(Object.keys(noTarget));
        }
        const ctx: Record<string, unknown> = {};
        m.gitGraphPopulateTargetField(ctx, s, data, s.slices && (s.slices as Map<string, unknown>).get('/work/shop') as never);
        out.push(ctx);
      }
      m.gitGraphPopulateTargetField({}, s, null);
      return out;
    });
  });

  test('menu ctx callbacks do the same', { skip }, async () => {
    for (const multi of [false, true]) {
      await same({ responders: { getProjectGitGraph: API_GRAPH } }, async ({ m, state }) => {
        const s = state((x) => { x.repositories = REPOS; x.selectedRepo = '/work/shop'; x.selectedRepos = multi ? ['/work/shop', '/work/shop-api'] : ['/work/shop']; });
        await (m.gitGraphLoadGraph(PROJECT, s, document.body, { reset: true }) as Promise<void>);
        hoisted.holder.compareBase = { hash: multi ? 'r1:a2' : 'c3', other: 1 };
        const repo = multi ? { path: '/work/shop-api' } : { path: '/work/shop' };
        const ctx = m.gitGraphBuildMenuCtx(PROJECT, s, document.body, repo) as Record<string, (...args: unknown[]) => unknown>;
        const out: unknown[] = [ctx.compareBase, ctx.head, ctx.localBranches, ctx.selectedBranchKeys, ctx.remotes, ctx.defaultBranch, ctx.hasUntrackedFiles, ctx.codeReview];
        out.push(ctx.isChecked('a2'));
        ctx.onColumnVisibilityChange('author', false);
        ctx.onCommitsOrderChange('topo');
        ctx.onSelectBranch('feature/x');
        ctx.onUnselectBranch('feature/x');
        ctx.onSelectForCompare('a2');
        s.selecting = true;
        ctx.onSelectForCompare('a2');
        ctx.onCompare('a2');
        ctx.onMarkFileReviewed('a.txt', true);
        ctx.onViewDiff({ path: 'a.txt' });
        ctx.onViewFileAtRevision({ path: 'a.txt' });
        ctx.onViewDiffWithWorkingFile({ path: 'a.txt' });
        out.push(await (ctx.onOpenFile({ path: 'rel.txt', absolutePath: '/work/shop/rel.txt' }) as Promise<unknown>));
        out.push(await (ctx.onOpenFile({ path: 'rel.txt' }) as Promise<unknown>));
        ctx.onActionError('boom');
        ctx.refresh();
        await flush();
        out.push(s.error, s.columns, s.order);
        // onOpenSourceControlView is no longer the legacy one (it opened the
        // Changes view, which is now the Uncommitted Changes' panel): it opens
        // that panel's window, tested in menu-ctx-uncommitted.test.tsx. Its
        // three legacy log entries are taken out of this case's golden.
        return out;
      });
    }
  });

  test('context menu dispatch and open', { skip }, async () => {
    for (const menus of [true, false]) {
      await same({ menus }, ({ m, state }) => {
        const s = state((x) => { x.repositories = REPOS; x.selectedRepo = '/work/shop'; x.rows = [{ hash: 'c3', shortHash: 'c3', parents: [], subject: 's' }]; });
        const out: unknown[] = [];
        for (const attrs of [{ kind: 'commit', hash: 'c3' }, { kind: 'branch', 'ref-type': 'remote', hash: 'c3', 'ref-name': 'main' }, { kind: 'nothing' }, { kind: 'column-header' }]) {
          const el = targetEl(attrs as Record<string, string>);
          const data = m.gitGraphReadTargetData(el);
          out.push(m.gitGraphDispatchContextMenu(el, { ctx: 1 }, { x: 1, y: 2 }, data as never));
          out.push(m.gitGraphDispatchContextMenu(el, { ctx: 1 }, { x: 1, y: 2 }));
          m.gitGraphOpenContextMenu(PROJECT, s, document.body, el, { x: 3, y: 4 });
        }
        m.gitGraphOpenContextMenu(PROJECT, s, document.body, document.createElement('div'), { x: 0, y: 0 });
        m.gitGraphOpenContextMenu(PROJECT, m.gitGraphState('empty') as never, document.body, targetEl({ kind: 'column-header' }), { x: 0, y: 0 });
        // The menus file's own reader and dispatcher, when it is loaded.
        G.gitGraphReadTargetAttrs = (el: HTMLElement) => ({ kind: el.dataset.ggKind, hash: el.dataset.ggHash || null });
        G.gitGraphShowContextMenu = (el: unknown, ctx: Record<string, unknown>, position: unknown) => { log.push(['showMenu', position, Object.keys(sanitize(ctx) as object)]); };
        m.gitGraphOpenContextMenu(PROJECT, s, document.body, targetEl({ kind: 'commit', hash: 'c3' }), { x: 5, y: 6 });
        m.gitGraphOpenContextMenu(PROJECT, s, document.body, targetEl({ kind: 'column-header' }), { x: 5, y: 6 });
        delete G.gitGraphReadTargetAttrs; delete G.gitGraphShowContextMenu;
        return out;
      });
    }
  });

  test('double click: commit, branch, remote half, several repositories', { skip }, async () => {
    await same({ responders: { getProjectGitGraph: API_GRAPH } }, async ({ m, state }) => {
      const s = state(multiSetup);
      await (m.gitGraphLoadGraph(PROJECT, s, document.body, { reset: true }) as Promise<void>);
      const out: unknown[] = [];
      G.gitGraphShowCheckoutCommitDialog = (opts: Record<string, unknown>) => { log.push(['checkoutDialog', { ...opts, refresh: typeof opts.refresh }]); };
      G.gitGraphRunImmediateAction = (env: Record<string, unknown>, action: string, params: unknown) => { log.push(['immediate', { ...env, refresh: '[fn]', onActionError: '[fn]' }, action, params]); (env.onActionError as (m: string) => void)('x'); (env.refresh as () => void)(); };
      const ctx = { projectId: 'p1', repoPath: '/work/shop', localBranchNames: new Set(['main']) };
      for (const attrs of [
        { kind: 'commit', hash: 'r0:c3' }, { kind: 'commit', hash: 'r1:a2' }, { kind: 'commit', hash: 'c3' }, { kind: 'branch', hash: 'r1:a2', 'ref-name': 'dev' },
        { kind: 'branch', hash: 'c3', 'ref-name': 'main' }, { kind: 'remote-branch', hash: 'c3', 'ref-name': 'main' }, { kind: 'remote-branch', hash: 'c3', 'ref-name': 'nope' },
        { kind: 'remote-branch', hash: 'r1:a2', 'ref-name': 'dev' }, { kind: 'remote-branch', hash: 'r1:a2', 'ref-name': 'main' }, { kind: 'tag', hash: 'c3', 'ref-name': 'v1' },
      ]) out.push(m.gitGraphHandleDoubleClick(PROJECT, s, document.body, targetEl(attrs as Record<string, string>), ctx));
      out.push(m.gitGraphHandleDoubleClick(PROJECT, s, document.body, document.createElement('div'), ctx));
      out.push(m.gitGraphHandleDoubleClick(PROJECT, s, document.body, targetEl({ kind: 'branch', hash: 'c3', 'ref-name': 'main' }), { ...ctx, localBranchNames: undefined }));
      await flush();
      delete G.gitGraphShowCheckoutCommitDialog; delete G.gitGraphRunImmediateAction;
      // With the dialog and the action not loaded.
      out.push(m.gitGraphHandleDoubleClick(PROJECT, s, document.body, targetEl({ kind: 'commit', hash: 'c3' }), ctx));
      out.push(m.gitGraphHandleDoubleClick(PROJECT, s, document.body, targetEl({ kind: 'branch', hash: 'c3', 'ref-name': 'main' }), ctx));
      return out;
    });
  });
});

describe('data.ts', () => {
  const infoOk = { getProjectGitInfo: () => ({ ok: true, repositories: REPOS }) };

  test('layout and rows: merged rows, multi rows, recompute, slice helpers', { skip }, async () => {
    await same({ responders: { getProjectGitGraph: API_GRAPH } }, async ({ m, state }) => {
      const s = state((x) => { x.repositories = REPOS; x.selectedRepo = '/work/shop'; });
      await (m.gitGraphLoadGraph(PROJECT, s, document.body, { reset: true }) as Promise<void>);
      const single = { rows: s.rows, layout: s.layout, children: s.childrenByHash, merged: m.gitGraphMergedRows(s) };
      const multi = m.gitGraphState('p2') as Record<string, unknown>;
      multiSetup(multi);
      await (m.gitGraphLoadGraph(PROJECT, multi, document.body, { reset: true }) as Promise<void>);
      const rows = m.gitGraphMultiRows(multi);
      const sliceA = (multi.slices as Map<string, Record<string, unknown>>).get('/work/shop-api')!;
      multi.firstParentOnly = true;
      m.gitGraphRecomputeLayout(multi);
      return {
        single, multiRows: rows, multi: { rows: multi.rows, layout: multi.layout, held: multi.multiHeld, lists: multi.multiLists, hasMore: multi.hasMore, children: multi.childrenByHash },
        query: [m.gitGraphSliceQuery(multi, sliceA, { skip: 3, limit: 50, refsUnchanged: true }), m.gitGraphSliceQuery(single as never, sliceA, { skip: 0, limit: 1, refsUnchanged: false })],
        limits: [m.gitGraphPerRepoLimit(multi, 2), m.gitGraphPerRepoLimit(multi, 0), m.gitGraphPerRepoLimit({ initialLoad: 0 }, 5), m.gitGraphPerRepoLimit({ initialLoad: 5000 }, 3)],
        same: [m.gitGraphSameStringSet(['a', 'b'], ['b', 'a']), m.gitGraphSameStringSet(['a'], ['a', 'b']), m.gitGraphSameStringSet(['a', 'c'], ['a', 'b'])],
      };
    });
  });

  test('applying a slice answer: stale, failed, loaded, appended', { skip }, async () => {
    await same({}, ({ m }) => {
      const fresh = (): Record<string, unknown> => m.gitGraphNewSlice('/work/shop') as Record<string, unknown>;
      const out: unknown[] = [];
      const a = fresh(); a.request = 2;
      out.push(m.gitGraphApplySliceResult(a, 1, GRAPH, true), a);
      out.push(m.gitGraphApplySliceResult(a, 2, { ok: false, error: 'bad' }, true), a.error);
      out.push(m.gitGraphApplySliceResult(a, 2, null, true), a.error);
      out.push(m.gitGraphApplySliceResult(a, 2, GRAPH, true), { ...a });
      out.push(m.gitGraphApplySliceResult(a, 2, { ok: true, commits: [commit('c0', [], '2024-01-01')], uncommitted: null }, false), { ...a });
      const hidden = fresh(); hidden.request = 1; hidden.showUncommittedChangesPref = false;
      out.push(m.gitGraphApplySliceResult(hidden, 1, GRAPH, true), hidden.uncommitted);
      return out;
    });
  });

  test('repository list and loading', { skip }, async () => {
    await same({ responders: infoOk }, async ({ m, state }) => {
      const s = state();
      const out: unknown[] = [m.gitGraphRepoList(PROJECT), m.gitGraphRepoList({ id: 'x' }), m.gitGraphRepoList({ id: 'x', root: '', folders: [{ path: '/a' }, { path: '/a' }] })];
      out.push(await (m.gitGraphLoadRepositories(PROJECT, s) as Promise<unknown>), s.repositories);
      return out;
    });
    for (const result of [{ ok: false }, { ok: true, repositories: [{ path: '/n', git: false }] }, { error: 'x' }]) {
      await same({ responders: { getProjectGitInfo: () => result } }, async ({ m, state }) => {
        const s = state();
        return [await (m.gitGraphLoadRepositories(PROJECT, s) as Promise<unknown>), s.repositories];
      });
    }
  });

  test('loading one repository: first load, load more, quiet reload, failures, stale answers', { skip }, async () => {
    const responders = {
      getProjectGitGraph: API_GRAPH,
      getGitGraphRemotes: () => ({ ok: true, remotes: [{ name: 'origin' }] }),
      getGitGraphRepoConfig: () => ({ ok: true, config: { commitsOrder: 'topo' } }),
      getGitGraphGlobalPreferences: () => ({ ok: true, preferences: { initialLoad: 10 } }),
    };
    await same({ responders }, async ({ m, state }) => {
      const s = state((x) => { x.repositories = REPOS; });
      const body = document.body;
      const out: unknown[] = [await (m.gitGraphLoadGraph(PROJECT, s, body) as Promise<unknown>)];
      await flush();
      out.push({ ...s, slices: undefined });
      await (m.gitGraphLoadGraph(PROJECT, s, body, { reset: false }) as Promise<void>);
      out.push(s.skip, (s.rawCommits as unknown[]).length);
      await (m.gitGraphLoadGraph(PROJECT, s, body, { reset: true, keepScroll: true }) as Promise<void>);
      out.push(s.skip, s.loading, s.loadingMore, s.stale);
      s.pendingFocusHash = 'c2';
      await (m.gitGraphLoadGraph(PROJECT, s, body, { reset: true }) as Promise<void>);
      out.push(s.selectedHash, s.pendingFocusHash);
      s.initialLoad = 0; s.loadedKey = undefined;
      await (m.gitGraphLoadGraph(PROJECT, s, body, { reset: true }) as Promise<void>);
      out.push(s.loadedKey);
      return out;
    });
    await same({ responders: { getProjectGitGraph: () => ({ ok: false, error: 'nope' }) } }, async ({ m, state }) => {
      const s = state((x) => { x.repositories = REPOS; });
      await (m.gitGraphLoadGraph(PROJECT, s, document.body, { reset: true }) as Promise<void>);
      const first = [s.error, s.loading];
      return [first, await (m.gitGraphLoadGraph(PROJECT, state(), document.body, {}) as Promise<void>)];
    });
    await same({ responders: { getProjectGitGraph: () => ({ ok: false }) } }, async ({ m, state }) => {
      const s = state((x) => { x.repositories = REPOS; });
      await (m.gitGraphLoadGraph(PROJECT, s, document.body, { reset: true }) as Promise<void>);
      return s.error;
    });
    await same({ responders: { getProjectGitGraph: () => Promise.reject(new Error('exploded')) } }, async ({ m, state }) => {
      const s = state((x) => { x.repositories = REPOS; });
      await (m.gitGraphLoadGraph(PROJECT, s, document.body, { reset: true }) as Promise<void>);
      return [s.error, s.loading];
    });
    await same({ noApi: ['getProjectGitGraph'] }, async ({ m, state }) => {
      const s = state((x) => { x.repositories = REPOS; });
      await (m.gitGraphLoadGraph(PROJECT, s, document.body, { reset: true }) as Promise<void>);
      return s.error;
    });
    // A newer request makes the older answer stale.
    await same({ responders: { getProjectGitGraph: API_GRAPH } }, async ({ m, state }) => {
      const s = state((x) => { x.repositories = REPOS; });
      const first = m.gitGraphLoadGraph(PROJECT, s, document.body, { reset: true }) as Promise<void>;
      const second = m.gitGraphLoadGraph(PROJECT, s, document.body, { reset: true }) as Promise<void>;
      await Promise.all([first, second]);
      return [s.request, s.rows];
    });
  });

  test('focus pending: found, load more, give up, other repository', { skip }, async () => {
    await same({ responders: { getProjectGitGraph: API_GRAPH } }, async ({ m, state }) => {
      const s = state(multiSetup);
      await (m.gitGraphLoadGraph(PROJECT, s, document.body, { reset: true }) as Promise<void>);
      const out: unknown[] = [];
      m.gitGraphFocusPending(PROJECT, s, document.body);
      s.pendingFocusHash = 'a1'; s.pendingFocusRepo = '/work/shop-api';
      m.gitGraphFocusPending(PROJECT, s, document.body);
      out.push([s.pendingFocusHash, s.selectedHash, s.focusTries]);
      s.pendingFocusHash = 'zzz'; s.pendingFocusRepo = '/work/shop'; s.hasMore = true; s.loadingMore = false;
      for (let i = 0; i < 8; i += 1) { m.gitGraphFocusPending(PROJECT, s, document.body); await flush(); out.push([s.pendingFocusHash, s.focusTries]); s.pendingFocusHash = s.pendingFocusHash || 'zzz'; }
      s.pendingFocusHash = 'zzz'; s.hasMore = false;
      m.gitGraphFocusPending(PROJECT, s, document.body);
      out.push([s.pendingFocusHash, s.focusTries]);
      return out;
    });
  });

  test('loading several repositories: first, more, quiet, reload one, failures', { skip }, async () => {
    const responders = {
      getProjectGitGraph: API_GRAPH,
      getGitGraphRemotes: (_id: unknown, p: unknown) => ({ ok: true, remotes: [{ name: `origin-of-${String(p).split('/').pop()}` }] }),
      getGitGraphRepoConfig: (_id: unknown, p: unknown) => ({ ok: true, config: { path: p } }),
      getGitGraphGlobalPreferences: () => ({ ok: true, preferences: {} }),
    };
    await same({ responders }, async ({ m, state }) => {
      const s = state(multiSetup);
      const body = document.body;
      const out: unknown[] = [];
      await (m.gitGraphLoadGraph(PROJECT, s, body, { reset: true }) as Promise<void>);
      await flush();
      out.push({ ...s, slices: [...(s.slices as Map<string, unknown>)] });
      await (m.gitGraphLoadGraph(PROJECT, s, body, { reset: false }) as Promise<void>);
      out.push(s.hasMore, s.loadingMore, [...(s.slices as Map<string, Record<string, unknown>>).values()].map(x => x.rawCommits));
      await (m.gitGraphLoadGraph(PROJECT, s, body, { reset: true, keepScroll: true }) as Promise<void>);
      await (m.gitGraphReloadSlice(PROJECT, s, body, '/work/shop-api', { keepScroll: true }) as Promise<void>);
      await (m.gitGraphReloadSlice(PROJECT, s, body, '/work/shop-api', {}) as Promise<void>);
      await (m.gitGraphReloadSlice(PROJECT, s, body, '/work/shop', {}) as Promise<void>);
      out.push(s.error, s.stale);
      // Load More with nothing the merge needs more of.
      s.multiLists = []; s.multiHeld = {};
      const slices = [...(s.slices as Map<string, unknown>).values()];
      out.push(await (m.gitGraphLoadMoreMulti(PROJECT, s, body, slices, s.request) as Promise<unknown>), s.hasMore);
      // The primary is not one that can be shown.
      s.selectedRepo = '/work/shop-docs';
      await (m.gitGraphLoadGraph(PROJECT, s, body, { reset: true }) as Promise<void>);
      out.push(s.selectedRepo);
      // A reload of a repository not among the slices is a normal load.
      await (m.gitGraphReloadSlice(PROJECT, s, body, '/elsewhere', { keepScroll: false }) as Promise<void>);
      return out;
    });
    // Every repository fails; a stale answer; a slice's config failing.
    await same({ responders: { ...responders, getProjectGitGraph: () => ({ ok: false, error: 'down' }) } }, async ({ m, state }) => {
      const s = state(multiSetup);
      await (m.gitGraphLoadGraph(PROJECT, s, document.body, { reset: true }) as Promise<void>);
      return [s.error, s.loading];
    });
    await same({ responders: { ...responders, getProjectGitGraph: (_id: unknown, p: unknown) => (p === '/work/shop' ? GRAPH : { ok: false, error: 'bad' }), getGitGraphRepoConfig: (_id: unknown, p: unknown) => { return p === '/work/shop-api' ? Promise.reject(new Error('cfg')) : { ok: false }; } } }, async ({ m, state }) => {
      const s = state(multiSetup);
      await (m.gitGraphLoadGraph(PROJECT, s, document.body, { reset: true }) as Promise<void>);
      return [s.error, [...(s.slices as Map<string, Record<string, unknown>>).values()].map(x => [x.error, x.configLoaded])];
    });
    await same({ responders }, async ({ m, state }) => {
      const s = state(multiSetup);
      const a = m.gitGraphLoadGraph(PROJECT, s, document.body, { reset: true }) as Promise<void>;
      const b = m.gitGraphLoadGraph(PROJECT, s, document.body, { reset: true }) as Promise<void>;
      await Promise.all([a, b]);
      return [s.request, s.rows];
    });
    await same({ responders: { ...responders, getProjectGitGraph: () => Promise.reject(new Error('exploded')) } }, async ({ m, state }) => {
      const s = state(multiSetup);
      await (m.gitGraphLoadGraph(PROJECT, s, document.body, { reset: true }) as Promise<void>);
      return [s.error, s.loading];
    });
  });

  test('still active, stale marks and the refresh after a commit', { skip }, async () => {
    for (const inactive of [false, true]) {
      await same({ inactive, responders: { getProjectGitGraph: API_GRAPH } }, async ({ m, state }) => {
        const out: unknown[] = [m.gitGraphStillActive(PROJECT)];
        m.gitGraphMarkStale('p1');
        m.gitGraphRefreshAfterCommit('p1');
        const s = state((x) => { x.repositories = REPOS; x.selectedRepo = '/work/shop'; });
        m.gitGraphMarkStale('p1');
        out.push(s.stale);
        m.gitGraphMarkStale('unknown');
        m.gitGraphRefreshAfterCommit('unknown');
        m.gitGraphRefreshAfterCommit('p1');
        out.push(s.stale);
        const host = document.createElement('div');
        host.id = 'git-workspace-view';
        document.body.appendChild(host);
        s.stale = true;
        m.gitGraphRefreshAfterCommit('p1');
        await flush();
        host.remove();
        out.push(s.stale, s.request);
        // Without the projects view loaded.
        delete G.selectedProject; delete G.projectTab; delete G.projectGitView;
        out.push(m.gitGraphStillActive(PROJECT));
        m.gitGraphRefreshAfterCommit('p1');
        return out;
      });
    }
  });

  test('the tab entry point: first load, cached paint, stale list, other selection', { skip }, async () => {
    const responders = { ...infoOk, getProjectGitGraph: API_GRAPH, getGitGraphRemotes: () => ({ ok: true, remotes: [] }), getGitGraphRepoConfig: () => ({ ok: false }), getGitGraphGlobalPreferences: () => ({ ok: false }) };
    await same({ responders }, async ({ m, state }) => {
      const body = document.createElement('div');
      document.body.appendChild(body);
      const out: unknown[] = [];
      localStorage.setItem('gitGraph.ui.p1', JSON.stringify({ selectedRepo: '/work/shop-api', selectedRepos: ['/work/shop-api'], columns: { date: false }, branchSelection: ['dev'], refSort: 'desc', showRemoteBranches: false, order: 'topo' }));
      m.renderProjectGitGraphTab(PROJECT, body);
      out.push(body.innerHTML, body.className);
      await flush();
      const s = m.gitGraphState('p1') as Record<string, unknown>;
      out.push({ ...s, slices: undefined });
      // Cached: paints again.
      m.renderProjectGitGraphTab(PROJECT, body);
      s.stale = true;
      m.renderProjectGitGraphTab(PROJECT, body);
      await flush();
      // Another selection than what is loaded.
      s.loadedKey = 'elsewhere';
      m.renderProjectGitGraphTab(PROJECT, body);
      await flush();
      out.push(s.loadedKey);
      // A changed repository list: single, then several shown.
      s.repositories = [{ path: '/work/other' }];
      m.renderProjectGitGraphTab(PROJECT, body);
      await flush();
      out.push((s.repositories as { path: string }[]).map(r => r.path));
      s.repositories = [{ path: '/work/other' }];
      s.selectedRepos = ['/work/shop', '/work/shop-api'];
      s.selectedRepo = '/work/shop';
      s.loadedKey = 'a\nb';
      m.renderProjectGitGraphTab(PROJECT, body);
      await flush();
      out.push((s.repositories as { path: string }[]).map(r => r.path), s.loadedKey);
      body.remove();
      return out;
    });
    // Nothing to show, and the tab left while loading.
    await same({ responders: { getProjectGitInfo: () => ({ ok: true, repositories: [] }) } }, async ({ m, body }) => {
      m.renderProjectGitGraphTab({ id: 'p1', folders: [] }, body);
      await flush();
      return body.innerHTML;
    });
    await same({ responders, inactive: true }, async ({ m, body }) => {
      m.renderProjectGitGraphTab(PROJECT, body);
      await flush();
      return [body.innerHTML, (m.gitGraphState('p1') as Record<string, unknown>).rows];
    });
  });
});
