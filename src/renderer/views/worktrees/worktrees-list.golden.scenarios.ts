// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The made-up data of worktrees-list.golden.test.tsx: the legacy functions' shapes, the repositories, the
// sessions that run in them and the cases of the list.
import { render } from '@testing-library/react';
import type { ReactElement } from 'react';
import { golden } from '../../../../testing/golden-api';
import { setPageSessions } from '../../../../testing/worktrees-page';
import { unchecked } from '../../../../testing/stand-in';
import { WT_FILTERS, WT_SORT_ORDERS } from './worktrees-list';
import type {
  LiveByPath, LiveSession, Worktree, WorktreeRepo, WorktreeSettings, WorktreesProject, WorktreesState, WtEnv, WtNotice,
} from './worktrees-list';

/** The legacy functions the test calls, with the shapes this view gives them. */
export interface LegacyApi {
  wtListHtml(project: WorktreesProject, state: WorktreesState): string;
  wtRowHtml(wt: Worktree, key: string, live: LiveSession[], repo: WorktreeRepo | null, order: string): string;
  wtSortWorktrees(worktrees: Worktree[], order: string): Worktree[];
  wtFilterMatches(wt: Worktree, filter: string, running: LiveByPath | null): boolean;
  wtMatches(wt: Worktree, query: string): boolean;
  wtVisibleRepositories(repos: WorktreeRepo[], query: string, order: string, filter: string, running: LiveByPath | null): { repo: WorktreeRepo; worktrees: Worktree[] }[];
  wtSessionsByWorktree(repos: WorktreeRepo[]): LiveByPath;
  wtBadgesHtml(wt: Worktree): string;
  wtTimeHtml(wt: Worktree, order: string): string;
  wtStatusHtml(wt: Worktree, live: LiveSession[] | undefined, order: string): string;
  wtLiveButtonHtml(live: LiveSession[]): string;
  wtSessionTitle(session: LiveSession): string;
  wtSessionActivity(session: LiveSession): string;
  wtSessionHint(session: LiveSession): string;
  wtRunningSessionItems(live: LiveSession[]): { label: string; icon: string; hint: string }[];
  wtRowPath(wt: Worktree, repo: WorktreeRepo | null): string;
  wtCanShowChanges(wt: Worktree): boolean;
  wtChangesButtonHtml(wt: Worktree): string;
  wtShortPath(p: string): string;
  wtNoticeHtml(notice: WtNotice | null): string;
  wtSummaryText(repos: WorktreeRepo[]): string;
  wtLabel(wt: Worktree): string;
  wtPlural(n: number, word: string): string;
  wtOpenLabel(): string;
  wtOpenIcon(size: number): string;
  wtShownGroups(state: WorktreesState): WorktreeRepo[];
  wtGroupKey(group: WorktreeRepo): string;
  wtGroupSelected(group: WorktreeRepo, paths: string[]): boolean;
  wtTabRepos(groups: WorktreeRepo[]): unknown;
  wtTabSelection(state: WorktreesState): unknown;
  wtGroupColors(project: WorktreesProject, state: WorktreesState): Record<string, string>;
  WT_SORT_ORDERS: [string, string][];
  WT_FILTERS: [string, string, string][];
  WT_START_OPTIONS: [string, string][];
  WT_KIND_LABELS: Record<string, string>;
  WT_KIND_HELP: Record<string, string>;
  WT_ACTIVITY_LABELS: Record<string, string>;
  WT_ACTIVITY_ORDER: string[];
  PICONS: Record<string, (size?: number) => string>;
  WT_ICONS: Record<string, (size?: number) => string>;
  setHome(dir: string): void;
}

