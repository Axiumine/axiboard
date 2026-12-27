// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The set-up state-data.equiv and data.equiv share: the page, the fixtures and the comparison of one
// scenario with its golden (testing/golden/r12-equiv; equiv-golden.ts says how those were captured from
// the legacy project-git-graph-view.js). A test file that uses it mocks the painting side with the
// stand-ins of equiv-recorder.tsx.
/// <reference types="node" />
import { afterAll, afterEach, beforeEach, expect, vi } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { createRequire } from 'node:module';
import { escapeAttr, escapeHtml } from '../../src/renderer/ui/utils';
import * as RepoSelection from '../../shared/src/repo-selection';
import { computeGitGraphLayout } from '../../shared/src/git-graph-layout';
import { gitRepoSelectionOf } from '../../src/renderer/views/worktrees/repo-tabs';
import * as Render from '../../src/renderer/views/git-graph/render';
import * as State from '../../src/renderer/views/git-graph/state';
import * as Helpers from '../../src/renderer/views/git-graph/helpers';
import * as MenuCtx from '../../src/renderer/views/git-graph/menu-ctx';
import * as Data from '../../src/renderer/views/git-graph/data';
import { pageDeps } from '../../src/renderer/views/git-graph/page-deps';
import { encodeForGolden, equivGolden } from '../../src/renderer/views/git-graph/equiv-golden';
import type { GgCtx, GgState } from '../../src/renderer/views/git-graph/types';
import { bindPageDeps, invoke, pageLacking } from './kit';
import { sanitize } from './sanitize';
import { holder, log, stub } from './equiv-recorder';
import { fieldsIn, isList } from '../../src/common/unknown-values';

export type Fn = (...args: unknown[]) => unknown;
export type Mod = typeof Render & typeof State & typeof Helpers & typeof MenuCtx & typeof Data;
export const G: Record<string, unknown> = globalThis;

const require = createRequire(import.meta.url);

// The modules ask the page through page-deps.ts. This page lacks, when the scenario deletes the global, what the
// legacy code did without it: no selected project, no tab, no repository tabs' selection (the primary alone), nothing done.
function primaryAlone(state: { selectedRepo?: string }, repos: { path: string }[]): { primary: string | null; paths: string[] } {
  const primary = repos.find((r) => r.path === state.selectedRepo)?.path || repos.at(0)?.path || null;
  return { primary, paths: primary ? [primary] : [] };
}

bindPageDeps(
  pageDeps,
  pageLacking(() => G, {
    selectedProject: () => null,
    projectTab: () => undefined,
    projectGitView: () => undefined,
    setProjectGitView: () => undefined,
    setProjectTab: () => undefined,
    renderOverview: () => undefined,
    // Without git-graph-menus.js: the tab's own dispatch and target reader, and no menu builder.
    gitGraphShowContextMenu: (el: Element, ctx: Record<string, unknown>, position: unknown) => MenuCtx.gitGraphDispatchContextMenu(el, ctx, position),
    gitGraphReadTargetAttrs: (el: Element) => Helpers.gitGraphReadTargetData(el),
    ...Object.fromEntries(Object.values(MenuCtx.GG_MENU_BUILDERS).map((name) => [name, null])),
    gitGraphShowCheckoutCommitDialog: () => undefined,
    gitGraphRunImmediateAction: () => undefined,
    gitRepoSelectionOf: primaryAlone,
  }),
);

const TS: Mod = { ...Render, ...State, ...Helpers, ...MenuCtx, ...Data };
const STUBBED = [
  ['gitGraphPaint', 3],
  ['gitGraphClearForSelection', 1],
  ['gitGraphCompareBase', 1],
  ['gitGraphCompareWithSelected', 3],
  ['gitGraphSetSelecting', 3],
  ['gitGraphToggleChecked', 3],
  ['gitGraphOpenDetails', 3],
  ['gitGraphOpenFileDiff', 3],
  ['gitGraphViewFileAtRevision', 3],
  ['gitGraphBindKeyboard', 3],
  ['gitGraphEnsureWatcherBound', 0],
] as const;
// Functions the legacy file does not export but the tests compare.
const EXTRA = ['gitGraphUiKey', 'gitGraphLoadUiPrefs', 'gitGraphIsEditableTarget', 'gitGraphSliceQuery', 'gitGraphPerRepoLimit', 'gitGraphMergedRows', 'gitGraphFetchSlice', 'gitGraphReadSliceConfig', 'gitGraphFinishMulti', 'gitGraphStillActive'];

