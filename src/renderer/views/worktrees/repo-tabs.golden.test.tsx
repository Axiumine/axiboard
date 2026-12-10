// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The repository tabs against their React twin (repo-tabs.ts, RepoTabs.tsx):
// the same helpers' results, the same markup and the same handler calls for
// the same inputs. The helpers' results are goldens (testing/golden/r7/
// __goldens__/repo-tabs-*.json) captured from the legacy script while it
// existed. The script is gone: the twin is checked against the goldens, and
// RepoTabs against the twin's own helpers (REPO_TABS_GOLDENS_ONLY=1 still
// forces that path).
// Run: npx vitest run src/renderer/views/worktrees/repo-tabs
/// <reference types="node" />
import { beforeAll, describe, expect, test, vi } from 'vitest';
import { act, render } from '@testing-library/react';
import { createElement as h, useState } from 'react';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { RepoTabs } from './RepoTabs';
import * as twin from './repo-tabs';
import type { RepoColorProject, RepoSelectionState, RepoTabRepo, RepoTabsOpts, RepoSelection } from './repo-tabs';

const require = createRequire(import.meta.url);
const golden = require('../../../../testing/golden/index.js') as {
  normalizeHtml(node: Node, opts?: { inner?: boolean }): string;
  expectGolden(name: string, value: unknown, opts: { dir: string }): void;
  matchGolden(name: string, value: unknown, opts: { dir: string }): void;
};

const GOLDENS = path.join(import.meta.dirname, '../../../../testing/golden/r7/__goldens__');
const LEGACY = path.join(import.meta.dirname, '../../legacy');
// R23a: a helper the pages no longer load is read from testing/classic.
const { legacyOrClassic } = createRequire(import.meta.url)('../../../../testing/classic/pages.js') as { legacyOrClassic(dir: string, ...parts: string[]): string };
const read = (file: string) => fs.readFileSync(legacyOrClassic(LEGACY, file), 'utf8');
const hasLegacy = fs.existsSync(legacyOrClassic(LEGACY, 'git-repo-tabs.js')) && process.env.REPO_TABS_GOLDENS_ONLY !== '1';

/** The legacy output as a golden (written when missing), the twin's compared with it, and with the legacy output itself. */
function check(name: string, legacyOut: (() => unknown) | null, twinOut: () => unknown): void {
  const actual = twinOut();
  if (legacyOut) {
    const expected = legacyOut();
    expect(actual).toEqual(expected);
    golden.expectGolden(name, expected, { dir: GOLDENS });
  }
  golden.matchGolden(name, actual, { dir: GOLDENS });
}

type Sel = Partial<RepoSelection> | null | undefined;
interface Handlers { onOnly?: (repo: RepoTabRepo) => void; onToggle?: (repo: RepoTabRepo) => boolean | void }
interface Legacy {
  gitRepoColors(project: RepoColorProject | null | undefined, repos: readonly RepoTabRepo[] | null | undefined): Record<string, string>;
  gitRepoTabLabel(repo: RepoTabRepo): string;
  gitRepoSelectionOf(state: RepoSelectionState, repos: readonly RepoTabRepo[] | null | undefined): RepoSelection;
  gitSetRepoSelection(state: RepoSelectionState, selection: Partial<RepoSelection>): void;
  gitShownRepos(state: RepoSelectionState, repos: readonly RepoTabRepo[] | null | undefined): RepoTabRepo[];
  gitIsMultiRepo(state: RepoSelectionState, repos: readonly RepoTabRepo[] | null | undefined): boolean;
  gitRepoTabsHtml(repos: readonly RepoTabRepo[] | null | undefined, selection: Sel, opts?: RepoTabsOpts): string;
  gitWireRepoTabs(container: Element | null, repos: readonly RepoTabRepo[] | null | undefined, handlers?: Handlers): void;
  gitRepoSelectOnly(state: RepoSelectionState, repos: readonly RepoTabRepo[] | null | undefined, repo: RepoTabRepo): boolean;
  gitRepoToggle(state: RepoSelectionState, repos: readonly RepoTabRepo[] | null | undefined, repo: RepoTabRepo): boolean;
}