export const EXPORTS = [
  'wtListHtml', 'wtRowHtml', 'wtSortWorktrees', 'wtFilterMatches', 'wtMatches', 'wtVisibleRepositories', 'wtSessionsByWorktree',
  'wtBadgesHtml', 'wtTimeHtml', 'wtStatusHtml', 'wtLiveButtonHtml', 'wtSessionTitle', 'wtSessionActivity', 'wtSessionHint',
  'wtRunningSessionItems', 'wtRowPath', 'wtCanShowChanges', 'wtChangesButtonHtml', 'wtShortPath', 'wtNoticeHtml', 'wtSummaryText',
  'wtLabel', 'wtPlural', 'wtOpenLabel', 'wtOpenIcon', 'wtShownGroups', 'wtGroupKey', 'wtGroupSelected', 'wtTabRepos', 'wtTabSelection',
  'wtGroupColors', 'WT_SORT_ORDERS', 'WT_FILTERS', 'WT_START_OPTIONS', 'WT_KIND_LABELS', 'WT_KIND_HELP', 'WT_ACTIVITY_LABELS',
  'WT_ACTIVITY_ORDER', 'PICONS', 'WT_ICONS',
];

// --- Fixtures: made-up demo data ---

export const NOW = Date.UTC(2026, 0, 1, 15, 30);
const ago = (minutes: number) => NOW - minutes * 60_000;

export const HOME = '/home/demo';
export const SHOP = `${HOME}/projects/shop`;
export const API = `${HOME}/projects/api`;
const LIB = `${HOME}/projects/lib`;
export const PKG = `${HOME}/projects/mono/pkg`;

function wt(fields: Partial<Worktree> & { path: string }): Worktree {
  return { exists: true, attached: false, kind: 'classic', ...fields };
}

export const shopWorktrees: Worktree[] = [
  wt({ path: SHOP, branch: 'main', isMain: true, kind: 'main', attached: true, dirty: false, ahead: 0, behind: 0, modified: ago(30), created: ago(90_000) }),
  wt({
    path: `${SHOP}.worktrees/feat-cart`, attachedPath: `${HOME}/links/shop-feat`, branch: 'feat/cart', dirty: true, ahead: 2, behind: 1,
    modified: ago(5), created: ago(3000), lastCommit: { time: ago(60), subject: 'Add cart <total> & "tax"' },
  }),
  wt({ path: `${SHOP}/.claude/worktrees/fix-login`, branch: 'fix-login', kind: 'claude', attached: true, dirty: false, ahead: 3, modified: ago(200), created: ago(2000) }),
  wt({
    path: `${HOME}/.codex/worktrees/ab12/shop`, branch: null, head: 'abcdef1234567890', detached: true, kind: 'codex', locked: true,
    lockReason: 'in use by <ci> & "bot"', dirty: null, modified: null, created: ago(500), lastCommit: { time: ago(3000), subject: 'Wip' },
  }),
  wt({ path: `${SHOP}.worktrees/sa-1`, branch: 'sa/ten-days', kind: 'axiboard', attached: true, dirty: true, ahead: 0, behind: 0, modified: ago(20_000), created: ago(30_000) }),
  wt({ path: `${SHOP}.worktrees/gone`, branch: 'old/gone', exists: false, prunableReason: 'gitdir file points to non-existent location', dirty: null }),
  wt({ path: `${SHOP}.worktrees/locked-quiet`, branch: 'review-9', locked: true, dirty: false, modified: ago(70), created: ago(70) }),
  wt({ path: `${HOME}/projects/shop.git`, bare: true, branch: null, kind: 'other' }),
  wt({ path: '/srv/demo/elsewhere/shop-hotfix', branch: 'hotfix/it-2', kind: 'other', dirty: false, behind: 4, modified: ago(2 * 24 * 60), created: ago(5 * 24 * 60) }),
  wt({ path: `${SHOP}.worktrees/Feat-10`, branch: 'feat/10', dirty: false, modified: ago(8), created: ago(9) }),
  wt({ path: `${SHOP}.worktrees/feat-9`, branch: 'feat/9', dirty: false, modified: ago(8), created: ago(2000) }),
];

