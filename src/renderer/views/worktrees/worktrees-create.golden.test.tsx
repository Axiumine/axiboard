// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The "New worktree" dialog (wtRefFolderName,
// wtPreviewTemplate, wtOptionsHtml, wtStartPointOptions, wtCreateDialog,
// wtAfterCreate) against its typed twin in worktrees-create.ts. The legacy
// functions are loaded as classic scripts into this jsdom window, with
// wtFormDialog replaced by a stand-in that hands the dialog's options back, so
// the test drives the real wtCreateDialog (onReady, the controls' handlers,
// submit, what comes after) and records the markup, the preload calls and the
// notices. Those outputs are the goldens in testing/golden/r7/__goldens__/
// worktrees-create-*.json; the twin's are compared with them, so they outlive
// the legacy file (without it the test runs against the goldens alone).
// Run: npx vitest run src/renderer/views/worktrees/worktrees-create
/// <reference types="node" />
process.env.TZ = 'UTC';

import { afterAll, beforeAll, describe, expect, test, vi } from 'vitest';
import path from 'node:path';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import { act } from '@testing-library/react';
import * as twin from './worktrees-create';
import { wtCreateDialog as reactCreateDialog } from './worktrees-create-dialog';
import type { WtCreateHost } from './worktrees-create-dialog';
import type { WtBranches } from './worktrees-create';
import type { WorktreeRepo, WorktreeSettings } from './worktrees-list';
import { golden } from '../../../../testing/golden-api';
import { narrowed } from '../../../common/narrow';
import { first, must } from '../../../../testing/must';
import { partly, unchecked } from '../../../../testing/stand-in';


const GOLDENS = path.join(import.meta.dirname, '../../../../testing/golden/r7/__goldens__');
const LEGACY_DIR = path.join(import.meta.dirname, '../../legacy');
// R23a: a helper the pages no longer load is read from testing/classic.
const { legacyOrClassic } = createRequire(import.meta.url)('../../../../testing/classic/pages.js') as { legacyOrClassic(dir: string, ...parts: string[]): string };
// WORKTREES_GOLDENS_ONLY=1 runs the goldens alone, as when the legacy file is gone.
const hasLegacy = fs.existsSync(legacyOrClassic(LEGACY_DIR, 'project-worktrees-view.js')) && process.env.WORKTREES_GOLDENS_ONLY !== '1';
const read = (file: string) => fs.readFileSync(legacyOrClassic(LEGACY_DIR, file), 'utf8');

/** From the first `start` up to and including the first `end` after it. */
function block(source: string, start: string, end: string): string {
  const from = source.indexOf(start);
  if (from < 0) throw new Error(`${start} not found`);
  const to = source.indexOf(end, from);
  return source.slice(from, to + end.length);
}

// --- The legacy functions ---

interface Ui {
  dialog: HTMLElement;
  setError(text: string): void;
  setConfirm(label: string, enabled?: boolean): void;
}
interface DialogOptions {
  title: string;
  html: string;
  confirm: string;
  wide?: boolean;
  danger?: boolean;
  onReady(ui: Ui): void;
  submit(ui: Ui): Promise<unknown>;
}
interface LegacyApi {
  wtRefFolderName(ref: unknown): string;
  wtPreviewTemplate(template: unknown, repo: { mainPath?: string | null } | null | undefined, ref: unknown, root: string | undefined): string;
  wtOptionsHtml(items: readonly twin.WtOption[], selected: string): string;
  wtStartPointOptions(branches: Parameters<typeof twin.wtStartPointOptions>[0]): twin.WtOption[];
  wtCreateDialog(project: Project, repo: WorktreeRepo | null): Promise<unknown> | null;
  wtTabState(id: string): { repositories: WorktreeRepo[] | null; selectedRepos: string[]; settings: unknown };
  setHome(dir: string): void;
}
type Project = { id: string; root: string };

const HOME = '/home/demo';