/** The legacy script's functions; null when its file is gone (or REPO_TABS_GOLDENS_ONLY=1). */
let legacy: Legacy | null = null;
/** What the markup and click tests compare RepoTabs with: the legacy functions, or the twin's own when there are none. */
let ref: Legacy;

beforeAll(() => {
  ref = twin as unknown as Legacy;
  if (!hasLegacy) return;
  const win = window as unknown as Record<string, unknown> & { eval(code: string): unknown };
  // What utils.js reads at load time.
  win.SessionConfig = { PERMISSION_MODES: [], CODEX_SANDBOX_MODES: [], CODEX_APPROVAL_POLICIES: [] };
  win.ICONS = {};
  win.eval(read('utils.js'));
  win.eval(read('repo-colors.js'));
  win.eval(read('repo-selection.js'));
  // pathBasename lives in projects-view.js, which is too big to load: take the function.
  const basename = /function pathBasename\(p\) \{[\s\S]*?\n\}/.exec(read('projects-view.js'));
  if (!basename) throw new Error('pathBasename not found in projects-view.js');
  win.eval(basename[0]);
  win.eval(`${read('git-repo-tabs.js')}
;window.__legacy = { gitRepoColors, gitRepoTabLabel, gitRepoSelectionOf, gitSetRepoSelection, gitShownRepos, gitIsMultiRepo, gitRepoTabsHtml, gitWireRepoTabs, gitRepoSelectOnly, gitRepoToggle };`);
  legacy = win.__legacy as Legacy;
  ref = legacy;
});

// ---- Inputs ----

const A = { path: '/work/alpha' };
const B = { path: '/work/beta', label: 'Beta repo' };
const C = { path: '/work/gamma', title: 'The gamma repository' };
const D = { path: '/work/delta/', colorKey: '/work/other' };

const REPO_SETS: Record<string, RepoTabRepo[] | null | undefined> = {
  undefined: undefined,
  null: null,
  empty: [],
  one: [A],
  two: [A, B],
  three: [A, B, C],
  four: [A, B, C, D],
  longNames: [
    { path: '/a/' + 'very-long-repository-name-'.repeat(8), title: 'T'.repeat(200) },
    { path: '/b', label: 'L'.repeat(120) },
    { path: '/c' },
  ],
  escaping: [
    { path: '/w/a<b>&"q\'', label: 'A <script>alert(1)</script> & "x" \'y\'', title: 'title "q" & <t>' },
    { path: '/w/b&amp;c', label: '&lt;already&gt;' },
    { path: '/w/c', label: '', title: '' },
  ],
  paths: [
    { path: 'C:\\Users\\me\\proj' },
    { path: '/' },
    { path: '/trailing/slash///' },
    { path: 'relative/name' },
    { path: '/üñí/çödé repo' },
  ],
  labelsFallback: [{ path: '/x', label: undefined }, { path: '/y', label: '' }, { path: '/z/', label: 'Z' }],
};

const SELECTIONS: Record<string, Sel> = {
  undefined: undefined,
  null: null,
  empty: { primary: null, paths: [] },
  primaryOnly: { primary: '/work/alpha' },
  one: { primary: '/work/alpha', paths: ['/work/alpha'] },
  second: { primary: '/work/beta', paths: ['/work/beta'] },
  two: { primary: '/work/alpha', paths: ['/work/alpha', '/work/beta'] },
  twoPrimaryLast: { primary: '/work/beta', paths: ['/work/alpha', '/work/beta'] },
  all: { primary: '/work/gamma', paths: ['/work/alpha', '/work/beta', '/work/gamma', '/work/delta/', '/b', '/c'] },
  primaryNotInPaths: { primary: '/work/gamma', paths: ['/work/alpha'] },
  unknown: { primary: '/nope', paths: ['/nope', '/nada'] },
  pathsNoPrimary: { primary: null, paths: ['/work/beta', '/work/gamma'] },
  forEscaping: { primary: '/w/b&amp;c', paths: ['/w/b&amp;c', '/w/c'] },
  forLong: { primary: '/b', paths: ['/b', '/c'] },
  forPaths: { primary: '/', paths: ['/', 'relative/name', 'C:\\Users\\me\\proj'] },
  forFallback: { primary: '/y', paths: ['/x', '/y'] },
};