export const repoShop: WorktreeRepo = { id: `${SHOP}/.git`, name: 'shop', mainPath: SHOP, attachedFolders: [SHOP], worktrees: shopWorktrees };
export const repoApi: WorktreeRepo = {
  id: `${API}/.git`, name: 'api', mainPath: API, attachedFolders: [API],
  worktrees: [
    wt({ path: API, branch: 'main', isMain: true, kind: 'main', attached: true, dirty: true, ahead: 1, modified: ago(3), created: ago(10_000) }),
    wt({ path: `${API}.worktrees/v2`, branch: 'v2', dirty: false, modified: ago(1500), created: ago(1400) }),
  ],
};
const repoLibBroken: WorktreeRepo = { id: `${LIB}/.git`, name: 'lib', mainPath: `${LIB}.git`, attachedFolders: [LIB], worktrees: [], error: 'fatal: not a git <repository> & "more"' };
const repoNested: WorktreeRepo = {
  id: `${PKG}/.git`, name: 'pkg', mainPath: PKG, nested: true, attachedFolders: [],
  worktrees: [wt({ path: PKG, branch: 'trunk', isMain: true, kind: 'main', dirty: false, modified: ago(100), created: ago(200) })],
};

export const project: WorktreesProject = { folders: [{ path: SHOP }, { path: API }, { path: LIB }], root: `${HOME}/projects` };

export interface FixtureSession extends LiveSession {
  runtime: string;
  fixtureActivity?: string;
}

export const SESSIONS: Record<string, FixtureSession> = {
  s1: { sessionId: 's1', runtime: 'claude', projectPath: `${SHOP}.worktrees/feat-cart/src`, name: 'Fix <cart> total', modified: ago(2).toString(), fixtureActivity: 'attention' },
  s2: { sessionId: 's2', runtime: 'codex', projectPath: SHOP, name: null, aiTitle: null, summary: 'Refactor checkout', modified: new Date(ago(120)).toISOString(), fixtureActivity: 'running' },
  s3: { sessionId: 's3', runtime: 'claude', projectPath: `${SHOP}.worktrees/feat-cart`, name: null, aiTitle: 'Implement the following plan: Cart <b>totals</b>', created: new Date(ago(900)).toISOString(), fixtureActivity: 'ready' },
  s4: { sessionId: 's4', runtime: 'opencode', projectPath: `${SHOP}/.claude/worktrees/fix-login`, name: 'Login', fixtureActivity: 'idle' },
  s5: { sessionId: 's5', runtime: 'claude', projectPath: `${HOME}/links/shop-feat/pkg`, name: 'Through a symlink', modified: new Date(ago(3000)).toISOString() },
  s6: { sessionId: 's6', runtime: 'claude', projectPath: null, name: 'No folder' },
  s7: { sessionId: 's7', runtime: 'claude', projectPath: '/srv/demo-elsewhere', name: 'Elsewhere' },
  s8: { sessionId: 's8', runtime: 'claude', projectPath: API, name: '', summary: '', fixtureActivity: 'subagent' },
  s9: { sessionId: 's9', runtime: 'claude', projectPath: SHOP, name: 'Not running', fixtureActivity: 'running' },
};
const ACTIVE = ['s1', 's2', 's3', 's4', 's5', 's6', 's7', 's8', 'ghost'];

export function setGlobals({ sessions = true, platform = 'darwin', changesApi = true, active = 's2' }: { sessions?: boolean; platform?: string; changesApi?: boolean; active?: string | null } = {}) {
  if (sessions) {
    Reflect.set(globalThis, 'activePtyIds', new Set(ACTIVE));
    Reflect.set(globalThis, 'sessionMap', new Map(Object.entries(SESSIONS)));
    setPageSessions({ active: new Set(ACTIVE), sessions: new Map(Object.entries(SESSIONS)), activeId: active });
  } else {
    Reflect.deleteProperty(globalThis, 'activePtyIds');
    Reflect.deleteProperty(globalThis, 'sessionMap');
    setPageSessions({ active: null, sessions: null, activeId: active });
  }
  Reflect.set(globalThis, 'activeSessionId', active);
  Reflect.set(window, 'api', changesApi ? { platform, getWorktreeChanges: () => Promise.resolve({}) } : { platform });
}

