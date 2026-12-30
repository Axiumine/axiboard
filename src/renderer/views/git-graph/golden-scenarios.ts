// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The fixtures of the Git Graph tab's goldens (git-graph-legacy.capture.test.tsx
// captures them from the legacy view, git-graph.golden.test.tsx replays them on
// the React one): a made-up project, a fixed clock, and for each scenario the
// canned window.api answers and the name of the interaction script that
// golden-drive.ts runs. Nothing here touches a real path or a real person.
import type { ApiResults } from './golden-drive';

/** 2026-01-01 15:30 UTC: the fixed clock of every scenario. */
export const NOW = Date.UTC(2026, 0, 1, 15, 30);

export const SHOP = '/work/shop';
export const API = '/work/api';
export const ASSETS = '/work/assets';

export interface GgProject {
  id: string;
  name: string;
  root: string;
  folders?: { path: string }[];
}

/** A project with one folder, and one with three. */
export const PROJECT: GgProject = { id: 'p1', name: 'Demo shop', root: SHOP, folders: [] };
export const PROJECT_MULTI: GgProject = { id: 'p1', name: 'Demo shop', root: SHOP, folders: [{ path: API }, { path: ASSETS }] };
export const PROJECT_EMPTY: GgProject = { id: 'p1', name: 'Demo shop', root: '', folders: [] };

// --- Commits ---

const ago = (hours: number): string => new Date(NOW - hours * 3600_000).toISOString();
/** A 40-character hash made of an id: 'a1' -> 'a1a1a1…'. */
export const hashOf = (id: string): string => id.repeat(40).slice(0, 40);

interface Refs {
  heads?: string[];
  remotes?: { remote: string; name: string }[];
  tags?: string[];
}
interface CommitOpts {
  hours: number;
  author?: string;
  email?: string;
  refs?: Refs | undefined;
  head?: boolean;
  body?: string;
  committer?: string;
}
export interface Commit {
  hash: string;
  shortHash: string;
  parents: string[];
  subject: string;
  isHead: boolean;
  authorName: string;
  authorEmail: string;
  authorDate: string;
  committerName: string;
  committerEmail: string;
  commitDate: string;
  refs: Required<Refs>;
  body?: string;
}

/** The refs that point at a commit: each list empty unless the scenario names some. */
const refsOf = (refs: CommitOpts['refs']): Required<Refs> => ({ heads: refs?.heads ?? [], remotes: refs?.remotes ?? [], tags: refs?.tags ?? [] });

/** A commit of the History: its parents are ids too. */
export function commit(id: string, parents: string[], subject: string, opts: CommitOpts): Commit {
  const author = opts.author ?? 'Ada Lovelace';
  const email = opts.email ?? `${author.replace(/ .*/, '').toLowerCase()}@example.com`;
  return {
    hash: hashOf(id),
    shortHash: hashOf(id).slice(0, 7),
    parents: parents.map(hashOf),
    subject,
    isHead: !!opts.head,
    authorName: author,
    authorEmail: email,
    authorDate: ago(opts.hours),
    committerName: opts.committer ?? author,
    committerEmail: email,
    commitDate: ago(opts.hours),
    refs: refsOf(opts.refs),
    ...(opts.body ? { body: opts.body } : {}),
  };
}

const origin = (name: string) => ({ remote: 'origin', name });

/** The commits of the repositories, newest first: git lists every child before its parents. */
export const LINEAR: Commit[] = [
  commit('a1', ['b2'], 'Add the <cart> page', { hours: 1, head: true, refs: { heads: ['main'] } }),
  commit('b2', ['c3'], 'Show the total in the header', { hours: 5, author: 'Grace Hopper', refs: { remotes: [origin('main')] } }),
  commit('c3', ['d4'], 'Fix rounding of "quoted" prices', { hours: 26 }),
  commit('d4', ['e5'], 'Wire up the catalog', { hours: 50, author: 'Grace Hopper' }),
  commit('e5', [], 'Initial commit', { hours: 400 }),
];