/** A fresh instance of the legacy view (its own tab states), the painting side replaced by the recording stubs. */
function loadLegacy(legacyFile: string): Mod {
  const lines = fs.readFileSync(legacyFile, 'utf8').split('\n').slice(0, 3022); // lines 1-3022: the view, before its exports
  const stubs = STUBBED.map(([name, skipCount]) => `function ${name}(...args) { return globalThis.__ggStub('${name}', ${skipCount})(...args); }`).join('\n');
  const exported = [...EXTRA, ...Object.keys(TS).filter((n) => /^(gitGraph|renderProject|GG_)/.test(n))];
  const spreads = exported.map((n) => '...(typeof ' + n + " === 'undefined' ? {} : { " + n + ' })').join(',');
  const source = [...lines, stubs, 'module.exports = {' + spreads + '};'].join('\n');
  const module: { exports: Mod } = { exports: TS };
  Reflect.apply(vm.compileFunction(source, ['module', 'exports', 'require']), undefined, [module, module.exports, require]);
  return takingCtx(module.exports);
}

/** The functions that take the tab's context first: the legacy ones took its three parts. */
const TAKES_CTX = ['gitGraphToggleBranchKey', 'gitGraphCommitSelections', 'gitGraphBuildMenuCtx', 'gitGraphOpenContextMenu', 'gitGraphHandleDoubleClick', 'gitGraphLoadMoreMulti', 'gitGraphReloadSlice'];

function takingCtx(legacy: Mod): Mod {
  const original = { ...legacy };
  for (const name of TAKES_CTX) {
    Reflect.set(legacy, name, ({ project, state, body }: GgCtx, ...rest: unknown[]) => invoke(original, name, project, state, body, ...rest));
  }
  return legacy;
}

export const PROJECT = { id: 'p1', name: 'Shop', root: '/work/shop', folders: [{ path: '/work/shop-api' }, { path: '/work/shop-docs' }, { path: '/work/shop' }] };
export const REPOS = [{ path: '/work/shop' }, { path: '/work/shop-api' }, { path: '/work/shop-docs', git: false }];

export const commit = (hash: string, parents: string[], date: string, extra: Record<string, unknown> = {}) => ({
  hash,
  shortHash: hash.slice(0, 7),
  parents,
  subject: `Commit ${hash}`,
  authorName: 'Ada',
  authorEmail: 'ada@example.com',
  authorDate: date,
  commitDate: date,
  refs: { heads: [], remotes: [], tags: [] },
  ...extra,
});
export const GRAPH = {
  ok: true,
  commits: [
    commit('c3', ['c2', 'f1'], '2025-12-31T10:00:00Z', { isHead: true, refs: { heads: ['main'], remotes: [{ remote: 'origin', name: 'main' }], tags: ['v1'] } }),
    commit('f1', ['c1'], '2025-12-30T10:00:00Z', { refs: { heads: ['feature/x'], remotes: [], tags: [] } }),
    commit('c2', ['c1'], '2025-12-29T10:00:00Z'),
    commit('c1', [], '2025-12-28T10:00:00Z'),
  ],
  refs: {
    heads: [
      { name: 'main', hash: 'c3', isHead: true },
      { name: 'feature/x', hash: 'f1' },
    ],
    remotes: [
      { remote: 'origin', name: 'main', hash: 'c3' },
      { remote: 'origin', name: 'feature/x', hash: 'f1' },
    ],
    tags: [
      { name: 'v1', hash: 'c3', annotated: true },
      { name: 'v0', hash: 'c1' },
    ],
  },
  stashes: [{ hash: 's1', index: 0, baseCommitHash: 'c2', date: '2025-12-29T12:00:00Z', message: 'WIP', branch: 'main' }],
  uncommitted: { changeCount: 2, stagedCount: 1, changes: [{ status: 'untracked' }, { status: 'modified' }] },
  hasMore: true,
};
export const API_GRAPH = (_id: unknown, repoPath: unknown) =>
  repoPath === '/work/shop-api'
    ? {
        ok: true,
        commits: [commit('a2', ['a1'], '2025-12-30T12:00:00Z', { isHead: true }), commit('a1', [], '2025-12-27T10:00:00Z')],
        refs: { heads: [{ name: 'dev', hash: 'a2', isHead: true }], remotes: [], tags: [] },
        stashes: [],
        uncommitted: null,
        hasMore: false,
      }
    : GRAPH;

