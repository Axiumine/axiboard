// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Worktrees tab's list (its HTML-building
// part) against its React twin: the same canned data gives the same helpers'
// results and the same markup (normalized). The legacy functions are loaded as
// classic scripts into this jsdom window; their outputs are the goldens in
// testing/golden/r7/__goldens__/worktrees-*.json, which the React output is
// compared with (matchGolden), so they outlive the legacy file: without it
// the test runs against the goldens alone.
// Run: npx vitest run src/renderer/views/worktrees/worktrees-list
/// <reference types="node" />
process.env.TZ = 'UTC';

import { afterAll, beforeAll, describe, expect, test, vi } from 'vitest';
import { render } from '@testing-library/react';
import path from 'node:path';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import { Badges, LiveButton, Notice, Status, WorktreeRow, WorktreesList } from './WorktreesList';
import { cleanDisplayName } from '../../ui/utils';
import { PICONS, WT_ICONS } from './worktrees-icons';
import * as twin from './worktrees-list';
import { pageDeps } from './page-deps';
import { pointPage, resetWorktreesPage, setPageSessions } from '../../../../testing/worktrees-page';
import type {
  LiveByPath, LiveSession, Worktree, WorktreeRepo, WorktreesProject, WorktreesState, WtEnv, WtNotice,
} from './worktrees-list';

// Slow, not racy: the file renders every worktree in every env and order, on both sides,
// synchronously (~0.4 s for the rows alone on an idle machine). With the whole suite running
// beside it on a loaded machine, that passed vitest's 5 s default; the work is the same.
vi.setConfig({ testTimeout: 30_000, hookTimeout: 30_000 });

const require = createRequire(import.meta.url);
// eslint-disable-next-line @typescript-eslint/no-require-imports
const golden = require('../../../../testing/golden/index.js');

const GOLDENS = path.join(import.meta.dirname, '../../../../testing/golden/r7/__goldens__');
const LEGACY_DIR = path.join(import.meta.dirname, '../../legacy');
// R23a: a helper the pages no longer load is read from testing/classic.
const { legacyOrClassic } = createRequire(import.meta.url)('../../../../testing/classic/pages.js') as { legacyOrClassic(dir: string, ...parts: string[]): string };
// WORKTREES_GOLDENS_ONLY=1 runs the goldens alone, as when the legacy file is gone.
const hasLegacy = fs.existsSync(legacyOrClassic(LEGACY_DIR, 'project-worktrees-view.js')) && process.env.WORKTREES_GOLDENS_ONLY !== '1';

// --- The legacy functions, loaded as classic scripts ---