export const MERGES: Commit[] = [
  commit('e1', ['d1', 'f2'], 'Merge branch feature/search into main', { hours: 2, head: true, refs: { heads: ['main'], remotes: [origin('main')] } }),
  commit('f2', ['f1'], 'Search: highlight matches', { hours: 3, author: 'Grace Hopper', refs: { heads: ['feature/search'] } }),
  commit('d1', ['c1'], 'Fix totals', { hours: 4 }),
  commit('f1', ['c1'], 'Search: add the query box', { hours: 8, author: 'Grace Hopper' }),
  commit('c1', ['b1', 'h1'], 'Merge branch hotfix/login', { hours: 20 }),
  commit('h1', ['a0'], 'Hotfix: login redirect', { hours: 22, author: 'Linus T', refs: { heads: ['hotfix/login'] } }),
  commit('b1', ['a0'], 'Add checkout', { hours: 30 }),
  commit('a0', [], 'Initial commit', { hours: 300 }),
];

export const BRANCHES: Commit[] = [
  commit('a1', ['b2'], 'Release 1.2 candidate', { hours: 1, refs: { heads: ['release/1.2'], remotes: [{ remote: 'upstream', name: 'main' }] } }),
  commit('b2', ['c3'], 'Add the wishlist', {
    hours: 3,
    author: 'Grace Hopper',
    refs: { heads: ['feature/wishlist'], remotes: [origin('feature/wishlist'), origin('feature/other')] },
  }),
  commit('c3', ['d4'], 'Polish the checkout', { hours: 6, head: true, refs: { heads: ['main', 'develop'], remotes: [origin('main'), origin('develop')] } }),
  commit('d4', ['e5'], 'Pin the dependencies', { hours: 40, refs: { tags: ['v1.0.0'] } }),
  commit('e5', [], 'Initial commit', { hours: 400 }),
];

export const TAGGED: Commit[] = [commit('a1', ['b2'], 'Prepare 1.1', { hours: 1, head: true, refs: { heads: ['main'], tags: ['v1.1.0-rc.1'] } }), commit('b2', ['c3'], 'Bump the version', { hours: 30, refs: { tags: ['v1.0.0', 'latest'] } }), commit('c3', [], 'Initial commit', { hours: 300 })];

const STASH_BASE = 'b2';
export const STASHED: Commit[] = [commit('a1', ['b2'], 'Add the cart page', { hours: 10, head: true, refs: { heads: ['main'] } }), commit('b2', ['c3'], 'Show the total', { hours: 30 }), commit('c3', [], 'Initial commit', { hours: 300 })];
export const STASHES = [
  { hash: hashOf('5a'), index: 0, branch: 'main', message: 'WIP on main: a1a1a1a Add the cart page', date: ago(2), baseCommitHash: hashOf('a1') },
  { hash: hashOf('6b'), index: 1, branch: 'feature/x', message: 'On feature/x: half a refactor', date: ago(12), baseCommitHash: hashOf(STASH_BASE) },
];

/** What a commit's files are, for its record. */
export const FILES = [
  { path: 'src/cart/total.js', status: 'modified', insertions: 12, deletions: 3 },
  { path: 'src/cart/view.js', status: 'modified', insertions: 4, deletions: 4 },
  { path: 'src/index.js', status: 'added', insertions: 30, deletions: 0 },
  { path: 'docs/new name.md', status: 'renamed', oldPath: 'docs/old.md', insertions: 0, deletions: 0 },
  { path: 'README.md', status: 'deleted', insertions: 0, deletions: 20 },
];

// --- The repositories ---

export const repoInfo = (path: string, over: Record<string, unknown> = {}) => ({
  path,
  git: true,
  branch: 'main',
  upstream: 'origin/main',
  ahead: 0,
  behind: 0,
  head: 'a1a1a1a',
  detached: false,
  operation: null,
  ...over,
});

export const REFS = (commits: Commit[]) => {
  const heads: { name: string; hash: string; isHead: boolean }[] = [];
  const remotes: { remote: string; name: string; hash: string }[] = [];
  const tags: { name: string; hash: string; annotated: boolean }[] = [];
  for (const c of commits) {
    for (const name of c.refs.heads) heads.push({ name, hash: c.hash, isHead: c.isHead && heads.every((h) => !h.isHead) });
    for (const r of c.refs.remotes) remotes.push({ remote: r.remote, name: r.name, hash: c.hash });
    for (const name of c.refs.tags) tags.push({ name, hash: c.hash, annotated: name.startsWith('v1.0') });
  }
  return { heads, remotes, tags };
};