export const allRepos = [repoShop, repoApi, repoLibBroken, repoNested];
export const allWorktrees = allRepos.flatMap(repo => repo.worktrees ?? []);
export const ORDERS = WT_SORT_ORDERS.map(([key]) => key);
export const FILTERS = WT_FILTERS.map(([key]) => key);
export const QUERIES = ['', 'feat', 'FEAT', ' feat ', 'shop', 'api', 'locked', 'missing', 'project', 'claude', 'abcdef', 'in use', 'zzz-nothing', 'main', '10', '.worktrees'];

/** An environment of a case: its name, what the list is told, and the machine the legacy side runs on. */
type EnvCase = [string, WtEnv, { platform?: string; changesApi?: boolean; home?: string }];

const DEFAULT_ENV: EnvCase = ['default', {}, {}];
const HOME_ENV: EnvCase = ['home', { homeDir: HOME }, { home: HOME }];
const WIN_ENV: EnvCase = ['win', { homeDir: HOME, platform: 'win32' }, { platform: 'win32', home: HOME }];
const NOCHANGES_ENV: EnvCase = ['nochanges', { hasChangesApi: false }, { changesApi: false }];

export const ENVS: EnvCase[] = [DEFAULT_ENV, HOME_ENV, WIN_ENV, NOCHANGES_ENV];

export const shopApi = { selectedRepo: SHOP, selectedRepos: [SHOP, API] };
const withSettings = (sortOrder?: string, collapsedGroups?: string[]) => ({ settings: unchecked<WorktreeSettings>({ sortOrder, collapsedGroups }) });

