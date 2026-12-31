// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Worktrees tab's context menus (the former legacy/project-worktrees-view.js, the item
// builders) against their TS twin: the same inputs give the same item specs
// (labels, icons, separators, disabled flags, submenus) and each item's click
// makes the same calls on the legacy actions (stand-ins that record them). The
// legacy outputs are the goldens in testing/golden/r7/__goldens__/worktrees-menus-*.json;
// without the legacy file the test runs against the goldens alone.
// Run: npx vitest run src/renderer/views/worktrees/worktrees-menus
/// <reference types="node" />
process.env.TZ = 'UTC';

import { unchecked } from '../../../../testing/stand-in';
import { must } from '../../../../testing/must';
import { afterAll, beforeAll, describe, expect, test, vi } from 'vitest';

// The twin's menus call the tab's actions, the dialogs and the page through imports: the dialogs are
// replaced here by recorders (the stand-ins the legacy page had on window), the actions and the page
// seams are pointed at recorders in installActions.
const hoisted = vi.hoisted(() => ({ record: null as ((name: string, args: unknown[]) => void) | null }));
vi.mock('./worktrees-changes-dialog', async (importActual) => ({
  ...(await importActual<typeof import('./worktrees-changes-dialog')>()),
  wtChangesDialog: (...args: unknown[]) => {
    hoisted.record?.('wtChangesDialog', args.slice(0, 3));
  },
}));
vi.mock('./worktrees-dialogs', async (importActual) => ({
  ...(await importActual<typeof import('./worktrees-dialogs')>()),
  wtLockDialog: (...args: unknown[]) => {
    hoisted.record?.('wtLockDialog', args.slice(0, 2));
  },
  wtMoveDialog: (...args: unknown[]) => {
    hoisted.record?.('wtMoveDialog', args.slice(0, 2));
  },
  wtRemoveDialog: (...args: unknown[]) => {
    hoisted.record?.('wtRemoveDialog', args.slice(0, 3));
  },
}));
// selectSession is the stopped session panel's chain; the world's stand-in on window is what a row calls.
vi.mock('../stopped-session/stopped-session', async (importActual) => ({
  ...(await importActual<typeof import('../stopped-session/stopped-session')>()),
  ...(await import('../../../../testing/window-forward')).callsToWindow(['selectSession']),
}));
vi.mock('./worktrees-create-dialog', async (importActual) => ({
  ...(await importActual<typeof import('./worktrees-create-dialog')>()),
  wtCreateDialog: (...args: unknown[]) => {
    hoisted.record?.('wtCreateDialog', args.slice(0, 2));
  },
}));
import path from 'node:path';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import { cleanDisplayName } from '../../ui/utils';
import * as menus from './worktrees-menus';
import { wtActionDialogs, wtActions } from './wt-actions';
import { pagePart, pointPage, resetWorktreesPage, setPageSessions } from '../../../../testing/worktrees-page';
import type { WtMenuItem, WtMenuProject } from './worktrees-menus';
import type { LiveSession, Worktree, WorktreeRepo, WorktreesState } from './worktrees-list';
import { golden } from '../../../../testing/golden-api';
import { fieldOf } from '../../../common/unknown-values';
import { wireProjectPage } from '../../app/wire/project-page';
import { wireProjects } from '../../app/wire/projects';
import { wireShell } from '../../app/wire/shell';

wireProjectPage();
wireProjects();
wireShell();

const GOLDENS = path.join(import.meta.dirname, '../../../../testing/golden/r7/__goldens__');
const LEGACY_DIR = path.join(import.meta.dirname, '../../legacy');
// R23a: a helper the pages no longer load is read from testing/classic.
const { legacyOrClassic } = createRequire(import.meta.url)('../../../../testing/classic/pages.js') as { legacyOrClassic(dir: string, ...parts: string[]): string };
const hasLegacy = fs.existsSync(legacyOrClassic(LEGACY_DIR, 'project-worktrees-view.js')) && process.env.WORKTREES_GOLDENS_ONLY !== '1';

interface LegacyMenus {
  wtRunningMenuItems(wt: Worktree, live: LiveSession[]): WtMenuItem[];
  wtSessionMenuItems(project: WtMenuProject, wt: Worktree): WtMenuItem[];
  wtFolderFor(project: WtMenuProject, wt: Worktree): unknown;
  wtRowMenuItems(project: WtMenuProject, repo: WorktreeRepo, wt: Worktree, live?: LiveSession[]): WtMenuItem[];
  wtRepoMenuItems(project: WtMenuProject, repo: WorktreeRepo): WtMenuItem[];
  wtPickRepository(project: WtMenuProject, anchor: unknown, fn: (repo: WorktreeRepo) => unknown): unknown;
  wtTabState(projectId: string): WorktreesState;
}