/** The refs with the checked-out branch tracking `upstream`, when given. */
const withUpstream = (refs: ReturnType<typeof REFS>, upstream?: string) => (upstream ? { ...refs, heads: refs.heads.map((h) => (h.isHead ? { ...h, upstream } : h)) } : refs);

export interface GraphOptions {
  stashes?: typeof STASHES;
  uncommitted?: { changeCount: number; stagedCount: number; changes?: { path: string; status: string }[] } | null;
  /** Answer for a repository: false makes it fail with this message. */
  fail?: string;
  /** The checked-out branch's upstream ("origin/main"): its Pull shows beside it. */
  upstream?: string;
}

/** getProjectGitGraph for one repository's commits: pages by skip/limit as the main process does. */
export function graphOf(commits: Commit[], options: GraphOptions = {}) {
  return (_projectId: string, _path: string, query: { skip?: number; limit?: number; refsUnchanged?: boolean } = {}) => {
    if (options.fail) return Promise.resolve({ ok: false, error: options.fail });
    const skip = query.skip ?? 0;
    const limit = query.limit ?? 300;
    return Promise.resolve({
      ok: true,
      commits: commits.slice(skip, skip + limit),
      refs: query.refsUnchanged ? null : withUpstream(REFS(commits), options.upstream),
      stashes: options.stashes ?? [],
      uncommitted: options.uncommitted ?? null,
      hasMore: skip + limit < commits.length,
    });
  };
}

/** getProjectGitGraph per repository path. */
export function graphByRepo(byPath: Record<string, ReturnType<typeof graphOf>>) {
  return (projectId: string, path: string, query: { skip?: number; limit?: number; refsUnchanged?: boolean }) => (byPath[path] ?? graphOf([]))(projectId, path, query);
}

const ok = (value: unknown) => () => Promise.resolve(value);

/** The commit's record, from the commits the repositories hold. */
export function detailOf(commits: Commit[], files: unknown[] = FILES) {
  return (_projectId: string, _path: string, hash: string) => {
    // nosemgrep: ajinabraham.njsscan.crypto.timing_attack_node.node_timing_attack -- a commit's hash, which is no secret
    const found = commits.find((c) => c.hash === hash);
    if (!found) return Promise.resolve({ ok: false, error: `unknown revision ${hash}` });
    return Promise.resolve({ ok: true, commit: { ...found, body: found.body ?? 'Longer text of the commit.\n\nSee https://example.com/issues/12 and **bold** and #42.' }, files });
  };
}

/** What the page asks for when it loads, so that its other scripts start quietly. */
export const PAGE: ApiResults = {
  remoteAccessStatus: ok({ enabled: false, running: false, port: null, error: null, clients: [], paired: 0 }),
  getProjects: ok([]),
  getProjectTree: ok([]),
};

/** What every scenario answers unless it says otherwise. */
export function baseResults(commits: Commit[], extra: ApiResults = {}, graph: GraphOptions = {}): ApiResults {
  return {
    ...PAGE,
    getProjectGitInfo: ok({ ok: true, repositories: [repoInfo(SHOP)] }),
    getProjectGitGraph: graphOf(commits, graph),
    getGitGraphRemotes: ok({ ok: true, remotes: [{ name: 'origin', url: 'https://example.com/shop.git' }] }),
    getGitGraphRepoConfig: ok({ ok: true, config: { trustedExternalConfig: true } }),
    getGitGraphGlobalPreferences: ok({ ok: true, preferences: {} }),
    getGitGraphAvatarUrl: ok({ ok: true, url: null }),
    getGitGraphCommitDetail: detailOf(commits),
    getGitGraphCompareDetail: ok({ ok: true, files: FILES }),
    getGitGraphFileDiffBetween: ok({ ok: true, oldContent: 'const a = 1;\n', newContent: 'const a = 2;\n' }),
    getGitGraphFileAtRevision: ok({ ok: true, content: 'const a = 1;\n' }),
    setGitGraphGlobalPreferences: (patch: Record<string, unknown>) => Promise.resolve({ ok: true, preferences: patch }),
    setGitGraphRepoConfig: (_p: string, _r: string, patch: Record<string, unknown>) => Promise.resolve({ ok: true, config: { trustedExternalConfig: true, ...patch } }),
    runGitGraphAction: ok({ ok: true }),
    ...extra,
  };
}