function loadLegacy(): LegacyApi {
  for (const file of ['session-config.js']) window.eval(read(file));
  const view = read('project-worktrees-view.js');
  const projects = read('projects-view.js');
  const program = [
    read('utils.js'),
    block(projects, 'function pathBasename(', '\n}\n'),
    block(projects, 'function isPathInside(', '\n}\n'),
    'const projectWorktreesTabState = new Map();',
    block(view, 'const WT_START_OPTIONS = [', '\n];\n'),
    block(view, 'function wtTabState(', '\n}\n'),
    block(view, 'async function wtApi(', '\n}\n'),
    block(view, 'function wtAttr(', '\n}\n'),
    block(view, 'function wtGroupSelected(', '\n}\n'),
    block(view, 'function wtShownGroups(', '\n}\n'),
    "let wtHomeDir = '';",
    block(view, 'function wtShortPath(', '\n}\n'),
    block(view, 'async function wtWithDialog(', '\n}\n'),
    block(view, 'function wtCheck(', '\n}\n'),
    block(view, 'function wtRefFolderName(', '\n}\n'),
    block(view, 'function wtPreviewTemplate(', '\n}\n'),
    block(view, 'function wtOptionsHtml(', '\n}\n'),
    block(view, 'function wtStartPointOptions(', '\n}\n'),
    block(view, 'function wtCreateDialog(', '\n}\n'),
    block(view, 'async function wtAfterCreate(', '\n}\n'),
    // stand-ins for the frame and the tab: they hand over / record
    'function wtFormDialog(opts) { window.__dlg = opts; return new Promise((resolve) => { window.__dlgResolve = resolve; }); }',
    'function wtSetNotice(project, notice) { window.__log.push({ notice }); }',
    'async function wtReload(project) { window.__log.push({ reload: true }); }',
    'async function wtStartSession(project, wt, runtime) { window.__log.push({ start: [wt.path, runtime] }); }',
    ';window.__legacy = { wtRefFolderName, wtPreviewTemplate, wtOptionsHtml, wtStartPointOptions, wtCreateDialog, wtTabState, setHome: (dir) => { wtHomeDir = dir; } };',
  ].join('\n');
  window.eval(program);
  return unchecked<LegacyApi>(Reflect.get(window, '__legacy')); // the global the eval'd script sets
}

// --- Fixtures: made-up demo data ---

const SHOP = `${HOME}/projects/shop`;
const API = `${HOME}/projects/api`;
const LIB = `${HOME}/projects/lib`;
const repoShop: WorktreeRepo = { id: `${SHOP}/.git`, name: 'shop', mainPath: SHOP, attachedFolders: [SHOP], worktrees: [] };
const repoApi: WorktreeRepo = { id: `${API}/.git`, name: 'api <v2>', mainPath: `${API}.git`, attachedFolders: [API], worktrees: [] };
const repoBroken: WorktreeRepo = { id: `${LIB}/.git`, name: 'lib', mainPath: LIB, attachedFolders: [LIB], worktrees: [], error: 'fatal: not a repository' };
const project: Project = { id: 'p1', root: `${HOME}/projects` };

const BRANCHES: WtBranches = {
  ok: true,
  mainBranch: 'main',
  local: [{ name: 'main' }, { name: 'feat/cart' }, { name: 'fix "login"' }],
  remote: [{ name: 'origin/feat/remote-only', remote: 'origin' }, { name: 'upstream/dev', remote: 'upstream' }],
  checkedOut: { main: `${SHOP}`, 'fix "login"': `${SHOP}.worktrees/fix-login` },
};
const NO_BRANCHES: WtBranches = { ok: true, mainBranch: null, local: [], remote: [], checkedOut: {} };
const ENV = { files: ['.env', '.env.local', 'a<b>.json'], defaults: ['.env'] };

// --- Plumbing ---

const norm = (node: Node) => golden.normalizeHtml(node, { inner: true });
function normalizedString(html: string): string {
  const div = document.createElement('div');
  div.innerHTML = html;
  return norm(div);
}

const clone = <T,>(value: T): T => JSON.parse(JSON.stringify(value)) as T;

let legacy: LegacyApi | null = null;
const L = (): LegacyApi => {
  if (!legacy) throw new Error('the legacy view is not loaded');
  return legacy;
};

type Calls = unknown[][];
interface ApiScript { branches: WtBranches; env: { files: string[]; defaults: string[] }; created: Record<string, unknown>; post: Record<string, unknown> }