const COLORS = {
  '/work/alpha': '#4fb3ff',
  '/work/beta': 'rgb(255, 138, 92)',
  '/work/gamma': 'red',
  '/work/other': '#3fd0a4',
  '/work/delta/': '#ffffff',
  '/b': '',
  '/c': '#abc"; background: url(x)',
  '/w/c': '#e3b341',
};

const OPTS: Record<string, RepoTabsOpts | undefined> = {
  undefined: undefined,
  empty: {},
  multiFalse: { multi: false },
  multi: { multi: true },
  colors: { colors: COLORS },
  multiColors: { multi: true, colors: COLORS },
  multiNullColors: { multi: true, colors: null },
  falsyMulti: { multi: 0 as unknown as boolean, colors: COLORS },
};

// ---- Helpers that return values ----

describe('pure helpers equal the legacy ones', () => {
  const PROJECTS: Record<string, RepoColorProject | null | undefined> = {
    undefined: undefined,
    null: null,
    empty: {},
    folders: { folders: [{ path: '/work/alpha' }, { path: '/work/beta' }] },
    foldersAndRoot: { folders: [{ path: '/work/alpha' }, null, {}, { path: '/work/beta' }], root: '/root' },
    rootInFolders: { folders: [{ path: '/root' }, { path: '/work/alpha' }], root: '/root' },
    onlyRoot: { root: '/root' },
    noFolders: { folders: null, root: '/root' },
    many: { folders: Array.from({ length: 14 }, (_, i) => ({ path: `/many/repo-${i}` })) },
  };

  test('gitRepoColors', () => {
    const run = (h: Pick<Legacy, 'gitRepoColors'>) => {
      const out: Record<string, Record<string, string>> = {};
      for (const [pn, project] of Object.entries(PROJECTS)) {
        for (const [rn, repos] of Object.entries(REPO_SETS)) out[`${pn} / ${rn}`] = h.gitRepoColors(project, repos);
      }
      return out;
    };
    expect(Object.keys(run(twin)).length).toBeGreaterThan(50);
    check('repo-tabs-colors', legacy ? () => run(legacy!) : null, () => run(twin));
  });

  test('gitRepoTabLabel', () => {
    const run = (h: Pick<Legacy, 'gitRepoTabLabel'>) => {
      const out: Record<string, string> = {};
      for (const [rn, repos] of Object.entries(REPO_SETS)) (repos || []).forEach((repo, i) => { out[`${rn} / ${i}`] = h.gitRepoTabLabel(repo); });
      return out;
    };
    check('repo-tabs-labels', legacy ? () => run(legacy!) : null, () => run(twin));
  });

  const STATES: Record<string, RepoSelectionState> = {
    empty: {},
    primaryOnly: { selectedRepo: '/work/beta' },
    primaryAndPaths: { selectedRepo: '/work/beta', selectedRepos: ['/work/alpha', '/work/beta'] },
    pathsOnly: { selectedRepo: null, selectedRepos: ['/work/gamma', '/work/alpha'] },
    unknown: { selectedRepo: '/nope', selectedRepos: ['/nope'] },
    notArray: { selectedRepo: '/work/alpha', selectedRepos: 'x' as unknown as string[] },
    primaryNotInPaths: { selectedRepo: '/work/gamma', selectedRepos: ['/work/alpha'] },
    all: { selectedRepo: '/work/alpha', selectedRepos: ['/work/alpha', '/work/beta', '/work/gamma', '/work/delta/'] },
  };
  const clone = (state: RepoSelectionState): RepoSelectionState => JSON.parse(JSON.stringify(state));

  test('gitRepoSelectionOf, gitShownRepos, gitIsMultiRepo', () => {
    const run = (h: Pick<Legacy, 'gitRepoSelectionOf' | 'gitShownRepos' | 'gitIsMultiRepo'>) => {
      const out: Record<string, unknown> = {};
      for (const [sn, state] of Object.entries(STATES)) {
        for (const [rn, repos] of Object.entries(REPO_SETS)) {
          out[`${sn} / ${rn}`] = {
            selection: h.gitRepoSelectionOf(clone(state), repos),
            shown: h.gitShownRepos(clone(state), repos),
            multi: h.gitIsMultiRepo(clone(state), repos),
          };
        }
      }
      return out;
    };
    check('repo-tabs-selection', legacy ? () => run(legacy!) : null, () => run(twin));
  });

  test('gitSetRepoSelection', () => {
    const selections: Partial<RepoSelection>[] = [{}, { primary: null, paths: [] }, { primary: '/a', paths: ['/a', '/b'] }, { primary: '/a' }, { paths: ['/z'] }];
    const run = (h: Pick<Legacy, 'gitSetRepoSelection'>) => selections.map((selection) => {
      const state: RepoSelectionState = { selectedRepo: 'x', selectedRepos: ['x'] };
      h.gitSetRepoSelection(state, selection);
      return state;
    });
    check('repo-tabs-set-selection', legacy ? () => run(legacy!) : null, () => run(twin));
  });

  test('gitRepoSelectOnly and gitRepoToggle: result and state', () => {
    const run = (h: Pick<Legacy, 'gitRepoSelectOnly' | 'gitRepoToggle'>) => {
      const out: Record<string, unknown> = {};
      for (const [sn, state] of Object.entries(STATES)) {
        for (const [rn, repos] of Object.entries(REPO_SETS)) {
          // A repository of the list, and one that is not in it.
          for (const repo of [...(repos || []), { path: '/not/listed' }]) {
            const only = clone(state);
            const toggle = clone(state);
            out[`${sn} / ${rn} / ${repo.path}`] = {
              only: h.gitRepoSelectOnly(only, repos, repo), onlyState: only,
              toggle: h.gitRepoToggle(toggle, repos, repo), toggleState: toggle,
            };
          }
        }
      }
      return out;
    };
    check('repo-tabs-select-toggle', legacy ? () => run(legacy!) : null, () => run(twin));
  });

  test('gitRepoTabsHtml returns the legacy string', () => {
    const run = (h: Pick<Legacy, 'gitRepoTabsHtml'>) => {
      const out: Record<string, string> = {};
      for (const [rn, repos] of Object.entries(REPO_SETS)) {
        for (const [sn, selection] of Object.entries(SELECTIONS)) {
          for (const [on, opts] of Object.entries(OPTS)) out[`${rn} / ${sn} / ${on}`] = h.gitRepoTabsHtml(repos, selection, opts);
        }
      }
      return out;
    };
    check('repo-tabs-html', legacy ? () => run(legacy!) : null, () => run(twin));
  });
});