// --- The three-repository History ---

const API_COMMITS: Commit[] = [
  commit('a9', ['b8'], 'Add the orders endpoint', { hours: 2, head: true, author: 'Linus T', refs: { heads: ['main'], remotes: [origin('main')] } }),
  commit('b8', ['c7'], 'Validate the <payload>', { hours: 20, author: 'Linus T' }),
  commit('c7', [], 'Initial commit', { hours: 200, author: 'Linus T' }),
];
const ASSETS_COMMITS: Commit[] = [commit('a5', ['b4'], 'New logo', { hours: 6, head: true, author: 'Grace Hopper', refs: { heads: ['main'] } }), commit('b4', [], 'Initial commit', { hours: 100, author: 'Grace Hopper' })];

const multiInfo = (over: Record<string, Record<string, unknown>> = {}) =>
  ok({
    ok: true,
    repositories: [repoInfo(SHOP, over[SHOP]), repoInfo(API, { branch: 'develop', ...over[API] }), repoInfo(ASSETS, over[ASSETS])],
  });

const multiResults = (extra: ApiResults = {}, graph: Record<string, GraphOptions> = {}): ApiResults => {
  const all = [...LINEAR, ...API_COMMITS, ...ASSETS_COMMITS];
  return baseResults(LINEAR, {
    getProjectGitInfo: multiInfo(),
    getProjectGitGraph: graphByRepo({
      [SHOP]: graphOf(LINEAR, graph[SHOP]),
      [API]: graphOf(API_COMMITS, graph[API]),
      [ASSETS]: graphOf(ASSETS_COMMITS, graph[ASSETS]),
    }),
    getGitGraphCommitDetail: detailOf(all),
    ...extra,
  });
};

/** localStorage of a History that shows the repositories (the tab's saved view). */
const shows = (...paths: string[]) => ({ 'gitGraph.ui.p1': JSON.stringify({ selectedRepo: paths[0], selectedRepos: paths }) });

// --- A long History, to page ---

const LONG: Commit[] = Array.from({ length: 12 }, (_, i) => commit(`a${i.toString(16)}`.padEnd(2, '0'), i === 11 ? [] : [`a${(i + 1).toString(16)}`], `Change number ${i + 1}`, { hours: i * 3 + 1, head: i === 0, refs: i === 0 ? { heads: ['main'] } : undefined }));

/** A repository with more commits than the first page of a merged History asks for (100). */
const API_LONG: Commit[] = Array.from({ length: 105 }, (_, i) => commit((i + 256).toString(16), i === 104 ? [] : [(i + 257).toString(16)], `API change ${i + 1}`, { hours: i * 2 + 1, head: i === 0, author: 'Linus T', refs: i === 0 ? { heads: ['main'] } : undefined }));

// --- The scenarios ---

export interface Scenario {
  results: ApiResults | (() => ApiResults);
  localStorage?: Record<string, string>;
  project?: GgProject;
  /** Which script of golden-drive.ts's STEPS runs after the first paint. */
  steps: string;
}

const UNCOMMITTED = {
  changeCount: 3,
  stagedCount: 2,
  changes: [
    { path: 'src/a.js', status: 'modified' },
    { path: 'new.txt', status: 'untracked' },
    { path: 'src/b.js', status: 'added' },
  ],
};
// The same working tree as the Changes of the repository read it (the Uncommitted Changes' panel).
const UNCOMMITTED_INFO = repoInfo(SHOP, {
  commits: [],
  stats: { insertions: 3, deletions: 1 },
  changes: [
    { path: 'src/a.js', status: 'modified', indexStatus: 'M', worktreeStatus: 'M' },
    { path: 'src/b.js', status: 'added', indexStatus: 'A', worktreeStatus: ' ' },
    { path: 'new.txt', status: 'untracked', indexStatus: '?', worktreeStatus: '?' },
  ],
});
const UNCOMMITTED_DIFF = 'diff --git a/src/a.js b/src/a.js\n--- a/src/a.js\n+++ b/src/a.js\n@@ -1,3 +1,3 @@\n const a = 1;\n-const b = 2;\n+const b = 3;\n const c = 4;\n';