export const LIST_CASES: [string, WorktreesState, EnvCase][] = [
  ['no repositories', { repositories: [], query: '', filter: 'all' }, DEFAULT_ENV],
  ['repositories null', { repositories: null, query: '', filter: 'all' }, DEFAULT_ENV],
  ['one repository', { repositories: [repoShop], query: '', filter: 'all' }, DEFAULT_ENV],
  ['one repository home', { repositories: [repoShop], query: '', filter: 'all' }, HOME_ENV],
  ['one repository no changes api', { repositories: [repoShop], query: '', filter: 'all' }, NOCHANGES_ENV],
  ['no settings', { repositories: [repoShop], query: '', filter: 'all', settings: null }, DEFAULT_ENV],
  ...ORDERS.map((order): [string, WorktreesState, EnvCase] => [`order ${order}`, { repositories: [repoShop], query: '', filter: 'all', ...withSettings(order) }, HOME_ENV]),
  ...FILTERS.map((filter): [string, WorktreesState, EnvCase] => [`filter ${filter}`, { repositories: [repoShop, repoApi], ...shopApi, query: '', filter }, DEFAULT_ENV]),
  ...QUERIES.map((query): [string, WorktreesState, EnvCase] => [`query ${JSON.stringify(query)}`, { repositories: [repoShop, repoApi], ...shopApi, query, filter: 'all' }, DEFAULT_ENV]),
  ['query and filter', { repositories: [repoShop], query: 'feat', filter: 'claude' }, DEFAULT_ENV],
  ['query and filter with matches', { repositories: [repoShop], query: 'feat', filter: 'changes' }, DEFAULT_ENV],
  ['query <b> and filter', { repositories: [repoShop], query: '<b>"x"', filter: 'codex' }, DEFAULT_ENV],
  ['query <b> alone', { repositories: [repoShop], query: '<b>"x"', filter: 'all' }, DEFAULT_ENV],
  ['unknown filter', { repositories: [repoShop], query: 'zzz', filter: 'bogus' }, DEFAULT_ENV],
  ['several repositories', { repositories: allRepos, selectedRepo: SHOP, selectedRepos: [SHOP, API, `${PKG}/.git`, LIB], query: '', filter: 'all', ...withSettings('nameAsc') }, HOME_ENV],
  ['several repositories, one shown', { repositories: allRepos, selectedRepo: API, selectedRepos: [API], query: '', filter: 'all' }, DEFAULT_ENV],
  ['several repositories, none selected', { repositories: allRepos, query: '', filter: 'all' }, DEFAULT_ENV],
  ['several repositories, nowhere', { repositories: allRepos, selectedRepo: '/nowhere', selectedRepos: ['/x'], query: '', filter: 'all' }, DEFAULT_ENV],
  ['error repository alone', { repositories: [repoLibBroken], query: '', filter: 'all' }, DEFAULT_ENV],
  ['error repository with another', { repositories: [repoLibBroken, repoApi], selectedRepo: LIB, selectedRepos: [LIB, API], query: '', filter: 'all' }, DEFAULT_ENV],
  ['error repository filtered', { repositories: [repoLibBroken, repoApi], selectedRepo: LIB, selectedRepos: [LIB, API], query: '', filter: 'locked' }, DEFAULT_ENV],
  ['collapsed', { repositories: [repoShop, repoApi], ...shopApi, query: '', filter: 'all', ...withSettings('default', [repoShop.id]) }, DEFAULT_ENV],
  ['collapsed but searching', { repositories: [repoShop, repoApi], ...shopApi, query: 'v2', filter: 'all', ...withSettings('default', [repoShop.id, repoApi.id]) }, DEFAULT_ENV],
  ['collapsed but filtering', { repositories: [repoShop, repoApi], ...shopApi, query: '', filter: 'changes', ...withSettings('default', [repoShop.id, repoApi.id]) }, DEFAULT_ENV],
  ['all collapsed', { repositories: [repoShop, repoApi], ...shopApi, query: '', filter: 'all', ...withSettings('default', [repoShop.id, repoApi.id]) }, DEFAULT_ENV],
  ['windows file manager', { repositories: [repoShop], query: '', filter: 'all' }, WIN_ENV],
  ['query names a repository', { repositories: [repoShop, repoApi], ...shopApi, query: 'api', filter: 'unpushed' }, DEFAULT_ENV],
  ['repository without worktrees key', { repositories: [{ id: 'x/.git', name: 'bare', mainPath: '/home/demo/bare' }], query: '', filter: 'all' }, DEFAULT_ENV],
];

/** Without a session source (no app shell) the list is the same but for the running buttons: a few cases show it. */
export const IDLE_CASES = ['no repositories', 'one repository', 'filter running', 'several repositories', 'order modifiedDesc'];

export const NOTICES: [string, WtNotice | null][] = [
  ['none', null],
  ['busy', { kind: 'busy', text: 'Creating <feat> worktree...' }],
  ['info', { kind: 'info', text: 'Removed 2 worktrees & "left" one' }],
  ['info output', { kind: 'info', text: 'Pruned', output: 'Removing worktrees/gone: gitdir <missing>\n& more' }],
  ['error', { kind: 'error', text: 'git failed' }],
  ['error output', { kind: 'error', text: 'git failed', output: "fatal: 'x' already exists\n  second line" }],
  ['busy output', { kind: 'busy', text: 'Working', output: 'log' }],
  ['empty output', { kind: 'error', text: 'Failed', output: '' }],
];

/** From the first `start` up to and including the first `end` after it. */
export function block(source: string, start: string, end: string): string {
  const from = source.indexOf(start);
  if (from < 0) throw new Error(`${start} not found`);
  const to = source.indexOf(end, from);
  return source.slice(from, to + end.length);
}

export function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

export const norm = (node: Node) => golden.normalizeHtml(node, { inner: true });

export function renderedHtml(element: ReactElement): string {
  const { container, unmount } = render(element);
  const out = norm(container);
  unmount();
  return out;
}