// ---- Markup ----

/** The legacy string (the twin's, when the legacy file is gone: golden-checked above) in a container, normalized. */
function legacyMarkup(repos: RepoTabRepo[] | null | undefined, selection: Sel, opts: RepoTabsOpts | undefined): string {
  const container = document.createElement('div');
  container.innerHTML = ref.gitRepoTabsHtml(repos, selection, opts);
  return golden.normalizeHtml(container, { inner: true });
}

function reactMarkup(repos: RepoTabRepo[] | null | undefined, selection: Sel, opts: RepoTabsOpts | undefined): string {
  const { container, unmount } = render(h(RepoTabs, { repos, selection, ...opts }));
  const out = golden.normalizeHtml(container, { inner: true });
  unmount();
  return out;
}

describe('RepoTabs renders the legacy markup', () => {
  for (const [rn, repos] of Object.entries(REPO_SETS)) {
    test(`repos: ${rn}`, () => {
      let n = 0;
      for (const [sn, selection] of Object.entries(SELECTIONS)) {
        for (const [on, opts] of Object.entries(OPTS)) {
          expect(reactMarkup(repos, selection, opts), `${sn} / ${on}`).toEqual(legacyMarkup(repos, selection, opts));
          n++;
        }
      }
      expect(n).toBe(Object.keys(SELECTIONS).length * Object.keys(OPTS).length);
    });
  }

  test('renders nothing for one repository or none', () => {
    for (const repos of [undefined, null, [], [A]]) {
      const { container, unmount } = render(h(RepoTabs, { repos, selection: SELECTIONS.one, multi: true }));
      expect(container.innerHTML).toBe('');
      unmount();
    }
  });

  test('is not empty for the table that matters', () => {
    // Guards against both sides being empty at once.
    expect(legacyMarkup(REPO_SETS.three as RepoTabRepo[], SELECTIONS.two, OPTS.multiColors)).toContain('gg-repo-check');
    expect(reactMarkup(REPO_SETS.three as RepoTabRepo[], SELECTIONS.two, OPTS.multiColors)).toContain('gg-repo-check');
  });
});