/** window.api, recording every call as [name, ...args]. */
function installApi(calls: Calls, script: ApiScript) {
  const rec = <T,>(name: string, answer: (...args: unknown[]) => T) => (...args: unknown[]) => { calls.push([name, ...clone(args)]); return Promise.resolve(answer(...args)); };
  Reflect.set(window, 'api', {
    platform: 'darwin',
    suggestWorktreePath: rec('suggestWorktreePath', (_id, _repo, ref) => ({ ok: true, path: `/work/demo/${String(ref).replace(/\W+/g, '-') || 'x'}` })),
    listWorktreeBranches: rec('listWorktreeBranches', () => script.branches),
    listEnvFiles: rec('listEnvFiles', () => script.env),
    browseFolder: rec('browseFolder', () => '/work/demo/parent//'),
    createWorktree: rec('createWorktree', () => script.created),
    runWorktreePostCreate: rec('runWorktreePostCreate', () => script.post),
  });
}

const flush = async () => { await vi.advanceTimersByTimeAsync(400); };

beforeAll(() => {
  vi.useFakeTimers();
  Reflect.set(window, '__log', []);
  if (hasLegacy) { legacy = loadLegacy(); legacy.setHome(HOME); }
});

afterAll(() => {
  vi.useRealTimers();
  for (const name of ['__legacy', '__dlg', '__dlgResolve', '__log', 'api']) Reflect.deleteProperty(globalThis, name);
});

function check(name: string, legacyOut: (() => unknown) | null, twinOut: () => unknown) {
  const actual = clone(twinOut());
  if (legacy && legacyOut) {
    const expected = clone(legacyOut());
    expect(actual).toEqual(expected);
    golden.expectGolden(name, expected, { dir: GOLDENS });
  }
  golden.matchGolden(name, actual, { dir: GOLDENS });
}

// --- Pure helpers ---

const REFS = ['feature/my-change', 'a\\b//c', '  spaced name ', '.hidden', '--x--', 'ünï/cødé', '', null, undefined, 'x'.repeat(100), 'fix "q" <b>'];

describe('pure helpers', () => {
  test('wtRefFolderName', () => {
    check('worktrees-create-ref-folder', legacy ? () => REFS.map(r => L().wtRefFolderName(r)) : null, () => REFS.map(r => twin.wtRefFolderName(r)));
  });

  test('wtPreviewTemplate', () => {
    const templates = ['$BASE_PATH.worktrees/$REF_NAME', '$BASE_ROOT/$BASE_NAME-$INDEX', '$PROJECT_ROOT/$REF_NAME/$UNKNOWN', '', undefined, 'no vars'];
    const repos = [repoShop, repoApi, { mainPath: 'C:\\code\\win' }, { mainPath: '/solo' }, {}, null];
    const run = (fn: LegacyApi['wtPreviewTemplate']) => templates.flatMap(t => repos.flatMap(r => ['feat/x', '', null].map(ref => fn(t, r, ref, project.root))));
    check('worktrees-create-preview', legacy ? () => run(L().wtPreviewTemplate) : null, () => run(twin.wtPreviewTemplate));
    expect(twin.wtPreviewTemplate('$PROJECT_ROOT', null, 'x', undefined)).toBe('');
  });

  test('wtOptionsHtml and wtStartPointOptions', () => {
    const items: [string, string, boolean?][] = [['', 'Empty'], ['a"b', 'A <b> & "c"'], ['x', 'Disabled', true], ['y', 'Why']];
    const branchSets = [BRANCHES, NO_BRANCHES, null, undefined, { mainBranch: 'trunk' }, { local: [{ name: 'only-local' }] }];
    const run = (h: Pick<LegacyApi, 'wtOptionsHtml' | 'wtStartPointOptions'>) => ({
      options: ['', 'a"b', 'x', 'nope'].map(sel => normalizedString(h.wtOptionsHtml(items, sel))),
      starts: branchSets.map(b => h.wtStartPointOptions(b)),
    });
    check('worktrees-create-options', legacy ? () => run(L()) : null, () => run(twin));
  });
});

// --- The dialog ---

interface Frame { dialog: HTMLElement; ui: Ui; opts: DialogOptions; errors: string[]; confirms: unknown[] }

function openFrame(opts: DialogOptions): Frame {
  const dialog = document.createElement('div');
  dialog.innerHTML = opts.html;
  document.body.appendChild(dialog);
  const errors: string[] = [];
  const confirms: unknown[] = [];
  const ui: Ui = { dialog, setError: text => errors.push(text), setConfirm: (label, enabled) => confirms.push([label, enabled]) };
  return { dialog, ui, opts, errors, confirms };
}