const read = (file: string) => fs.readFileSync(legacyOrClassic(LEGACY_DIR, file), 'utf8');

function block(source: string, start: string, end: string): string {
  const from = source.indexOf(start);
  if (from < 0) throw new Error(`${start} not found`);
  const to = source.indexOf(end, from);
  return source.slice(from, to + end.length);
}

const EXPORTS = ['wtRunningMenuItems', 'wtSessionMenuItems', 'wtFolderFor', 'wtRowMenuItems', 'wtRepoMenuItems', 'wtPickRepository', 'wtTabState'];

/** The legacy actions the items call: stand-ins on window (legacy and twin both find them there). */
const ACTIONS = [
  'selectSession',
  'wtStartSession',
  'showNewSessionDialog',
  'wtChangesDialog',
  'wtOpenFolder',
  'wtCopyPath',
  'wtOpenInGitTab',
  'wtOpenInGitGraph',
  'knOpenImpact',
  'renderProjectGitGraphTab',
  'wtDetach',
  'wtAttach',
  'wtUnlock',
  'wtLockDialog',
  'wtMoveDialog',
  'wtRepair',
  'wtRemoveDialog',
  'wtCreateDialog',
  'wtMergedDialog',
  'wtPruneDialog',
  'wtRepairMoved',
  'wtCreateDialog',
];

let recorded: unknown[][] = [];
let legacy: LegacyMenus | null = null;

/** The twin's side of installActions: the tab's actions, its action dialogs and the page seams record the calls. */
function recordTwinCalls(present: readonly string[]) {
  const record =
    (name: string) =>
    (...args: unknown[]) => {
      recorded.push([name, ...(JSON.parse(JSON.stringify(args)) as unknown[])]);
    };
  const actions = wtActions();
  for (const [name, method] of [
    ['wtStartSession', 'startSession'],
    ['wtOpenFolder', 'openFolder'],
    ['wtCopyPath', 'copyPath'],
    ['wtOpenInGitTab', 'openInGitTab'],
    ['wtOpenInGitGraph', 'openInGitGraph'],
    ['wtDetach', 'detach'],
    ['wtAttach', 'attach'],
    ['wtUnlock', 'unlock'],
    ['wtRepair', 'repair'],
    ['wtRepairMoved', 'repairMoved'],
  ] as const)
    Reflect.set(actions, method, record(name));
  Reflect.set(actions, 'launchTarget', (project: { id?: string }, wt: { path: string }) => ({ target: project.id, path: wt.path }));
  const dialogs = wtActionDialogs();
  Reflect.set(dialogs, 'merged', record('wtMergedDialog'));
  Reflect.set(dialogs, 'prune', record('wtPruneDialog'));
  pointPage('showNewSessionDialog', record('showNewSessionDialog'));
  pointPage('knOpenImpact', record('knOpenImpact'));
  pointPage('showContextMenu', (items: WtMenuItem[], position: unknown) => {
    recorded.push(['showContextMenu', describeItems(items), JSON.parse(JSON.stringify(position)) as unknown]);
  });
  pagePart('gitGraph', present.includes('renderProjectGitGraphTab'));
  pagePart('impact', present.includes('knOpenImpact'));
  hoisted.record = (name, args) => {
    recorded.push([name, ...(JSON.parse(JSON.stringify(args)) as unknown[])]);
  };
}

function installActions(present: readonly string[] = ACTIONS) {
  recordTwinCalls(present);
  for (const name of ACTIONS) Reflect.deleteProperty(window, name);
  for (const name of present)
    Reflect.set(window, name, (...args: unknown[]) => {
      recorded.push([name, ...(JSON.parse(JSON.stringify(args)) as unknown[])]);
    });
  Reflect.set(window, 'wtLaunchTarget', (project: { id?: string }, wt: { path: string }) => ({ target: project.id, path: wt.path }));
  Reflect.set(window, 'showContextMenu', (items: WtMenuItem[], position: unknown) => {
    recorded.push(['showContextMenu', describeItems(items), JSON.parse(JSON.stringify(position)) as unknown]);
  });
}