// ---- Interactions ----

interface Calls { only: RepoTabRepo[]; toggle: RepoTabRepo[]; parentClicks: number }
type ToggleResult = boolean | undefined | 'absent';

function makeHandlers(toggleResult: ToggleResult, calls: Calls): Handlers {
  const handlers: Handlers = { onOnly: vi.fn((repo: RepoTabRepo) => { calls.only.push(repo); }) };
  if (toggleResult !== 'absent') handlers.onToggle = vi.fn((repo: RepoTabRepo) => { calls.toggle.push(repo); return toggleResult; });
  return handlers;
}

interface Driven { calls: Calls; boxes: boolean[]; html: string }

/** Clicks every name, then every checkbox, in the legacy markup wired by gitWireRepoTabs (`api`: the legacy functions, or the twin's). */
function driveLegacy(repos: RepoTabRepo[], selection: Sel, opts: RepoTabsOpts, toggleResult: ToggleResult, order: 'names' | 'boxes', api: Pick<Legacy, 'gitRepoTabsHtml' | 'gitWireRepoTabs'> = ref): Driven {
  const host = document.createElement('div');
  const container = document.createElement('div');
  host.appendChild(container);
  document.body.appendChild(host);
  const calls: Calls = { only: [], toggle: [], parentClicks: 0 };
  host.addEventListener('click', () => { calls.parentClicks++; });
  container.innerHTML = api.gitRepoTabsHtml(repos, selection, opts);
  api.gitWireRepoTabs(container, repos, makeHandlers(toggleResult, calls));
  clickAll(container, order);
  const out = { calls, boxes: boxesOf(container), html: golden.normalizeHtml(container, { inner: true }) };
  host.remove();
  return out;
}

function driveReact(repos: RepoTabRepo[], selection: Sel, opts: RepoTabsOpts, toggleResult: ToggleResult, order: 'names' | 'boxes'): Driven {
  const host = document.createElement('div');
  const container = document.createElement('div');
  host.appendChild(container);
  document.body.appendChild(host);
  const calls: Calls = { only: [], toggle: [], parentClicks: 0 };
  host.addEventListener('click', () => { calls.parentClicks++; });
  const handlers = makeHandlers(toggleResult, calls);
  const { unmount } = render(h(RepoTabs, { repos, selection, ...opts, ...handlers }), { container });
  clickAll(container, order);
  const out = { calls, boxes: boxesOf(container), html: golden.normalizeHtml(container, { inner: true }) };
  unmount();
  host.remove();
  return out;
}

function clickAll(container: Element, order: 'names' | 'boxes'): void {
  const names = () => container.querySelectorAll<HTMLElement>('.gg-repo-name');
  const boxes = () => container.querySelectorAll<HTMLElement>('.gg-repo-check');
  const sequence = order === 'names' ? [names, boxes] : [boxes, names];
  for (const group of sequence) {
    for (const el of Array.from(group())) act(() => { el.click(); });
  }
}

const boxesOf = (container: Element): boolean[] => Array.from(container.querySelectorAll<HTMLInputElement>('.gg-repo-check')).map((box) => box.checked);