const q = <T extends Element = HTMLInputElement>(f: Frame, sel: string) => must(f.dialog.querySelector<T>(sel), sel);
function fire(el: Element, type: string) { el.dispatchEvent(new Event(type, { bubbles: true })); }
function type(f: Frame, sel: string, value: string) { const el = q(f, sel); el.value = value; fire(el, 'input'); }
function choose(f: Frame, sel: string, value: string) { const el = q<HTMLSelectElement>(f, sel); el.value = value; fire(el, 'change'); }
function mode(f: Frame, value: string) { const el = q(f, `input[name="wt-c-mode"][value="${value}"]`); el.checked = true; fire(el, 'change'); }

interface Scenario {
  name: string;
  repos: WorktreeRepo[];
  selected: string[];
  from: WorktreeRepo | null;
  settings: (WorktreeSettings & { copyPatterns?: string[]; postCreateCmd?: string; startAfterCreate?: string }) | null;
  script: ApiScript;
}

const CREATED = { ok: true, worktree: { path: '/work/demo/feat-x', branch: 'feat/x' }, copied: ['.env'], attached: true, warnings: [], postCreateCmd: 'npm ci' };
const OK_POST = { ok: true, output: 'installed <3>' };
/** The answer of the legacy page's frame, which its stand-in keeps on the window. */
const resolveLegacyDialog = (answer: unknown): void => { unchecked<(value: unknown) => void>(Reflect.get(window, '__dlgResolve'))(answer); };
const isOutcome = (value: unknown): value is twin.CreateOutcome => typeof value === 'object' && value !== null && 'result' in value;

const scenarios: Scenario[] = [
  {
    name: 'one-repository-all-settings', repos: [repoShop, repoBroken], selected: [SHOP], from: null,
    settings: { copyPatterns: ['.env*', 'a<b>'], postCreateCmd: 'npm ci && "x"', startAfterCreate: 'codex' },
    script: { branches: BRANCHES, env: ENV, created: CREATED, post: OK_POST },
  },
  {
    name: 'two-repositories-pick-second', repos: [repoShop, repoApi, repoBroken], selected: [SHOP, API], from: repoApi, settings: null,
    script: { branches: NO_BRANCHES, env: { files: [], defaults: [] }, created: { ...CREATED, copied: [], attached: false, warnings: ['one <warning>', 'two'], postCreateCmd: undefined }, post: OK_POST },
  },
  {
    name: 'broken-start-falls-back', repos: [repoShop, repoApi], selected: [SHOP, API], from: repoBroken, settings: { startAfterCreate: 'none' },
    script: { branches: unchecked<WtBranches>({ ok: false, error: 'boom' }), env: ENV, created: { ok: false, error: 'git said <no>' }, post: { ok: false, error: 'exit 1', output: 'log' } },
  },
];

/** Run the legacy dialog through a script of interactions; what each step left is the golden. */
async function driveLegacy(s: Scenario) {
  const calls: Calls = [];
  const log = unchecked<unknown[]>(Reflect.get(window, '__log'));
  log.length = 0;
  installApi(calls, s.script);
  const state = L().wtTabState(project.id);
  state.repositories = clone(s.repos);
  state.selectedRepos = s.selected;
  state.settings = s.settings;
  const pending = L().wtCreateDialog(project, s.from ? (state.repositories.find(r => r.id === s.from?.id) ?? null) : null);
  const opts = unchecked<DialogOptions>(Reflect.get(window, '__dlg'));
  const f = openFrame(opts);
  opts.onReady(f.ui);
  await flush();
  return { pending, f, calls, log, opts };
}

function snap(f: Frame, calls: Calls, marks: Record<string, unknown>[]) {
  marks.push({
    html: norm(f.dialog),
    calls: clone(calls.splice(0)),
    errors: f.errors.splice(0),
  });
}