function loadLegacy(): LegacyMenus {
  for (const file of ['session-config.js', 'repo-colors.js', 'repo-selection.js']) window.eval(read(file));
  const view = read('project-worktrees-view.js');
  const projects = read('projects-view.js');
  const program = [
    read('utils.js'),
    block(projects, 'const PICONS = {', '\n};\n'),
    block(projects, 'function pathBasename(', '\n}\n'),
    block(projects, 'function isPathInside(', '\n}\n'),
    block(projects, 'function sessionTitle(', '\n}\n'),
    'function sessionActivity(session) { return session.fixtureActivity || ""; }',
    'function cliIcon(session, size) { return `<i data-cli="${session.runtime}" data-size="${size}"></i>`; }',
    read('git-repo-tabs.js'),
    view.slice(0, view.indexOf('// A worktree made outside the app')),
    `;window.__legacyMenus = { ${EXPORTS.join(', ')} };`,
  ].join('\n');
  window.eval(program);
  return unchecked<LegacyMenus>(Reflect.get(window, '__legacyMenus')); // the global the eval'd script sets
}

// --- Fixtures: made-up demo data ---

const NOW = Date.UTC(2026, 0, 1, 15, 30);
const ago = (minutes: number) => NOW - minutes * 60_000;
const HOME = '/home/demo';
const SHOP = `${HOME}/projects/shop`;
const API = `${HOME}/projects/api`;

function wt(fields: Partial<Worktree> & { path: string }): Worktree {
  return { exists: true, attached: false, kind: 'classic', ...fields };
}

const WTS = {
  main: wt({ path: SHOP, branch: 'main', isMain: true, kind: 'main', attached: true, dirty: false }),
  feat: wt({ path: `${SHOP}.worktrees/feat-cart`, attachedPath: `${HOME}/links/shop-feat`, branch: 'feat/cart', dirty: true, attached: true }),
  plain: wt({ path: `${SHOP}.worktrees/review-9`, branch: 'review-9', dirty: false }),
  locked: wt({ path: `${SHOP}.worktrees/locked`, branch: 'locked-one', locked: true, attached: true }),
  gone: wt({ path: `${SHOP}.worktrees/gone`, branch: 'old/gone', exists: false, prunableReason: 'gone' }),
  detached: wt({ path: `${HOME}/.codex/worktrees/ab12/shop`, branch: null, head: 'abcdef1234567890', detached: true, kind: 'codex' }),
  bare: wt({ path: `${HOME}/projects/shop.git`, bare: true, branch: null, kind: 'other' }),
} satisfies Record<string, Worktree>;

const repoShop: WorktreeRepo = { id: `${SHOP}/.git`, name: 'shop', mainPath: SHOP, attachedFolders: [SHOP], worktrees: Object.values(WTS) };
const repoApi: WorktreeRepo = { id: `${API}/.git`, name: 'api', mainPath: API, attachedFolders: [API], worktrees: [] };
const repoBroken: WorktreeRepo = { id: `${HOME}/projects/lib/.git`, name: 'lib', mainPath: `${HOME}/projects/lib.git`, worktrees: [], error: 'fatal: not a <repository>' };

const project: WtMenuProject = { id: 'p1', folders: [{ path: SHOP }, { path: `${HOME}/links/shop-feat` }, { path: WTS.locked.path }, { path: API }] };
const projectNoFolders: WtMenuProject = { id: 'p2' };

interface FixtureSession extends LiveSession {
  runtime: string;
  fixtureActivity?: string;
}

const S1: FixtureSession = { sessionId: 's1', runtime: 'claude', name: 'Fix <cart> total', modified: new Date(ago(2)).toISOString(), fixtureActivity: 'attention' };
const S2: FixtureSession = { sessionId: 's2', runtime: 'codex', name: null, summary: 'Refactor checkout', modified: new Date(ago(120)).toISOString(), fixtureActivity: 'running' };
const S3: FixtureSession = { sessionId: 's3', runtime: 'opencode', name: 'Login', created: new Date(ago(900)).toISOString() };

/** ICONS of icons.js, which the script declares on the page. */
const pageIcons = () => unchecked<Record<string, (size: number, cls: string) => string>>(Reflect.get(window, 'ICONS'));

function setGlobals({ platform = 'darwin', changesApi = true, active = 's2' }: { platform?: string; changesApi?: boolean; active?: string | null } = {}) {
  Reflect.set(globalThis, 'activeSessionId', active);
  setPageSessions({ activeId: active });
  Reflect.set(window, 'api', changesApi ? { platform, getWorktreeChanges: () => Promise.resolve({}) } : { platform });
}

// --- Plumbing ---

/** An item as data: its fields, its submenu, and the calls its click makes. */
interface Described {
  fields: Record<string, unknown>;
  click?: unknown[][] | { threw: string };
  submenu?: Described[];
}