describe('gitWireRepoTabs', () => {
  test('calls the handlers of the name and the checkbox clicked, and puts a refused box back', () => {
    const run = (api: Pick<Legacy, 'gitRepoTabsHtml' | 'gitWireRepoTabs'>) => {
      const out: Record<string, unknown> = {};
      const sets: [string, RepoTabRepo[]][] = [['two', REPO_SETS.two as RepoTabRepo[]], ['four', REPO_SETS.four as RepoTabRepo[]], ['escaping', REPO_SETS.escaping as RepoTabRepo[]]];
      for (const [rn, repos] of sets) {
        for (const sn of ['one', 'two', 'all']) {
          for (const on of ['multiFalse', 'multi', 'multiColors']) {
            for (const result of [true, false, undefined, 'absent'] as ToggleResult[]) {
              for (const order of ['names', 'boxes'] as const) {
                const got = driveLegacy(repos, SELECTIONS[sn], OPTS[on] || {}, result, order, api);
                out[`${rn} / ${sn} / ${on} / toggle ${String(result)} / ${order} first`] = {
                  only: got.calls.only.map((repo) => repo.path), toggle: got.calls.toggle.map((repo) => repo.path),
                  parentClicks: got.calls.parentClicks, boxes: got.boxes,
                };
              }
            }
          }
        }
      }
      return out;
    };
    check('repo-tabs-wire', legacy ? () => run(legacy!) : null, () => run(twin));
  });
});

describe('RepoTabs calls the handlers like gitWireRepoTabs', () => {
  const clickable: [string, RepoTabRepo[]][] = [
    ['two', REPO_SETS.two as RepoTabRepo[]],
    ['four', REPO_SETS.four as RepoTabRepo[]],
    ['escaping', REPO_SETS.escaping as RepoTabRepo[]],
  ];
  const results: ToggleResult[] = [true, false, undefined, 'absent'];
  const CLICK_SELECTIONS = ['undefined', 'one', 'second', 'two', 'all', 'unknown', 'forEscaping'];

  for (const [rn, repos] of clickable) {
    test(`repos: ${rn}`, () => {
      let withCalls = 0;
      for (const sn of CLICK_SELECTIONS) {
        const selection = SELECTIONS[sn];
        for (const [on, opts] of Object.entries(OPTS)) {
          for (const result of results) {
            for (const order of ['names', 'boxes'] as const) {
              const where = `${sn} / ${on} / toggle ${String(result)} / ${order} first`;
              const expected = driveLegacy(repos, selection, opts || {}, result, order);
              const actual = driveReact(repos, selection, opts || {}, result, order);
              expect(actual.calls, where).toEqual(expected.calls);
              if (expected.calls.only.length || expected.calls.toggle.length) withCalls++;
              // A box the caller refused (false, or no handler) goes back as it was in both. One it
              // accepted (anything but false) stays flipped in legacy; in React it follows the props,
              // which the caller changes: that is the view test below.
              if (result === false || result === 'absent') {
                expect(actual.boxes, where).toEqual(expected.boxes);
                expect(actual.html, where).toEqual(expected.html);
              }
            }
          }
        }
      }
      expect(withCalls).toBeGreaterThan(0);
    }, 120_000);
  }

  test('a name click passes the repository of that tab; a checkbox click does not reach the parent', () => {
    const repos = REPO_SETS.three as RepoTabRepo[];
    const legacyOut = driveLegacy(repos, SELECTIONS.two, { multi: true }, true, 'names');
    const reactOut = driveReact(repos, SELECTIONS.two, { multi: true }, true, 'names');
    expect(reactOut.calls.only).toEqual(repos);
    expect(reactOut.calls.toggle).toEqual(repos);
    // 3 name clicks reach the parent, 3 checkbox clicks do not.
    expect(reactOut.calls.parentClicks).toBe(3);
    expect(legacyOut.calls.parentClicks).toBe(3);
  });

  test('without checkboxes (multi off) only names are clickable', () => {
    const repos = REPO_SETS.three as RepoTabRepo[];
    const out = driveReact(repos, SELECTIONS.one, {}, true, 'boxes');
    expect(out.calls.toggle).toEqual([]);
    expect(out.calls.only).toEqual(repos);
  });

  test('handlers are optional', () => {
    const repos = REPO_SETS.three as RepoTabRepo[];
    const { container, unmount } = render(h(RepoTabs, { repos, selection: SELECTIONS.one, multi: true }));
    for (const el of Array.from(container.querySelectorAll<HTMLElement>('.gg-repo-name, .gg-repo-check'))) act(() => { el.click(); });
    expect(boxesOf(container)).toEqual([true, false, false]);
    unmount();
  });
});