/** The steps both sides take: type, choose, click, submit. */
async function steps(f: Frame, calls: Calls, marks: Record<string, unknown>[], submit: () => Promise<unknown>) {
  snap(f, calls, marks);
  type(f, '#wt-c-branch', 'feat/x');
  await flush();
  snap(f, calls, marks);
  mode(f, 'existing');
  await flush();
  choose(f, '#wt-c-existing', 'feat/cart');
  await flush();
  snap(f, calls, marks);
  mode(f, 'remote');
  await flush();
  if (q<HTMLSelectElement>(f, '#wt-c-remote').options.length > 1) choose(f, '#wt-c-remote', 'upstream/dev');
  type(f, '#wt-c-local', 'dev-local');
  await flush();
  snap(f, calls, marks);
  mode(f, 'detached');
  await flush();
  snap(f, calls, marks);
  q(f, '#wt-c-browse').click();
  await flush();
  snap(f, calls, marks);
  type(f, '#wt-c-path', '/work/demo/mine');
  mode(f, 'new');
  type(f, '#wt-c-branch', 'feat/y');
  await flush();
  snap(f, calls, marks);
  type(f, '#wt-c-branch', '');
  marks.push({ submitEmpty: await submit() });
  snap(f, calls, marks);
  type(f, '#wt-c-branch', 'feat/x');
  mode(f, 'remote');
  choose(f, '#wt-c-remote', q(f, '#wt-c-remote').value);
  marks.push({ submitRemote: await submit() });
  snap(f, calls, marks);
  mode(f, 'existing');
  marks.push({ submitExisting: await submit() });
  mode(f, 'detached');
  marks.push({ submitDetached: await submit() });
  mode(f, 'new');
  for (const box of f.dialog.querySelectorAll<HTMLInputElement>('#wt-c-env input[data-env]')) box.checked = true;
  const post = f.dialog.querySelector<HTMLInputElement>('#wt-c-post');
  if (post) post.checked = false;
  q(f, '#wt-c-after').value = 'terminal';
  marks.push({ submitNew: await submit() });
  snap(f, calls, marks);
}

describe('wtCreateDialog', () => {
  test('no usable repository: no dialog', () => {
    if (legacy) {
      const state = L().wtTabState('p-none');
      state.repositories = clone([repoBroken]);
      state.selectedRepos = [];
      expect(L().wtCreateDialog({ id: 'p-none', root: '' }, null)).toBeNull();
    }
    expect(twin.createRepos([repoBroken])).toEqual([]);
  });

  for (const s of scenarios) {
    test(`${s.name}: markup, controls, submit and what comes after`, async () => {
      const name = `worktrees-create-dialog-${s.name}`;
      const run = async (side: 'legacy' | 'twin') => {
        const marks: Record<string, unknown>[] = [];
        let f: Frame;
        let calls: Calls;
        let submit: () => Promise<unknown>;
        let finish: (last: unknown) => Promise<unknown>;
        if (side === 'legacy') {
          const d = await driveLegacy(s);
          f = d.f; calls = d.calls;
          marks.push({ title: d.opts.title, confirm: d.opts.confirm, wide: d.opts.wide, danger: !!d.opts.danger, html: normalizedString(d.opts.html) });
          submit = () => d.opts.submit(d.f.ui);
          finish = async (last) => {
            // what the real frame does with the answer of the last submit, then wtCreateDialog's `then`
            const ok = last && !(typeof last === 'object' && 'error' in (last as object));
            resolveLegacyDialog(ok ? last : null);
            const outcome = await d.pending;
            return { outcome, log: clone(d.log) };
          };
        } else {
          const state = twinState(s);
          const html = twin.createDialogHtml(state.repos, state.current, s.settings ?? {}, HOME);
          calls = [];
          installApi(calls, s.script);
          marks.push({ title: 'New worktree', confirm: 'Create worktree', wide: true, danger: false, html: normalizedString(html) });
          f = openFrame(partly<DialogOptions>({ html }));
          const api: twin.CreateApi = (n, ...a) => (Reflect.get(window.api, n) as (...x: unknown[]) => Promise<never>)(...a);
          const handle = twin.wireCreateForm(f.ui, { projectId: project.id, repos: state.repos, start: state.current, api });
          await flush();
          submit = () => handle.submit();
          finish = async (last) => {
            const log: unknown[] = [];
            const ok = last && !(typeof last === 'object' && 'error' in (last as object));
            if (!ok) return { outcome: null, log };
            const made = narrowed(last, isOutcome, 'what Create gave');
            await twin.wtAfterCreate(project.id, made, {
              api,
              setNotice: notice => log.push({ notice }),
              reload: async () => { log.push({ reload: true }); },
              startSession: async (wt, runtime) => { log.push({ start: [wt.path, runtime] }); },
            });
            return { outcome: made.result, log };
          };
        }
        await steps(f, calls, marks, submit);
        const last = marks.findLast(m => 'submitNew' in m)?.submitNew;
        marks.push({ after: await finish(last) });
        marks.push({ calls: clone(calls.splice(0)) });
        f.dialog.remove();
        return marks;
      };
      const mine = await run('twin');
      if (legacy) {
        const expected = await run('legacy');
        expect(mine).toEqual(expected);
        golden.expectGolden(name, { marks: expected }, { dir: GOLDENS });
      }
      golden.matchGolden(name, { marks: mine }, { dir: GOLDENS });
    });
  }

  test('the helpers the dialog reads', () => {
    const f = { mode: 'remote' as const, branch: ' b ', existing: 'e', remote: 'origin/r', local: '  ', detach: '', };
    expect(twin.createRefFor(f, null)).toBe('origin/r');
    expect(twin.createRefFor({ ...f, mode: 'detached' }, { mainBranch: 'main' })).toBe('main');
    expect(twin.createRefFor({ ...f, mode: 'detached' }, null)).toBe('detached');
    expect(twin.createRefFor({ ...f, mode: 'new' }, null)).toBe('b');
    expect(twin.createBrowsePath('/p//', 'feat/x', '')).toBe('/p/feat-x');
    expect(twin.createBrowsePath('/p', '', '/a/b/')).toBe('/p/b');
    expect(twin.createBrowsePath('/p', '', '')).toBe('/p/worktree');
  });
});