function describeItems(items: readonly WtMenuItem[]): Described[] {
  return items.map((item) => {
    const { onClick, submenu, ...fields } = item;
    const out: Described = { fields: JSON.parse(JSON.stringify(fields)) as Record<string, unknown> };
    if (onClick) {
      const before = recorded;
      recorded = [];
      try {
        onClick();
        out.click = recorded;
      } catch (error) {
        out.click = { threw: String(fieldOf(error, 'name')) };
      }
      recorded = before;
    }
    if (submenu) out.submenu = describeItems(submenu);
    return out;
  });
}

let spies: { mockRestore(): void }[] = [];

beforeAll(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(NOW);
  const toLocaleString = Date.prototype.toLocaleString;
  spies.push(
    vi.spyOn(Date.prototype, 'toLocaleString').mockImplementation(function (this: Date) {
      return toLocaleString.call(this, 'en-US', { timeZone: 'UTC' });
    }),
  );
  for (const file of ['action-icons.js', 'icons.js']) window.eval(read(file));
  Reflect.set(window, 'sessionTitle', (session: LiveSession) => cleanDisplayName(session.name || session.aiTitle || session.summary) || 'New session');
  Reflect.set(window, 'sessionActivity', (session: FixtureSession) => session.fixtureActivity || '');
  Reflect.set(window, 'cliIcon', (session: FixtureSession, size: number) => `<i data-cli="${session.runtime}" data-size="${size}"></i>`);
  pointPage('sessionTitle', (session) => cleanDisplayName(session.name || session.aiTitle || session.summary) || 'New session');
  pointPage('sessionActivity', (session) => (typeof session.fixtureActivity === 'string' ? session.fixtureActivity : ''));
  pointPage('cliIcon', (session, size) => `<i data-cli="${String(session.runtime)}" data-size="${size}"></i>`);
  Reflect.set(globalThis, 'LAUNCH_CLIS', ['claude', 'codex', 'opencode']);
  setGlobals();
  if (hasLegacy) legacy = loadLegacy();
  // The twin finds the CLI helpers the way the page gives them (functions of utils.js).
  if (!hasLegacy) {
    Reflect.set(window, 'harnessLabel', (id: string) => (({ claude: 'Claude', codex: 'Codex', opencode: 'OpenCode' }) as Record<string, string>)[id || 'claude'] || id);
    Reflect.set(window, 'harnessIcon', (id: string, size = 14, cls = '') => must(pageIcons()[id in pageIcons() ? id : 'claude'])(size, cls));
    Reflect.set(window, 'cliIconClass', (id: string) => (id && id !== 'claude' ? `${id}-icon` : ''));
  }
  installActions();
});

afterAll(() => {
  for (const spy of spies) spy.mockRestore();
  spies = [];
  vi.useRealTimers();
  hoisted.record = null;
  resetWorktreesPage();
  for (const name of [...ACTIONS, 'wtLaunchTarget', 'showContextMenu', 'activeSessionId', '__legacyMenus', 'sessionTitle', 'sessionActivity', 'cliIcon', 'ICONS', 'LAUNCH_CLIS']) Reflect.deleteProperty(globalThis, name);
});

const clone = <T,>(value: T): T => JSON.parse(JSON.stringify(value)) as T;

function check(name: string, legacyOut: (() => unknown) | null, twinOut: () => unknown) {
  const actual = clone(twinOut());
  if (legacy && legacyOut) {
    const expected = clone(legacyOut());
    expect(actual).toEqual(expected);
    golden.expectGolden(name, expected, { dir: GOLDENS });
  }
  golden.matchGolden(name, actual, { dir: GOLDENS });
}

const L = (): LegacyMenus => {
  if (!legacy) throw new Error('the legacy view is not loaded');
  return legacy;
};

const sessions = (...list: FixtureSession[]): LiveSession[] => list;

describe('running sessions menu', () => {
  test('wtRunningMenuItems', () => {
    const run = (h: Pick<LegacyMenus, 'wtRunningMenuItems'>) => [describeItems(h.wtRunningMenuItems(WTS.feat, sessions(S1, S2, S3))), describeItems(h.wtRunningMenuItems(WTS.detached, sessions(S3))), describeItems(h.wtRunningMenuItems(WTS.bare, []))];
    check('worktrees-menus-running', legacy ? () => run(L()) : null, () => run(menus));
  });
});

describe('new session menu', () => {
  test('wtSessionMenuItems', () => {
    const run = (h: Pick<LegacyMenus, 'wtSessionMenuItems'>) => [describeItems(h.wtSessionMenuItems(project, WTS.feat)), describeItems(h.wtSessionMenuItems(projectNoFolders, WTS.plain))];
    check('worktrees-menus-session', legacy ? () => run(L()) : null, () => run(menus));
  });
});