/** The repositories of the scenarios are on GitHub: the bar has History, Worktrees and GitHub's views. */
export const getProjectForges = () => Promise.resolve({ ok: true, repositories: [{ path: SHOP, github: true, gitlab: false, otherHosts: [] }] });

export const SCENARIOS: Record<string, Scenario> = {
  // The History as drawn.
  linear: { results: () => baseResults(LINEAR), steps: 'load' },
  merges: { results: () => baseResults(MERGES), steps: 'load' },
  branches: { results: () => baseResults(BRANCHES), steps: 'load' },
  tags: { results: () => baseResults(TAGGED), steps: 'load' },
  stashes: {
    results: () =>
      baseResults(
        STASHED,
        {
          getGitGraphCommitDetail: detailOf([...STASHED, commit('5a', ['a1'], 'WIP on main: a1a1a1a Add the cart page', { hours: 2 })]),
        },
        { stashes: STASHES },
      ),
    steps: 'stashes',
  },
  uncommitted: {
    results: () =>
      baseResults(
        LINEAR,
        {
          getProjectGitInfo: ok({ ok: true, repositories: [UNCOMMITTED_INFO] }),
          getProjectGitDiff: ok({ ok: true, diff: UNCOMMITTED_DIFF, diffId: 'd1' }),
        },
        { uncommitted: UNCOMMITTED, upstream: 'origin/main' },
      ),
    steps: 'uncommitted',
  },
  empty: { results: () => baseResults([]), steps: 'load' },
  'no-folders': {
    results: () => baseResults(LINEAR, { getProjectGitInfo: ok({ ok: true, repositories: [] }) }),
    project: PROJECT_EMPTY,
    steps: 'load',
  },
  'not-a-repo': {
    results: () => baseResults(LINEAR, { getProjectGitInfo: ok({ ok: true, repositories: [{ path: SHOP, git: false }] }) }),
    steps: 'load',
  },
  'columns-off': {
    results: () => baseResults(LINEAR, { getGitGraphGlobalPreferences: ok({ ok: true, preferences: { columnVisibility: { date: true, author: false, commit: false }, dateFormat: 'relative', referenceLabelAlignment: 'branches-on-left', graphStyle: 'angular' } }) }),
    steps: 'load',
  },

  // Errors.
  'error-graph': { results: () => baseResults(LINEAR, {}, { fail: 'fatal: bad object <HEAD>' }), steps: 'errorRetry' },
  'error-rejected': {
    results: () => baseResults(LINEAR, { getProjectGitGraph: () => Promise.reject(new Error('main process <gone>')) }),
    steps: 'errorRetry',
  },
  'error-info': { results: () => baseResults(LINEAR, { getProjectGitInfo: ok({ ok: false, error: 'git is not installed' }) }), steps: 'load' },

  // Several repositories.
  multi: { results: () => multiResults(), localStorage: shows(SHOP, API), project: PROJECT_MULTI, steps: 'multi' },
  'multi-three': { results: () => multiResults(), localStorage: shows(SHOP, API, ASSETS), project: PROJECT_MULTI, steps: 'multiThree' },
  'multi-slice-error': {
    results: () => multiResults({}, { [API]: { fail: 'fatal: not a git repository <api>' } }),
    localStorage: shows(SHOP, API),
    project: PROJECT_MULTI,
    steps: 'sliceError',
  },
  'multi-all-fail': {
    results: () => multiResults({}, { [SHOP]: { fail: 'broken shop' }, [API]: { fail: 'broken api' } }),
    localStorage: shows(SHOP, API),
    project: PROJECT_MULTI,
    steps: 'load',
  },
  'multi-toggle': { results: () => multiResults(), project: PROJECT_MULTI, steps: 'multiToggle' },
  'multi-details': { results: () => multiResults(), localStorage: shows(SHOP, API), project: PROJECT_MULTI, steps: 'multiDetails' },
  'multi-branches': { results: () => multiResults(), localStorage: shows(SHOP, API), project: PROJECT_MULTI, steps: 'multiBranches' },

  // Interactions.
  details: { results: () => baseResults(MERGES), steps: 'details' },
  'details-docked': {
    results: () => baseResults(MERGES, { getGitGraphGlobalPreferences: ok({ ok: true, preferences: { commitDetailsView: { location: 'docked', autoCenter: false }, fileViewType: 'list' } }) }),
    steps: 'detailsDocked',
  },
  'details-error': {
    results: () => baseResults(LINEAR, { getGitGraphCommitDetail: ok({ ok: false, error: 'bad object <x>' }) }),
    steps: 'detailsError',
  },
  'details-rich': {
    results: () =>
      baseResults(LINEAR, {
        getGitGraphAvatarUrl: ok({ ok: true, url: 'https://avatars.example.com/u/1' }),
        getGitGraphRepoConfig: ok({ ok: true, config: { trustedExternalConfig: true, issueLinking: { regex: '#(\\d+)', url: 'https://example.com/issues/$1' }, fetchAvatars: true, showSignatureStatus: true } }),
      }),
    steps: 'detailsRich',
  },
  'file-open': { results: () => baseResults(LINEAR), steps: 'fileOpen' },
  keyboard: { results: () => baseResults(MERGES), steps: 'arrows' },
  find: { results: () => baseResults(LINEAR), steps: 'find' },
  'find-open-details': { results: () => baseResults(LINEAR), steps: 'findDetails' },
  'load-more': {
    results: () => baseResults(LONG, { getGitGraphGlobalPreferences: ok({ ok: true, preferences: { initialLoad: 5, loadMore: 4 } }) }),
    steps: 'loadMore',
  },
  'load-more-manual': {
    results: () => baseResults(LONG, { getGitGraphGlobalPreferences: ok({ ok: true, preferences: { initialLoad: 5, loadMore: 4, loadMoreAutomatically: false } }) }),
    steps: 'loadMoreButton',
  },
  'load-more-multi': {
    results: () =>
      multiResults({
        getProjectGitGraph: graphByRepo({ [SHOP]: graphOf(LINEAR), [API]: graphOf(API_LONG), [ASSETS]: graphOf([]) }),
        getGitGraphCommitDetail: detailOf([...LINEAR, ...API_LONG]),
        getGitGraphGlobalPreferences: ok({ ok: true, preferences: { initialLoad: 100, loadMore: 10 } }),
      }),
    localStorage: shows(SHOP, API),
    project: PROJECT_MULTI,
    steps: 'loadMoreMulti',
  },
  refresh: { results: () => baseResults(LINEAR, {}, { uncommitted: UNCOMMITTED }), steps: 'refresh' },
  'refresh-multi': { results: () => multiResults(), localStorage: shows(SHOP, API), project: PROJECT_MULTI, steps: 'refreshMulti' },
  stale: { results: () => baseResults(LINEAR), steps: 'stale' },
  'context-menus': { results: () => baseResults(BRANCHES, {}, { stashes: STASHES, uncommitted: UNCOMMITTED }), steps: 'contextMenus' },
  selection: { results: () => baseResults(MERGES), steps: 'selection' },
  compare: { results: () => baseResults(MERGES), steps: 'compare' },
  'column-header': { results: () => baseResults(LINEAR), steps: 'columnHeader' },
  'branches-menu': { results: () => baseResults(BRANCHES), steps: 'branchesMenu' },
  settings: { results: () => baseResults(LINEAR), steps: 'settings' },
  'fetch-progress': { results: () => baseResults(LINEAR), steps: 'fetchProgress' },
  'commit-button': { results: () => baseResults(LINEAR, {}, { uncommitted: UNCOMMITTED }), steps: 'commitButton' },
  'double-click': { results: () => baseResults(BRANCHES), steps: 'doubleClick' },
  'column-resize': { results: () => baseResults(LINEAR), steps: 'columnResize' },
};