/** The legacy functions the test calls, with the shapes this view gives them. */
interface LegacyApi {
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

const read = (file: string) => fs.readFileSync(legacyOrClassic(LEGACY_DIR, file), 'utf8');

/** From the first `start` up to and including the first `end` after it. */
function block(source: string, start: string, end: string): string {
  const from = source.indexOf(start);
  if (from < 0) throw new Error(`${start} not found`);
  const to = source.indexOf(end, from);
  return source.slice(from, to + end.length);
}

const EXPORTS = [
  'wtListHtml', 'wtRowHtml', 'wtSortWorktrees', 'wtFilterMatches', 'wtMatches', 'wtVisibleRepositories', 'wtSessionsByWorktree',
  'wtBadgesHtml', 'wtTimeHtml', 'wtStatusHtml', 'wtLiveButtonHtml', 'wtSessionTitle', 'wtSessionActivity', 'wtSessionHint',
  'wtRunningSessionItems', 'wtRowPath', 'wtCanShowChanges', 'wtChangesButtonHtml', 'wtShortPath', 'wtNoticeHtml', 'wtSummaryText',
  'wtLabel', 'wtPlural', 'wtOpenLabel', 'wtOpenIcon', 'wtShownGroups', 'wtGroupKey', 'wtGroupSelected', 'wtTabRepos', 'wtTabSelection',
  'wtGroupColors', 'WT_SORT_ORDERS', 'WT_FILTERS', 'WT_START_OPTIONS', 'WT_KIND_LABELS', 'WT_KIND_HELP', 'WT_ACTIVITY_LABELS',
  'WT_ACTIVITY_ORDER', 'PICONS', 'WT_ICONS',
];

function loadLegacy(): LegacyApi {
  // The scripts that put themselves on window.
  for (const file of ['session-config.js', 'repo-colors.js', 'repo-selection.js']) window.eval(read(file));
  const view = read('project-worktrees-view.js');
  const projects = read('projects-view.js');
  // lexical declarations of one eval are not seen by the next: one program.
  const program = [
    read('utils.js'),
    block(projects, 'const PICONS = {', '\n};\n'),
    block(projects, 'function pathBasename(', '\n}\n'),
    block(projects, 'function isPathInside(', '\n}\n'),
    block(projects, 'function sessionTitle(', '\n}\n'),
    // sessionActivity and cliIcon read the live app's state: stand-ins that read what the fixture says.
    'function sessionActivity(session) { return session.fixtureActivity || ""; }',
    'function cliIcon(session, size) { return `<i data-cli="${session.runtime}" data-size="${size}"></i>`; }',
    read('git-repo-tabs.js'),
    // up to the focus listener and the module.exports block
    view.slice(0, view.indexOf('// A worktree made outside the app')),
    `;window.__legacy = { ${EXPORTS.join(', ')}, setHome: (dir) => { wtHomeDir = dir; } };`,
  ].join('\n');
  window.eval(program);
  return (window as unknown as { __legacy: LegacyApi }).__legacy;
}

/**
 * What the page gives the view besides its own code: the icons (ICONS with the
 * action icons), and the session helpers of projects-view.js and the app shell, as
 * stand-ins that read what the fixtures say. In both modes.
 */
function installPage() {
  for (const file of ['action-icons.js', 'icons.js']) window.eval(read(file));
  Reflect.set(window, 'sessionTitle', (session: LiveSession) => (cleanDisplayName(session.name || session.aiTitle || session.summary) || 'New session'));
  Reflect.set(window, 'sessionActivity', (session: FixtureSession) => session.fixtureActivity || '');
  Reflect.set(window, 'cliIcon', (session: FixtureSession, size: number) => `<i data-cli="${session.runtime}" data-size="${size}"></i>`);
  // The twin reads them through the view's page seams.
  pointPage('sessionTitle', (session) => (cleanDisplayName((session as LiveSession).name || (session as LiveSession).aiTitle || (session as LiveSession).summary) || 'New session'));
  pointPage('sessionActivity', (session) => (session as FixtureSession).fixtureActivity || '');
  pointPage('cliIcon', (session, size) => `<i data-cli="${(session as FixtureSession).runtime}" data-size="${size}"></i>`);
}

// --- Fixtures: made-up demo data ---

const NOW = Date.UTC(2026, 0, 1, 15, 30);
const ago = (minutes: number) => NOW - minutes * 60_000;

const HOME = '/home/demo';
const SHOP = `${HOME}/projects/shop`;
const API = `${HOME}/projects/api`;
const LIB = `${HOME}/projects/lib`;
const PKG = `${HOME}/projects/mono/pkg`;

function wt(fields: Partial<Worktree> & { path: string }): Worktree {
  return { exists: true, attached: false, kind: 'classic', ...fields };
}

const shopWorktrees: Worktree[] = [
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

const repoShop: WorktreeRepo = { id: `${SHOP}/.git`, name: 'shop', mainPath: SHOP, attachedFolders: [SHOP], worktrees: shopWorktrees };
const repoApi: WorktreeRepo = {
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

const project: WorktreesProject = { folders: [{ path: SHOP }, { path: API }, { path: LIB }], root: `${HOME}/projects` };

interface FixtureSession extends LiveSession {
  runtime: string;
  fixtureActivity?: string;
}

const SESSIONS: Record<string, FixtureSession> = {
  s1: { sessionId: 's1', runtime: 'claude', projectPath: `${SHOP}.worktrees/feat-cart/src`, name: 'Fix <cart> total', modified: ago(2).toString(), fixtureActivity: 'attention' },
  s2: { sessionId: 's2', runtime: 'codex', projectPath: SHOP, name: null, aiTitle: null, summary: 'Refactor checkout', modified: new Date(ago(120)).toISOString(), fixtureActivity: 'running' },
  s3: { sessionId: 's3', runtime: 'claude', projectPath: `${SHOP}.worktrees/feat-cart`, name: null, aiTitle: 'Implement the following plan: Cart <b>totals</b>', created: new Date(ago(900)).toISOString(), fixtureActivity: 'ready' },
  s4: { sessionId: 's4', runtime: 'opencode', projectPath: `${SHOP}/.claude/worktrees/fix-login`, name: 'Login', fixtureActivity: 'idle' },
  s5: { sessionId: 's5', runtime: 'claude', projectPath: `${HOME}/links/shop-feat/pkg`, name: 'Through a symlink', modified: new Date(ago(3000)).toISOString() },
  s6: { sessionId: 's6', runtime: 'claude', projectPath: null, name: 'No folder' },
  s7: { sessionId: 's7', runtime: 'claude', projectPath: '/tmp/demo-elsewhere', name: 'Elsewhere' },
  s8: { sessionId: 's8', runtime: 'claude', projectPath: API, name: '', summary: '', fixtureActivity: 'subagent' },
  s9: { sessionId: 's9', runtime: 'claude', projectPath: SHOP, name: 'Not running', fixtureActivity: 'running' },
};
const ACTIVE = ['s1', 's2', 's3', 's4', 's5', 's6', 's7', 's8', 'ghost'];

function setGlobals({ sessions = true, platform = 'darwin', changesApi = true, active = 's2' }: { sessions?: boolean; platform?: string; changesApi?: boolean; active?: string | null } = {}) {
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

// --- Plumbing ---

const clone = <T,>(value: T): T => JSON.parse(JSON.stringify(value)) as T;
const norm = (node: Node) => golden.normalizeHtml(node, { inner: true }) as string;

/** The legacy markup, normalized: put into a div of this document. */
function normalizedString(html: string): string {
  const div = document.createElement('div');
  div.innerHTML = html;
  return norm(div);
}

function renderedHtml(element: React.ReactElement): string {
  const { container, unmount } = render(element);
  const out = norm(container);
  unmount();
  return out;
}

let legacy: LegacyApi | null = null;
const spies: { mockRestore(): void }[] = [];

beforeAll(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(NOW);
  // The same text on every machine.
  const toLocaleString = Date.prototype.toLocaleString;
  spies.push(vi.spyOn(Date.prototype, 'toLocaleString').mockImplementation(function (this: Date) {
    return toLocaleString.call(this, 'en-US', { timeZone: 'UTC' });
  }));
  installPage();
  setGlobals();
  if (hasLegacy) legacy = loadLegacy();
});

afterAll(() => {
  for (const spy of spies) spy.mockRestore();
  vi.useRealTimers();
  for (const name of ['activePtyIds', 'sessionMap', 'activeSessionId', '__legacy', 'sessionTitle', 'sessionActivity', 'cliIcon', 'ICONS']) Reflect.deleteProperty(globalThis, name);
  resetWorktreesPage();
});

/** Legacy output as a golden (written when missing), the twin's compared with it, and with the legacy output itself. */
function check(name: string, legacyOut: (() => unknown) | null, twinOut: () => unknown) {
  const actual = twinOut();
  if (legacy && legacyOut) {
    const expected = legacyOut();
    expect(actual).toEqual(expected);
    golden.expectGolden(name, expected, { dir: GOLDENS });
  }
  golden.matchGolden(name, actual, { dir: GOLDENS });
}

const L = (): LegacyApi => {
  if (!legacy) throw new Error('the legacy view is not loaded');
  return legacy;
};

const allRepos = [repoShop, repoApi, repoLibBroken, repoNested];
const allWorktrees = allRepos.flatMap(repo => repo.worktrees ?? []);
const ORDERS = twin.WT_SORT_ORDERS.map(([key]) => key);
const FILTERS = twin.WT_FILTERS.map(([key]) => key);
const QUERIES = ['', 'feat', 'FEAT', ' feat ', 'shop', 'api', 'locked', 'missing', 'project', 'claude', 'abcdef', 'in use', 'zzz-nothing', 'main', '10', '.worktrees'];

// --- Helpers ---

describe('constants', () => {
  test('are the legacy ones', () => {
    const out = {
      sortOrders: twin.WT_SORT_ORDERS, filters: twin.WT_FILTERS, start: twin.WT_START_OPTIONS, kindLabels: twin.WT_KIND_LABELS,
      kindHelp: twin.WT_KIND_HELP, activityLabels: twin.WT_ACTIVITY_LABELS, activityOrder: twin.WT_ACTIVITY_ORDER,
    };
    check('worktrees-constants', () => ({
      sortOrders: L().WT_SORT_ORDERS, filters: L().WT_FILTERS, start: L().WT_START_OPTIONS, kindLabels: L().WT_KIND_LABELS,
      kindHelp: L().WT_KIND_HELP, activityLabels: L().WT_ACTIVITY_LABELS, activityOrder: L().WT_ACTIVITY_ORDER,
    }), () => out);
  });

  test('the icons are the same strings', () => {
    const icons = (all: Record<string, (size?: number) => string>, prefix: string) => Object.keys(all).map(name => [`${prefix}.${name}`, all[name](13)]);
    const mine = Object.fromEntries([...icons(PICONS, 'PICONS'), ...icons(WT_ICONS, 'WT_ICONS')]);
    if (legacy) {
      for (const size of [9, 10, 11, 12, 14]) {
        for (const name of Object.keys(PICONS) as (keyof typeof PICONS)[]) expect(PICONS[name](size), name).toBe(L().PICONS[name](size));
        for (const name of Object.keys(WT_ICONS) as (keyof typeof WT_ICONS)[]) expect(WT_ICONS[name](size), name).toBe(L().WT_ICONS[name](size));
      }
      golden.expectGolden('worktrees-icons', Object.fromEntries([...icons(L().PICONS, 'PICONS').filter(([n]) => n in mine), ...icons(L().WT_ICONS, 'WT_ICONS')]), { dir: GOLDENS });
    }
    expect(Object.keys(WT_ICONS)).toEqual(['lock', 'unlock', 'copy', 'merge', 'prune', 'move', 'wrench', 'link', 'unlink', 'gitGraph', 'sliders']);
    golden.matchGolden('worktrees-icons', mine, { dir: GOLDENS });
  });
});

describe('pure helpers', () => {
  test('wtLabel, wtPlural, wtSummaryText, wtGroupKey', () => {
    const run = (h: Pick<LegacyApi, 'wtLabel' | 'wtPlural' | 'wtSummaryText' | 'wtGroupKey'>) => ({
      labels: allWorktrees.map(h.wtLabel),
      plural: [0, 1, 2, 11].map(n => h.wtPlural(n, 'commit')),
      summary: [[], [repoShop], [repoShop, repoApi], allRepos].map(repos => h.wtSummaryText(repos)),
      summaryNull: h.wtSummaryText(null as unknown as WorktreeRepo[]),
      keys: allRepos.map(h.wtGroupKey),
    });
    check('worktrees-labels', legacy ? () => run(L()) : null, () => run(twin));
  });

  test('wtSortWorktrees: every order, the main one stays first', () => {
    const run = (h: Pick<LegacyApi, 'wtSortWorktrees'>) => Object.fromEntries(allRepos.map(repo => [
      repo.name,
      Object.fromEntries([...ORDERS, 'unknown', undefined as unknown as string].map(order => [String(order), h.wtSortWorktrees(clone(repo.worktrees ?? []), order).map(w => w.path)])),
    ]));
    check('worktrees-sort', legacy ? () => run(L()) : null, () => run(twin));
    // the main worktree first, whatever the order
    for (const order of ORDERS) expect(twin.wtSortWorktrees(shopWorktrees, order)[0].isMain).toBe(true);
  });

  test('wtFilterMatches and wtMatches', () => {
    const run = (h: Pick<LegacyApi, 'wtFilterMatches' | 'wtMatches' | 'wtSessionsByWorktree'>) => {
      const running = h.wtSessionsByWorktree(allRepos);
      return {
        filters: Object.fromEntries([...FILTERS, 'bogus'].map(filter => [filter, allWorktrees.filter(w => h.wtFilterMatches(w, filter, running)).map(w => w.path)])),
        noRunning: allWorktrees.filter(w => h.wtFilterMatches(w, 'running', null)).map(w => w.path),
        queries: Object.fromEntries(QUERIES.map(q => [q, allWorktrees.filter(w => h.wtMatches(w, q.toLowerCase())).map(w => w.path)])),
      };
    };
    check('worktrees-filters', legacy ? () => run(L()) : null, () => run(twin));
  });

  test('wtVisibleRepositories: query x order x filter', () => {
    const run = (h: Pick<LegacyApi, 'wtVisibleRepositories' | 'wtSessionsByWorktree'>) => {
      const running = h.wtSessionsByWorktree(allRepos);
      const out: Record<string, unknown> = {};
      for (const query of QUERIES) {
        for (const filter of [...FILTERS, undefined as unknown as string]) {
          const order = ORDERS[(QUERIES.indexOf(query) + FILTERS.indexOf(filter)) % ORDERS.length];
          out[`${JSON.stringify(query)}|${filter}|${order}`] = h.wtVisibleRepositories(clone(allRepos), query, order, filter, running).map(g => [g.repo.id, g.worktrees.map(w => w.path)]);
        }
      }
      return out;
    };
    check('worktrees-visible', legacy ? () => run(L()) : null, () => run(twin));
    expect(twin.wtVisibleRepositories(null, '', 'default')).toEqual([]);
  });

  test('wtSessionsByWorktree: the deepest worktree gets a session', () => {
    const run = (h: Pick<LegacyApi, 'wtSessionsByWorktree'>) => {
      const out: Record<string, unknown> = {};
      for (const [name, repos] of Object.entries({ all: allRepos, shop: [repoShop], api: [repoApi], none: [] as WorktreeRepo[] })) {
        out[name] = [...h.wtSessionsByWorktree(repos)].map(([p, list]) => [p, list.map(s => s.sessionId)]);
      }
      return out;
    };
    check('worktrees-sessions', legacy ? () => run(L()) : null, () => run(twin));
    setGlobals({ sessions: false });
    expect(twin.wtSessionsByWorktree(allRepos).size).toBe(0);
    if (legacy) expect(L().wtSessionsByWorktree(allRepos).size).toBe(0);
    setGlobals();
  });

  test('paths: wtShortPath, wtRowPath, wtShownGroups, tabs', () => {
    const states: WorktreesState[] = [
      { repositories: [repoShop] },
      { repositories: allRepos },
      { repositories: allRepos, selectedRepo: API },
      { repositories: allRepos, selectedRepo: SHOP, selectedRepos: [SHOP, API] },
      { repositories: allRepos, selectedRepos: [`${PKG}/.git`] },
      { repositories: allRepos, selectedRepos: ['/nowhere'] },
      { repositories: null },
    ];
    const run = (h: Pick<LegacyApi, 'wtShortPath' | 'wtRowPath' | 'wtShownGroups' | 'wtTabRepos' | 'wtTabSelection' | 'wtGroupSelected'> & { home(dir: string): void }) => {
      const out: Record<string, unknown> = {};
      for (const home of ['', HOME, `${HOME}/projects/shop`]) {
        h.home(home);
        out[`short ${home}`] = [...allWorktrees.map(w => w.path), HOME, `${HOME}x/y`, '', `${HOME}/`].map(p => h.wtShortPath(p));
        out[`row ${home}`] = allRepos.flatMap(repo => (repo.worktrees ?? []).map(w => h.wtRowPath(w, repo)));
      }
      h.home('');
      out.rowNoRepo = allWorktrees.slice(0, 4).map(w => h.wtRowPath(w, null));
      out.shown = states.map(s => h.wtShownGroups(clone(s)).map(g => g.id));
      out.tabRepos = states.map(s => h.wtTabRepos(clone(s.repositories ?? [])));
      out.tabSelection = states.map(s => h.wtTabSelection(clone(s)));
      out.selected = allRepos.map(g => h.wtGroupSelected(g, [SHOP, `${PKG}/.git`]));
      return out;
    };
    let twinHome = '';
    const twinHelpers = {
      wtShortPath: (p: string) => twin.wtShortPath(p, twinHome), wtRowPath: (w: Worktree, r: WorktreeRepo | null) => twin.wtRowPath(w, r, twinHome),
      wtShownGroups: twin.wtShownGroups, wtTabRepos: twin.wtTabRepos, wtTabSelection: twin.wtTabSelection, wtGroupSelected: twin.wtGroupSelected,
      home: (dir: string) => { twinHome = dir; },
    };
    check('worktrees-paths', legacy ? () => run({ ...L(), home: dir => L().setHome(dir) }) : null, () => run(twinHelpers));
  });

  test('colors of the repositories', () => {
    const state: WorktreesState = { repositories: allRepos };
    check('worktrees-colors', legacy ? () => L().wtGroupColors(project, clone(state)) : null, () => twin.wtGroupColors(project, clone(state)));
  });

  test('file manager and open icon', () => {
    const run = (h: Pick<LegacyApi, 'wtOpenLabel' | 'wtOpenIcon'>) => {
      const out: Record<string, unknown> = {};
      for (const platform of ['darwin', 'win32', 'linux']) {
        setGlobals({ platform });
        out[platform] = h.wtOpenLabel();
      }
      setGlobals();
      out.icon = h.wtOpenIcon(13);
      const icons = Reflect.get(window, 'ICONS');
      Reflect.deleteProperty(window, 'ICONS');
      // The twin's open icon comes from the page seam: without the new icon, the plain folder.
      const realOpenIcon = pageDeps.folderOpenIcon;
      pointPage('folderOpenIcon', (size) => PICONS.folder(size));
      out.fallback = h.wtOpenIcon(13);
      pointPage('folderOpenIcon', realOpenIcon);
      Reflect.set(window, 'ICONS', icons);
      return out;
    };
    check('worktrees-open', legacy ? () => run(L()) : null, () => run({ wtOpenLabel: () => twin.wtOpenLabel(), wtOpenIcon: twin.wtOpenIcon }));
  });

  test('sessions: title, activity, hint, menu items', () => {
    const sessions = Object.values(SESSIONS);
    const run = (h: Pick<LegacyApi, 'wtSessionTitle' | 'wtSessionActivity' | 'wtSessionHint' | 'wtRunningSessionItems'>) => {
      const out: Record<string, unknown> = {};
      for (const active of ['s2', 's1', null]) {
        setGlobals({ active });
        out[`active ${active}`] = {
          titles: sessions.map(s => h.wtSessionTitle(clone(s))),
          activity: sessions.map(s => h.wtSessionActivity(clone(s))),
          hints: sessions.map(s => h.wtSessionHint(clone(s))),
          items: h.wtRunningSessionItems(clone(sessions)).map(({ label, icon, hint }) => ({ label, icon, hint })),
        };
      }
      setGlobals();
      return out;
    };
    check('worktrees-session-menu', legacy ? () => run(L()) : null, () => run(twin));
  });
});

// --- Markup ---

const ENVS: [string, WtEnv, { platform?: string; changesApi?: boolean; home?: string }][] = [
  ['default', {}, {}],
  ['home', { homeDir: HOME }, { home: HOME }],
  ['win', { homeDir: HOME, platform: 'win32' }, { platform: 'win32', home: HOME }],
  ['nochanges', { hasChangesApi: false }, { changesApi: false }],
];

/** The legacy side of a case runs with the same machine as the twin's env. */
function inMachine<T>(machine: { platform?: string; changesApi?: boolean; home?: string }, fn: () => T): T {
  setGlobals({ platform: machine.platform ?? 'darwin', changesApi: machine.changesApi ?? true });
  if (legacy) L().setHome(machine.home ?? '');
  try { return fn(); } finally { setGlobals(); if (legacy) L().setHome(''); }
}

describe('rows', () => {
  test('every worktree, with and without sessions, in each env and order', () => {
    const out: Record<string, { html: string }> = {};
    const liveOf = (w: Worktree): LiveSession[] => [...twin.wtSessionsByWorktree(allRepos).get(w.path) ?? []];
    for (const [envName, env, machine] of ENVS) {
      for (const repo of allRepos) {
        (repo.worktrees ?? []).forEach((w, i) => {
          const order = ORDERS[(i + envName.length) % ORDERS.length];
          const live = i % 3 === 0 ? [] : liveOf(w);
          const name = `${envName} ${repo.name} ${i} ${order} live${live.length}`;
          const element = <WorktreeRow wt={clone(w)} rowKey={`w${i}`} live={live} repo={clone(repo)} order={order} env={env} />;
          const react = inMachine(machine, () => renderedHtml(element));
          if (legacy) {
            const legacyHtml = inMachine(machine, () => normalizedString(L().wtRowHtml(clone(w), `w${i}`, clone(live), clone(repo), order)));
            expect(react, name).toBe(legacyHtml);
            out[name] = { html: legacyHtml };
          } else {
            out[name] = { html: react };
          }
        });
      }
    }
    // without a repository (the legacy default) and the default order
    const bare = renderedHtml(<WorktreeRow wt={clone(shopWorktrees[1])} rowKey="w0" />);
    if (legacy) expect(bare).toBe(normalizedString(L().wtRowHtml(clone(shopWorktrees[1]), 'w0', undefined as unknown as LiveSession[], null, 'default')));
    if (legacy) golden.expectGolden('worktrees-rows', { rows: out }, { dir: GOLDENS });
  });

  test('every row of the React side matches the golden', () => {
    const out: Record<string, { html: string }> = {};
    const liveOf = (w: Worktree): LiveSession[] => [...twin.wtSessionsByWorktree(allRepos).get(w.path) ?? []];
    for (const [envName, env, machine] of ENVS) {
      for (const repo of allRepos) {
        (repo.worktrees ?? []).forEach((w, i) => {
          const order = ORDERS[(i + envName.length) % ORDERS.length];
          const live = i % 3 === 0 ? [] : liveOf(w);
          const name = `${envName} ${repo.name} ${i} ${order} live${live.length}`;
          out[name] = { html: inMachine(machine, () => renderedHtml(<WorktreeRow wt={clone(w)} rowKey={`w${i}`} live={live} repo={clone(repo)} order={order} env={env} />)) };
        });
      }
    }
    golden.matchGolden('worktrees-rows', { rows: out }, { dir: GOLDENS });
  });

  test('pieces: badges, time, status, live button, changes button', () => {
    const pieces: Record<string, { html: string }> = {};
    const reactPieces: Record<string, { html: string }> = {};
    const liveByPath = twin.wtSessionsByWorktree(allRepos);
    allWorktrees.forEach((w, i) => {
      const live = [...liveByPath.get(w.path) ?? []];
      const order = ORDERS[i % ORDERS.length];
      const cases: [string, React.ReactElement, (() => string) | null][] = [
        ['badges', <Badges wt={clone(w)} />, legacy ? () => L().wtBadgesHtml(clone(w)) : null],
        ['status', <Status wt={clone(w)} live={live} order={order} />, legacy ? () => L().wtStatusHtml(clone(w), clone(live), order) : null],
        ['status-plain', <Status wt={clone(w)} />, legacy ? () => L().wtStatusHtml(clone(w), undefined, 'default') : null],
        ['status-created', <Status wt={clone(w)} order="createdDesc" />, legacy ? () => L().wtStatusHtml(clone(w), undefined, 'createdDesc') : null],
      ];
      for (const [kind, element, legacyOut] of cases) {
        const name = `${kind} ${i}`;
        const react = renderedHtml(element);
        reactPieces[name] = { html: react };
        if (legacyOut) {
          const expected = normalizedString(legacyOut());
          expect(react, name).toBe(expected);
          pieces[name] = { html: expected };
        }
      }
      expect(twin.wtCanShowChanges(w)).toBe(legacy ? L().wtCanShowChanges(w) : twin.wtCanShowChanges(w));
    });
    const live = Object.values(SESSIONS).slice(0, 4);
    const liveReact = renderedHtml(<LiveButton live={live} />);
    reactPieces['live-button'] = { html: liveReact };
    if (legacy) {
      const expected = normalizedString(L().wtLiveButtonHtml(clone(live)));
      expect(liveReact).toBe(expected);
      pieces['live-button'] = { html: expected };
      golden.expectGolden('worktrees-pieces', { pieces }, { dir: GOLDENS });
    }
    golden.matchGolden('worktrees-pieces', { pieces: reactPieces }, { dir: GOLDENS });
  });

  test('the changes button matches legacy wtChangesButtonHtml', () => {
    const out: Record<string, { html: string }> = {};
    const legacyOut: Record<string, { html: string }> = {};
    allWorktrees.forEach((w, i) => {
      const button = twin.wtChangesButton(w);
      const react = normalizedString(`<button type="button" class="${button.className}" data-act="changes" title="${button.title.replace(/&/g, '&amp;').replace(/"/g, '&quot;')}" aria-label="Uncommitted files and unpushed commits">${WT_ICONS.gitGraph(13)}</button>`);
      out[`wt ${i}`] = { html: react };
      if (legacy) {
        const html = normalizedString(L().wtChangesButtonHtml(clone(w)));
        expect(react, `worktree ${i}`).toBe(html);
        legacyOut[`wt ${i}`] = { html };
      }
    });
    if (legacy) golden.expectGolden('worktrees-changes-button', { buttons: legacyOut }, { dir: GOLDENS });
    golden.matchGolden('worktrees-changes-button', { buttons: out }, { dir: GOLDENS });
  });
});

describe('notice', () => {
  const notices: [string, WtNotice | null][] = [
    ['none', null],
    ['busy', { kind: 'busy', text: 'Creating <feat> worktree...' }],
    ['info', { kind: 'info', text: 'Removed 2 worktrees & "left" one' }],
    ['info output', { kind: 'info', text: 'Pruned', output: 'Removing worktrees/gone: gitdir <missing>\n& more' }],
    ['error', { kind: 'error', text: 'git failed' }],
    ['error output', { kind: 'error', text: 'git failed', output: "fatal: 'x' already exists\n  second line" }],
    ['busy output', { kind: 'busy', text: 'Working', output: 'log' }],
    ['empty output', { kind: 'error', text: 'Failed', output: '' }],
  ];
  test.each(notices)('%s', (name, notice) => {
    const react = renderedHtml(<Notice notice={notice} />);
    const html = legacy ? normalizedString(L().wtNoticeHtml(clone(notice))) : react;
    expect(react).toBe(html);
    if (legacy) golden.expectGolden(`worktrees-notice-${name.replace(/ /g, '-')}`, { html }, { dir: GOLDENS });
    golden.matchGolden(`worktrees-notice-${name.replace(/ /g, '-')}`, { html: react }, { dir: GOLDENS });
  });
});

// --- The list ---

const shopApi = { selectedRepo: SHOP, selectedRepos: [SHOP, API] };
const withSettings = (sortOrder?: string, collapsedGroups?: string[]) => ({ settings: { sortOrder, collapsedGroups } });

const LIST_CASES: [string, WorktreesState, (typeof ENVS)[number]][] = [
  ['no repositories', { repositories: [], query: '', filter: 'all' }, ENVS[0]],
  ['repositories null', { repositories: null, query: '', filter: 'all' }, ENVS[0]],
  ['one repository', { repositories: [repoShop], query: '', filter: 'all' }, ENVS[0]],
  ['one repository home', { repositories: [repoShop], query: '', filter: 'all' }, ENVS[1]],
  ['one repository no changes api', { repositories: [repoShop], query: '', filter: 'all' }, ENVS[3]],
  ['no settings', { repositories: [repoShop], query: '', filter: 'all', settings: null }, ENVS[0]],
  ...ORDERS.map((order): [string, WorktreesState, (typeof ENVS)[number]] => [`order ${order}`, { repositories: [repoShop], query: '', filter: 'all', ...withSettings(order) }, ENVS[1]]),
  ...FILTERS.map((filter): [string, WorktreesState, (typeof ENVS)[number]] => [`filter ${filter}`, { repositories: [repoShop, repoApi], ...shopApi, query: '', filter }, ENVS[0]]),
  ...QUERIES.map((query): [string, WorktreesState, (typeof ENVS)[number]] => [`query ${JSON.stringify(query)}`, { repositories: [repoShop, repoApi], ...shopApi, query, filter: 'all' }, ENVS[0]]),
  ['query and filter', { repositories: [repoShop], query: 'feat', filter: 'claude' }, ENVS[0]],
  ['query and filter with matches', { repositories: [repoShop], query: 'feat', filter: 'changes' }, ENVS[0]],
  ['query <b> and filter', { repositories: [repoShop], query: '<b>"x"', filter: 'codex' }, ENVS[0]],
  ['query <b> alone', { repositories: [repoShop], query: '<b>"x"', filter: 'all' }, ENVS[0]],
  ['unknown filter', { repositories: [repoShop], query: 'zzz', filter: 'bogus' }, ENVS[0]],
  ['several repositories', { repositories: allRepos, selectedRepo: SHOP, selectedRepos: [SHOP, API, `${PKG}/.git`, LIB], query: '', filter: 'all', ...withSettings('nameAsc') }, ENVS[1]],
  ['several repositories, one shown', { repositories: allRepos, selectedRepo: API, selectedRepos: [API], query: '', filter: 'all' }, ENVS[0]],
  ['several repositories, none selected', { repositories: allRepos, query: '', filter: 'all' }, ENVS[0]],
  ['several repositories, nowhere', { repositories: allRepos, selectedRepo: '/nowhere', selectedRepos: ['/x'], query: '', filter: 'all' }, ENVS[0]],
  ['error repository alone', { repositories: [repoLibBroken], query: '', filter: 'all' }, ENVS[0]],
  ['error repository with another', { repositories: [repoLibBroken, repoApi], selectedRepo: LIB, selectedRepos: [LIB, API], query: '', filter: 'all' }, ENVS[0]],
  ['error repository filtered', { repositories: [repoLibBroken, repoApi], selectedRepo: LIB, selectedRepos: [LIB, API], query: '', filter: 'locked' }, ENVS[0]],
  ['collapsed', { repositories: [repoShop, repoApi], ...shopApi, query: '', filter: 'all', ...withSettings('default', [repoShop.id]) }, ENVS[0]],
  ['collapsed but searching', { repositories: [repoShop, repoApi], ...shopApi, query: 'v2', filter: 'all', ...withSettings('default', [repoShop.id, repoApi.id]) }, ENVS[0]],
  ['collapsed but filtering', { repositories: [repoShop, repoApi], ...shopApi, query: '', filter: 'changes', ...withSettings('default', [repoShop.id, repoApi.id]) }, ENVS[0]],
  ['all collapsed', { repositories: [repoShop, repoApi], ...shopApi, query: '', filter: 'all', ...withSettings('default', [repoShop.id, repoApi.id]) }, ENVS[0]],
  ['windows file manager', { repositories: [repoShop], query: '', filter: 'all' }, ENVS[2]],
  ['query names a repository', { repositories: [repoShop, repoApi], ...shopApi, query: 'api', filter: 'unpushed' }, ENVS[0]],
  ['repository without worktrees key', { repositories: [{ id: 'x/.git', name: 'bare', mainPath: '/home/demo/bare' }], query: '', filter: 'all' }, ENVS[0]],
];

/** Without a session source (no app shell) the list is the same but for the running buttons: a few cases show it. */
const IDLE_CASES = ['no repositories', 'one repository', 'filter running', 'several repositories', 'order modifiedDesc'];

describe('the whole list', () => {
  for (const withSessions of [true, false]) {
    describe(withSessions ? 'with sessions running' : 'without any session source', () => {
      for (const [name, state, [, env, machine]] of LIST_CASES.filter(([name]) => withSessions || IDLE_CASES.includes(name))) {
        test(name, () => {
          const react = (() => {
            setGlobals({ sessions: withSessions, platform: machine.platform ?? 'darwin', changesApi: machine.changesApi ?? true });
            try { return renderedHtml(<WorktreesList project={project} state={clone(state)} env={env} />); } finally { setGlobals(); }
          })();
          // query "FEAT" and query "feat" are one golden (a Mac's file system does not tell them apart; a Linux one does).
          const slug = name.replace(/[^A-Za-z0-9]+/g, '-').replace(/^-|-$/g, '');
          const goldenName = `worktrees-list-${withSessions ? 'live' : 'idle'}-${name.startsWith('query ') ? slug.toLowerCase() : slug}`;
          if (legacy) {
            const html = inMachine({ ...machine }, () => {
              setGlobals({ sessions: withSessions, platform: machine.platform ?? 'darwin', changesApi: machine.changesApi ?? true });
              return normalizedString(L().wtListHtml(project, clone(state)));
            });
            expect(react).toBe(html);
            golden.expectGolden(goldenName, { html }, { dir: GOLDENS });
          }
          golden.matchGolden(goldenName, { html: react }, { dir: GOLDENS });
        });
      }
    });
  }

  test('the model keeps the legacy state.rows keys', () => {
    const state: WorktreesState = { repositories: [repoShop, repoApi], ...shopApi, query: '', filter: 'all' };
    const model = twin.wtListModel(project, state, {});
    const rows = twin.wtListRows(model);
    expect([...rows.keys()].slice(0, 3)).toEqual(['w0', 'w1', 'w2']);
    expect(rows.get('w0')?.wt.path).toBe(SHOP);
    const html = twin.wtListModel(project, { repositories: [] }).kind;
    expect(html).toBe('no-repositories');
    expect(twin.wtListRows({ kind: 'no-repositories' }).size).toBe(0);
  });

  test('the actions are heard with what they were on', () => {
    const calls: [string, string | undefined, string | undefined][] = [];
    const { container } = render(
      <WorktreesList
        project={project}
        state={{ repositories: [repoShop], query: '', filter: 'all' }}
        env={{ live: new Map([[SHOP, [SESSIONS.s2]]]) }}
        onAction={(action, target) => { calls.push([action, target.repo?.name, target.wt?.path]); }}
      />,
    );
    const click = (selector: string) => container.querySelector<HTMLElement>(selector)?.click();
    click('[data-wt="w0"] [data-act="session"]');
    click('[data-wt="w0"] [data-act="running"]');
    click('[data-wt="w0"] [data-act="more"]');
    click('[data-repo="0"] [data-act="toggle"]');
    click('[data-repo="0"] [data-act="repo-new"]');
    expect(calls).toEqual([
      ['session', 'shop', SHOP], ['running', 'shop', SHOP], ['more', 'shop', SHOP], ['toggle', 'shop', undefined], ['repo-new', 'shop', undefined],
    ]);
  });
});