describe('wtFolderFor', () => {
  test('by path, by attached path, none', () => {
    const run = (h: Pick<LegacyMenus, 'wtFolderFor'>) => {
      const found = Object.entries(WTS).map(([key, w]): [string, unknown] => [key, h.wtFolderFor(project, w)]);
      found.push(['noFolders', h.wtFolderFor(projectNoFolders, WTS.main)]);
      return Object.fromEntries(found);
    };
    check('worktrees-menus-folder-for', legacy ? () => run(L()) : null, () => run(menus));
  });
});

describe('row menu', () => {
  const cases: [string, keyof typeof WTS, FixtureSession[], WtMenuProject][] = [
    ['main', 'main', [], project],
    ['feat-three-running', 'feat', [S1, S2, S3], project],
    ['plain-one-running', 'plain', [S2], project],
    ['locked', 'locked', [], project],
    ['gone', 'gone', [], project],
    ['detached-no-folders', 'detached', [], projectNoFolders],
    ['bare', 'bare', [], project],
  ];
  const variants: [string, { platform?: string; changesApi?: boolean }, readonly string[]][] = [
    ['all', {}, ACTIONS],
    ['linux-no-changes-api-no-graph-no-impact', { platform: 'linux', changesApi: false }, ACTIONS.filter((n) => n !== 'renderProjectGitGraphTab' && n !== 'knOpenImpact')],
  ];
  for (const [variant, globals, present] of variants) {
    for (const [name, key, live, proj] of cases) {
      test(`wtRowMenuItems ${name} (${variant})`, () => {
        setGlobals(globals);
        installActions(present);
        const run = (h: Pick<LegacyMenus, 'wtRowMenuItems'>) => describeItems(h.wtRowMenuItems(proj, repoShop, clone(WTS[key]), clone(live)));
        check(`worktrees-menus-row-${name}-${variant}`, legacy ? () => run(L()) : null, () => run(menus));
        setGlobals();
        installActions();
      });
    }
  }
  test('the default live list is empty', () => {
    const out = describeItems(menus.wtRowMenuItems(project, repoShop, WTS.plain));
    expect(out).toEqual(describeItems(menus.wtRowMenuItems(project, repoShop, WTS.plain, [])));
  });
});

describe('repository menu', () => {
  test('wtRepoMenuItems', () => {
    const run = (h: Pick<LegacyMenus, 'wtRepoMenuItems'>) => [describeItems(h.wtRepoMenuItems(project, repoShop)), describeItems(h.wtRepoMenuItems(project, repoBroken))];
    check('worktrees-menus-repo', legacy ? () => run(L()) : null, () => run(menus));
    setGlobals({ platform: 'win32' });
    const win = (h: Pick<LegacyMenus, 'wtRepoMenuItems'>) => describeItems(h.wtRepoMenuItems(project, repoApi));
    check('worktrees-menus-repo-windows', legacy ? () => win(L()) : null, () => win(menus));
    setGlobals();
  });
});

describe('wtPickRepository', () => {
  const states: [string, WorktreesState][] = [
    ['one-repository', { repositories: [repoShop] }],
    ['several-one-shown', { repositories: [repoShop, repoApi], selectedRepos: [SHOP] }],
    ['several-all-shown', { repositories: [repoShop, repoApi, repoBroken], selectedRepos: [SHOP, API, repoBroken.id] }],
    ['broken-alone', { repositories: [repoBroken] }],
    ['none', { repositories: null }],
  ];
  for (const [name, state] of states) {
    test(name, () => {
      const run = (use: 'legacy' | 'twin') => {
        recorded = [];
        const picked: unknown[] = [];
        const fn = (repo: WorktreeRepo) => {
          picked.push(repo.name);
          return `picked ${repo.name}`;
        };
        let result: unknown;
        if (use === 'legacy') {
          const tab = L().wtTabState('p1');
          for (const key of Object.keys(tab)) Reflect.deleteProperty(tab, key);
          Object.assign(tab, clone(state));
          result = L().wtPickRepository(project, 'anchor-el', fn);
        } else {
          result = menus.wtPickRepository(clone(state), unchecked<Element>('anchor-el'), fn); // a stand-in for the anchor, to compare the call
        }
        const calls = recorded;
        recorded = [];
        return { result: result ?? null, picked, calls };
      };
      check(`worktrees-menus-pick-${name}`, legacy ? () => run('legacy') : null, () => run('twin'));
    });
  }
});