// ---- A whole view: the selection kept in state, tabs drawn again after a change ----

describe('the tabs in a view that keeps the selection', () => {
  const repos = REPO_SETS.four as RepoTabRepo[];
  const steps: ['name' | 'box', number][] = [
    ['box', 1], ['box', 2], ['box', 0], ['box', 1], ['box', 2], ['name', 3], ['box', 0], ['name', 0], ['name', 0], ['box', 3],
  ];

  function legacyFlow(multi: boolean, api: Legacy = ref): string[] {
    const container = document.createElement('div');
    document.body.appendChild(container);
    const state: RepoSelectionState = {};
    const colors = twin.gitRepoColors({ folders: repos.map((r) => ({ path: r.path })) }, repos);
    const draw = (): void => {
      container.innerHTML = api.gitRepoTabsHtml(repos, api.gitRepoSelectionOf(state, repos), { multi, colors });
      api.gitWireRepoTabs(container, repos, {
        onOnly: (repo) => { if (api.gitRepoSelectOnly(state, repos, repo)) draw(); },
        onToggle: (repo) => { const changed = api.gitRepoToggle(state, repos, repo); if (changed) draw(); return changed; },
      });
    };
    draw();
    const shots = [golden.normalizeHtml(container, { inner: true })];
    for (const [kind, index] of steps) {
      const el = container.querySelectorAll<HTMLElement>(kind === 'box' ? '.gg-repo-check' : '.gg-repo-name')[index];
      if (el) el.click();
      shots.push(golden.normalizeHtml(container, { inner: true }));
    }
    container.remove();
    return shots;
  }

  function reactFlow(multi: boolean): string[] {
    const colors = twin.gitRepoColors({ folders: repos.map((r) => ({ path: r.path })) }, repos);
    function View() {
      const [state] = useState<RepoSelectionState>({});
      const [, setTick] = useState(0);
      const redraw = () => setTick((n) => n + 1);
      return h(RepoTabs, {
        repos,
        selection: twin.gitRepoSelectionOf(state, repos),
        multi,
        colors,
        onOnly: (repo: RepoTabRepo) => { if (twin.gitRepoSelectOnly(state, repos, repo)) redraw(); },
        onToggle: (repo: RepoTabRepo) => { const changed = twin.gitRepoToggle(state, repos, repo); if (changed) redraw(); return changed; },
      });
    }
    const { container, unmount } = render(h(View));
    const shots = [golden.normalizeHtml(container, { inner: true })];
    for (const [kind, index] of steps) {
      const el = container.querySelectorAll<HTMLElement>(kind === 'box' ? '.gg-repo-check' : '.gg-repo-name')[index];
      if (el) act(() => { el.click(); });
      shots.push(golden.normalizeHtml(container, { inner: true }));
    }
    unmount();
    return shots;
  }

  test('with checkboxes: every step gives the same tabs', () => {
    const actual = reactFlow(true);
    expect(actual).toEqual(legacyFlow(true));
    check('repo-tabs-flow-multi', legacy ? () => ({ shots: legacyFlow(true, legacy!) }) : null, () => ({ shots: actual }));
    expect(new Set(actual).size).toBeGreaterThan(4);
  });

  test('without checkboxes: every step gives the same tabs', () => {
    const actual = reactFlow(false);
    expect(actual).toEqual(legacyFlow(false));
    check('repo-tabs-flow-single', legacy ? () => ({ shots: legacyFlow(false, legacy!) }) : null, () => ({ shots: actual }));
  });
});