/** The repositories and the start one, as wtCreateDialog picks them from the tab. */
function twinState(s: Scenario) {
  const shown = s.repos.length <= 1 ? s.repos : (() => {
    const hit = s.repos.filter(r => s.selected.includes(r.id) || (r.attachedFolders ?? []).some(p => s.selected.includes(p)));
    return hit.length ? hit : [s.repos[0]];
  })();
  const repos = twin.createRepos(shown);
  const from = s.from ? repos.find(r => r.id === s.from?.id) ?? null : null;
  return { repos, current: twin.createStartRepo(from, repos) };
}

// --- The same dialog over the React shell (worktrees-create-dialog.tsx) ---

describe('wtCreateDialog over the React shell', () => {
  const s = scenarios[0];
  const NAME = 'worktrees-create-react-flow';

  /** Open, wait for the lists, name a branch, press Create; what was asked and said. */
  test('the legacy dialog and the React one make the same calls and notices', async () => {
    const run = async (side: 'legacy' | 'react') => {
      const log: unknown[] = [];
      let calls: Calls = [];
      let body: string;
      let outcome: unknown;
      if (side === 'legacy') {
        const d = await driveLegacy(s);
        calls = d.calls;
        body = norm(d.f.dialog);
        type(d.f, '#wt-c-branch', 'feat/x');
        await flush();
        const answer = await d.opts.submit(d.f.ui);
        resolveLegacyDialog(answer);
        outcome = await d.pending;
        log.push(...d.log);
        d.f.dialog.remove();
      } else {
        installApi(calls, s.script);
        const host: WtCreateHost = {
          tabState: () => {
            const tab = { repositories: clone(s.repos), selectedRepos: s.selected, settings: s.settings, dialogOpen: false };
            return tab;
          },
          setNotice: (_p, notice) => { log.push({ notice }); },
          reload: () => { log.push({ reload: true }); return Promise.resolve(); },
          sessionsByWorktree: () => new Map(),
          startSession: (_p, wt, runtime) => { log.push({ start: [wt.path, runtime] }); return Promise.resolve(); },
        };
        const pending = reactCreateDialog(project, null, host, HOME);
        await act(async () => { await flush(); });
        const dialog = first(document, '.wt-dialog-body');
        body = norm(dialog);
        const input = must(dialog.querySelector<HTMLInputElement>('#wt-c-branch'), 'branch');
        await act(async () => { input.value = 'feat/x'; fire(input, 'input'); await flush(); });
        await act(async () => { first(document, '.add-project-add-btn').click(); await flush(); });
        outcome = await pending;
      }
      return { body, calls: clone(calls), log, outcome };
    };
    const mine = await run('react');
    expect(document.querySelector('.add-project-overlay')).toBeNull();
    if (legacy) {
      const expected = await run('legacy');
      expect(mine).toEqual(expected);
      golden.expectGolden(NAME, expected, { dir: GOLDENS });
    }
    golden.matchGolden(NAME, mine, { dir: GOLDENS });
  });
});