export type Responders = Record<string, (...args: unknown[]) => unknown>;
export interface Env {
  /** The legacy instance, or the TypeScript modules. */
  m: Mod;
  /** A body for the tab, in the document. */
  body: HTMLElement;
  /** A state for PROJECT, set up the same way for both. */
  state: (setup?: (s: GgState) => void) => GgState;
}

export const flush = async (): Promise<void> => {
  for (let i = 0; i < 6; i += 1) await new Promise((resolve) => setTimeout(resolve, 0));
};

const SETTINGS_STUBS = [
  'gitGraphApplyRepoConfigToState',
  'gitGraphApplyRepoConfigToSlice',
  'gitGraphApplyOnLoadSelection',
  'gitGraphApplyGlobalPrefsToState',
  'gitGraphMaybePromptTrust',
  'gitGraphPatchRepoConfig',
  'gitGraphPatchRepoConfigFor',
  'gitGraphPatchGlobalPrefs',
  'gitGraphSetFileReviewed',
  'gitGraphMarkFileReviewedIfActive',
];

export interface Setup {
  responders?: Responders;
  noApi?: string[];
  noRepoSelection?: boolean;
  menus?: boolean;
  inactive?: boolean;
}

export interface Outcome {
  value: unknown;
  calls: unknown[];
  log: unknown[][];
  body: string;
  storage: string;
}

/** An argument of a settings call as the log keeps it: plain data copied, the page's objects only named. */
function recorded(a: unknown): unknown {
  if (typeof a !== 'object') return a;
  if (a && !fieldsIn(a).path && !fieldsIn(a).id && !(a instanceof Node)) return JSON.parse(JSON.stringify(a));
  return '[obj]';
}

function installApi(setup: Setup, calls: unknown[]): void {
  const responders = new Map(Object.entries(setup.responders || {}));
  const api: Record<string, Fn> = {};
  for (const name of ['getProjectGitInfo', 'getProjectGitGraph', 'getGitGraphRemotes', 'getGitGraphRepoConfig', 'getGitGraphGlobalPreferences', 'openFileExternally']) {
    if (setup.noApi?.includes(name)) continue;
    api[name] = (...args: unknown[]) => {
      const sent: unknown = JSON.parse(JSON.stringify(args));
      if (isList(sent)) calls.push([name, ...sent]);
      const responder = responders.get(name);
      return Promise.resolve(responder ? responder(...args) : { ok: true });
    };
  }
  Reflect.set(window, 'api', api);
}

function installPage(setup: Setup, impl: 'legacy' | 'ts'): void {
  G.__ggStub = (name: string, skipCount: number) => stub(name, skipCount);
  G.selectedProject = () => (setup.inactive ? { id: 'other' } : PROJECT);
  G.projectTab = () => 'git';
  G.projectGitView = () => 'history';
  G.pathBasename = (p: string) => (p || '').split('/').filter(Boolean).pop() || '';
  if (setup.noRepoSelection) Reflect.deleteProperty(G, 'gitRepoSelectionOf');
  else G.gitRepoSelectionOf = gitRepoSelectionOf;
  for (const name of SETTINGS_STUBS) {
    G[name] = (...args: unknown[]) => {
      log.push([name, ...args.map(recorded)]);
    };
  }
  // gitGraphSetFileReviewed takes the file and its mark as one object: recorded one by one too.
  if (impl === 'ts') {
    const recorders = { ...G };
    G.gitGraphSetFileReviewed = (project: unknown, state: unknown, body: unknown, { filePath, reviewed }: Record<string, unknown>) => invoke(recorders, 'gitGraphSetFileReviewed', project, state, body, filePath, reviewed);
  }
  G.gitGraphVisibleRemotes = (remotes: unknown[]) => remotes;
  G.gitGraphSortRepositories = (repos: unknown[], order: unknown) => {
    log.push(['sort', order]);
    return [...repos].reverse();
  };
  G.gitGraphLoadInitialPreferences = () => {
    log.push(['initialPreferences']);
    return Promise.resolve();
  };
}

/** The menus file's functions as recorders, or none; gives what the context menu was shown with. */
function installMenus(menus: boolean): unknown[][] {
  const shown: unknown[][] = [];
  const builders = Object.values(MenuCtx.GG_MENU_BUILDERS);
  if (menus) {
    G.showContextMenu = (items: unknown, position: unknown) => {
      shown.push(['show', sanitize(items), position]);
    };
    for (const name of builders) G[name] = (ctx: Record<string, unknown>) => ({ builder: name, ctx: sanitize(ctx) });
  } else {
    for (const name of ['showContextMenu', ...builders]) Reflect.deleteProperty(G, name);
  }
  return shown;
}

/**
 * The hooks and the two ways to run a scenario for one test file, whose comparisons are the golden `name`.
 */
export function equivSuite(name: string) {
  const eq = equivGolden(name, ['project-git-graph-view.js', 'git-graph-render.js']);
  const legacyFile = path.join(eq.legacyDir, 'project-git-graph-view.js');
  const renderGlobals = (): Record<string, unknown> => (eq.capturing ? fieldsIn(require(path.join(eq.legacyDir, 'git-graph-render.js'))) : { ...Render });

  /** Run one scenario on one implementation; return everything observable. */
  async function run(impl: 'legacy' | 'ts', setup: Setup, scenario: (env: Env) => unknown): Promise<Outcome> {
    log.length = 0;
    localStorage.clear();
    holder.compareBase = null;
    State.gitGraphTabState.clear();
    const calls: unknown[] = [];
    installApi(setup, calls);
    installPage(setup, impl);
    const shown = installMenus(!!setup.menus);
    const m = impl === 'legacy' ? loadLegacy(legacyFile) : TS;
    const body = document.createElement('div');
    document.body.appendChild(body);
    const env: Env = {
      m,
      body,
      state: (init) => {
        const s = m.gitGraphState('p1');
        init?.(s);
        return s;
      },
    };
    const value = await scenario(env);
    await flush();
    const out = { value: [sanitize(value), shown], calls, log: log.map((entry) => entry.map((a) => sanitize(a))), body: body.outerHTML, storage: JSON.stringify(Object.fromEntries(Object.entries(localStorage))) };
    body.remove();
    return out;
  }

  /** The scenario gives the same observable result on both. */
  async function same(setup: Setup, scenario: (env: Env) => unknown): Promise<Record<string, unknown>> {
    const legacy = eq.capturing ? await run('legacy', setup, scenario) : null;
    const want = fieldsIn(eq.next(() => legacy));
    const ts = fieldsIn(encodeForGolden(await run('ts', setup, scenario)));
    expect(ts.value).toEqual(want.value);
    expect(ts.calls).toEqual(want.calls);
    expect(ts.log).toEqual(want.log);
    expect(ts.body).toEqual(want.body);
    expect(ts.storage).toEqual(want.storage);
    return want;
  }

  afterAll(() => eq.save());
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
    const names = [
      'escapeAttr',
      'escapeHtml',
      'RepoSelection',
      'computeGitGraphLayout',
      ...Object.keys(renderGlobals()),
      '__ggStub',
      'selectedProject',
      'projectTab',
      'projectGitView',
      'pathBasename',
      'gitRepoSelectionOf',
      ...SETTINGS_STUBS,
      'gitGraphVisibleRemotes',
      'gitGraphSortRepositories',
      'gitGraphLoadInitialPreferences',
      'showContextMenu',
      ...Object.values(MenuCtx.GG_MENU_BUILDERS),
    ];
    for (const global of names) Reflect.deleteProperty(G, global);
  });

  return { eq, run, same };
}

export type Suite = ReturnType<typeof equivSuite>;

/** Every case runs. */
export const skip = false;

/** A state with several repositories shown and a loaded History, set up the same way on both. */
export const multiSetup = (s: GgState): void => {
  s.repositories = [{ path: '/work/shop' }, { path: '/work/shop-api' }, { path: '/work/shop-docs', git: false }];
  s.selectedRepo = '/work/shop';
  s.selectedRepos = ['/work/shop', '/work/shop-api'];
};
