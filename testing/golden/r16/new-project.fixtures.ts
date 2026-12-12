// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The scenarios the New project dialog is captured and compared with: made-up
// demo data and the steps to drive the dialog (open it, type, tick, choose,
// click, press Escape or Enter), written once against an abstract Driver. The
// legacy capture (new-project.capture.test.ts) runs them on showNewProjectDialog
// of projects-view.js and writes the goldens; the React twin
// (src/renderer/views/new-project/new-project.golden.test.tsx) runs the same
// steps and must match them.
//
// What the dialog reaches outside itself (projectsUi, activeTab, setProjectTab,
// saveProjectsUi, loadProjects, showProjectOverview, the Projects sidebar tab,
// alert) is stubbed by makeHost, which records it as effects.

export interface DemoFolder { path: string; mode?: string | null }
export interface OpenOptions { name?: string; folders?: DemoFolder[] }

/** What a scenario needs from the page around the dialog. */
export interface PageSetup {
  /** The value of the legacy global activeTab. */
  activeTab?: string;
  /** False removes the Projects sidebar tab from the page. */
  projectsTab?: boolean;
}

/** What a scenario drives: the same calls on the legacy page and on the React twin. */
export interface Driver {
  setup(setup: PageSetup): void;
  /** Opens the dialog (and waits for the function to return). */
  open(options?: OpenOptions): Promise<void>;
  /** Clicks the `nth` match of the selector (default the first). */
  click(selector: string, nth?: number): Promise<void>;
  input(selector: string, value: string, nth?: number): Promise<void>;
  /** Ticks or unticks a checkbox the way a click does. */
  check(selector: string, on: boolean, nth?: number): Promise<void>;
  keydown(selector: string, key: string): Promise<void>;
  focus(selector: string): Promise<void>;
  /** Runs a step (releasing a deferred answer) the way an interaction does. */
  act(fn: () => void): Promise<void>;
  settle(): Promise<void>;
  /** Records the dialog's HTML, the api calls, effects and alerts since the last snap, the focused element. */
  snap(label: string): void;
}

export interface Built {
  /** Canned answers of window.api (fresh for each run). */
  results: Record<string, unknown>;
  run: (d: Driver) => Promise<void>;
}

export interface Host {
  projectsUi: { selectedProjectId: string | null };
  activeTab: string;
  setProjectTab(id: unknown, tab: unknown): void;
  saveProjectsUi(): void;
  loadProjects(): Promise<void>;
  showProjectOverview(): void;
}

/** The legacy globals the dialog calls after Create, recording what they were asked. */
export function makeHost(effects: unknown[]): Host {
  return {
    projectsUi: { selectedProjectId: 'p-old' },
    activeTab: 'sessions',
    setProjectTab(id, tab) { effects.push({ setProjectTab: [id, tab] }); },
    saveProjectsUi() { effects.push({ saveProjectsUi: true }); },
    async loadProjects() {
      effects.push({ loadProjects: 'start' });
      await Promise.resolve();
      effects.push({ loadProjects: 'done' });
    },
    showProjectOverview() { effects.push({ showProjectOverview: true }); },
  };
}

/** The page the dialog opens in: the Projects sidebar tab it may click. */
export const PAGE_BODY = '<button class="sidebar-tab" data-tab="projects">Projects</button>';

const deferred = <T = unknown>() => {
  let resolve!: (value: T) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<T>((res, rej) => { resolve = res; reject = rej; });
  return { promise, resolve, reject };
};

const HOME = '/work/demo';
const ROOT = `${HOME}/Axiboard`;
export const NOTES = `${HOME}/notes`;
export const SHOP = `${HOME}/shop`;
export const API = `${HOME}/api`;
export const MONO = `${HOME}/mono`;
export const DOCS = `${HOME}/docs`;

const GIT: Record<string, unknown> = {
  [NOTES]: { git: false },
  [DOCS]: { git: false },
  [SHOP]: { git: true, branch: 'main' },
  [API]: { git: true, branch: 'develop' },
  [MONO]: { git: true, branch: 'main' },
};

const ENV: Record<string, unknown> = {
  [API]: { files: ['.env', '.env.local', 'packages/web/.env'], defaults: ['.env'] },
  [MONO]: { files: ['.env', 'libs/core/.env'], defaults: ['.env', 'libs/core/.env'] },
};

const FOUND_MONO = {
  repos: [
    { path: `${MONO}/libs/core`, rel: 'libs/core', kind: 'submodule' },
    { path: `${MONO}/tools/lint`, rel: 'tools/lint', kind: 'checkout' },
    { path: `${MONO}/vendor/<x>`, rel: 'vendor/<x>', kind: 'clone' },
  ],
};

/** The answers a dialog gets when nothing is held back. */
function base(): Record<string, unknown> {
  return {
    getProjectsRoot: ROOT,
    getFolderGitStatus: (p: string) => Promise.resolve(GIT[p] ?? { git: false }),
    listEnvFiles: (p: string) => Promise.resolve(ENV[p] ?? { files: [], defaults: [] }),
    findFolderRepositories: (p: string) => Promise.resolve(p === MONO ? FOUND_MONO : { repos: [] }),
    createProject: () => Promise.resolve({ project: { id: 'p-new' } }),
  };
}

const CREATE = '.add-project-add-btn';
const CANCEL = '.add-project-cancel-btn';
const NAME = '#np-name';
const row = (p: string) => `[data-path="${p}"]`;
const ASK_IN_PLACE = '.np-ask-btn[data-mode="in-place"]';
const ASK_WORKTREE = '.np-ask-btn--wt';
const SHARED = '#np-shared-branch';
const SHARED_BRANCH = '#np-branch-name';
const ADD = '#np-add-folder';
const CHANGE = '#np-branch-change';
/** The Select all / Select none buttons of a row's nth checklist (0: all of the first, 1: none of the first, 2, 3: second). */
const LINKS = '.np-env-actions .np-link';
const FOUND_BOXES = '[aria-label^="Repositories found"] input';
const ENV_BOXES = '[aria-label^="Environment files"] input';
const ROW_BRANCH = '.np-folder-branch input';

const FOLDERS_ASKING: DemoFolder[] = [{ path: NOTES }, { path: SHOP }, { path: API }];

export const SCENARIOS: Record<string, () => Built> = {
  'open-empty': () => ({
    // Nothing answers getProjectsRoot: the preview shows the default root.
    results: {},
    async run(d) {
      await d.open();
      d.snap('open');
    },
  }),
  'open-name-and-folders': () => ({
    results: base(),
    async run(d) {
      await d.open({ name: 'Demo <shop> & co', folders: FOLDERS_ASKING });
      d.snap('open');
    },
  }),
  'open-folder-with-repositories': () => ({
    results: base(),
    async run(d) {
      await d.open({ name: 'Monorepo', folders: [{ path: MONO }, { path: NOTES }] });
      d.snap('open');
    },
  }),
  'open-decided-by-caller': () => ({
    results: base(),
    async run(d) {
      await d.open({ folders: [{ path: SHOP, mode: 'worktree' }, { path: API, mode: 'in-place' }, { path: DOCS, mode: 'worktree' }] });
      d.snap('open');
    },
  }),
  'open-search-limited': () => ({
    results: { ...base(), findFolderRepositories: () => Promise.resolve({ repos: [{ path: `${NOTES}/one`, rel: 'one', kind: 'clone' }], limited: true }) },
    async run(d) {
      await d.open({ folders: [{ path: NOTES }] });
      d.snap('open');
    },
  }),
  'open-search-failed': () => ({
    results: { ...base(), findFolderRepositories: () => Promise.reject(new Error('no access')) },
    async run(d) {
      await d.open({ folders: [{ path: NOTES }] });
      d.snap('open');
    },
  }),
  'open-search-empty-answer': () => ({
    results: { ...base(), findFolderRepositories: () => Promise.resolve(null) },
    async run(d) {
      await d.open({ folders: [{ path: SHOP }] });
      d.snap('open');
    },
  }),
  'open-git-status-fails': () => ({
    results: { ...base(), getFolderGitStatus: () => Promise.reject(new Error('boom')), listEnvFiles: () => Promise.reject(new Error('boom')) },
    async run(d) {
      await d.open({ folders: [{ path: SHOP }] });
      d.snap('open');
    },
  }),
  'open-root-fails': () => ({
    results: { ...base(), getProjectsRoot: () => Promise.reject(new Error('no root')) },
    async run(d) {
      await d.open({ name: 'x' });
      d.snap('open');
    },
  }),
  'answers-arrive-late': () => {
    const git = deferred();
    const env = deferred();
    const find = deferred();
    return {
      results: {
        ...base(),
        getFolderGitStatus: (p: string) => (p === SHOP ? git.promise : Promise.resolve(GIT[p])),
        listEnvFiles: (p: string) => (p === SHOP ? env.promise : Promise.resolve({ files: [], defaults: [] })),
        findFolderRepositories: () => find.promise,
      },
      async run(d) {
        await d.open({ name: 'late', folders: [{ path: SHOP }, { path: NOTES }] });
        d.snap('open: still asking the folders');
        // Enter waits for the repositories, and Create is disabled meanwhile.
        await d.focus(NAME);
        await d.keydown(NAME, 'Enter');
        d.snap('enter while looking');
        await d.act(() => git.resolve({ git: true, branch: 'main' }));
        d.snap('git status of the first folder');
        await d.act(() => env.resolve({ files: ['.env'], defaults: ['.env'] }));
        d.snap('env files');
        await d.act(() => find.resolve({ repos: [{ path: `${SHOP}/sub`, rel: 'sub', kind: 'checkout' }] }));
        d.snap('repositories found');
      },
    };
  },
  'choose-as-it-is': () => ({
    results: base(),
    async run(d) {
      await d.open({ name: 'Shop', folders: FOLDERS_ASKING });
      await d.click(`${row(SHOP)} ${ASK_IN_PLACE}`);
      d.snap('shop as it is');
      await d.click(`${row(API)} ${ASK_IN_PLACE}`);
      d.snap('api as it is');
    },
  }),
  'choose-new-worktree': () => ({
    results: base(),
    async run(d) {
      await d.open({ name: 'Shop', folders: FOLDERS_ASKING });
      await d.click(`${row(API)} ${ASK_WORKTREE}`);
      d.snap('api in a worktree: env files, branch line');
      await d.click(`${row(SHOP)} ${ASK_WORKTREE}`);
      d.snap('shop in a worktree too');
    },
  }),
  'branch-shared': () => ({
    results: base(),
    async run(d) {
      await d.open({ name: 'My Project', folders: [{ path: SHOP, mode: 'worktree' }, { path: API, mode: 'worktree' }] });
      d.snap('open');
      await d.click(CHANGE);
      d.snap('change opened (focus on the branch)');
      await d.input(SHARED_BRANCH, 'feature/cart');
      d.snap('shared branch typed');
      await d.input(NAME, 'Renamed <it>');
      d.snap('name typed: the preview follows, the rows keep their line');
      await d.click(CHANGE);
      d.snap('change closed');
      await d.click(CHANGE);
      d.snap('change opened again');
      await d.input(SHARED_BRANCH, '');
      d.snap('shared branch cleared: the name of the project');
    },
  }),
  'branch-per-repository': () => ({
    results: base(),
    async run(d) {
      await d.open({ name: 'Per Repo', folders: [{ path: SHOP, mode: 'worktree' }, { path: API, mode: 'worktree' }, { path: DOCS, mode: 'in-place' }] });
      await d.check(SHARED, false);
      d.snap('shared unticked: a branch field on each worktree row');
      await d.input(ROW_BRANCH, 'shop-work', 0);
      d.snap('first branch typed');
      await d.input(ROW_BRANCH, 'api-work', 1);
      d.snap('second branch typed');
      await d.input(NAME, 'Another Name');
      d.snap('name typed: rows keep their detail line and placeholder');
      await d.click(CHANGE);
      d.snap('change: nothing to focus');
      await d.check(SHARED, true);
      d.snap('shared again');
      await d.check(SHARED, false);
      d.snap('shared unticked again: the typed branches are kept');
    },
  }),
  'branch-line-follows-worktrees': () => ({
    results: base(),
    async run(d) {
      await d.open({ name: 'Follow', folders: FOLDERS_ASKING });
      await d.click(`${row(SHOP)} ${ASK_WORKTREE}`);
      await d.click(CHANGE);
      d.snap('change opened');
      await d.click(`${row(SHOP)} .np-x`);
      d.snap('the worktree is removed: the branch box closes');
      await d.click(`${row(API)} ${ASK_WORKTREE}`);
      d.snap('another worktree: the branch box stays closed');
    },
  }),
  'checklists': () => ({
    results: base(),
    async run(d) {
      await d.open({ name: 'Mono', folders: [{ path: MONO }] });
      d.snap('open');
      await d.click(`${row(MONO)} ${LINKS}`, 1);
      d.snap('repositories: select none');
      await d.check(`${row(MONO)} ${FOUND_BOXES}`, true, 1);
      d.snap('repositories: one ticked');
      await d.click(`${row(MONO)} ${LINKS}`, 0);
      d.snap('repositories: select all');
      await d.check(`${row(MONO)} ${FOUND_BOXES}`, false, 0);
      d.snap('repositories: one unticked');
      await d.click(`${row(MONO)} ${ASK_WORKTREE}`);
      d.snap('worktree: env files listed');
      await d.click(`${row(MONO)} ${LINKS}`, 3);
      d.snap('env files: select none');
      await d.check(`${row(MONO)} ${ENV_BOXES}`, true, 0);
      d.snap('env files: one ticked');
      await d.click(`${row(MONO)} ${LINKS}`, 2);
      d.snap('env files: select all');
      await d.check(`${row(MONO)} ${ENV_BOXES}`, false, 1);
      d.snap('env files: second unticked');
    },
  }),
  'remove-folder': () => ({
    results: base(),
    async run(d) {
      await d.open({ name: 'Rm', folders: [{ path: SHOP, mode: 'worktree' }, { path: NOTES }, { path: API }] });
      await d.click(`${row(NOTES)} .np-x`);
      d.snap('notes removed');
      await d.click(`${row(SHOP)} .np-x`);
      d.snap('shop removed');
      await d.click(`${row(API)} .np-x`);
      d.snap('all removed: none yet');
    },
  }),
  'add-folder': () => {
    const picks: Array<string | null | undefined> = [DOCS, DOCS, null, undefined, SHOP, API];
    return {
      results: { ...base(), browseFolders: () => { const pick = picks.shift(); return Promise.resolve(pick ? [pick] : pick); } },
      async run(d) {
        await d.open({ name: 'Add' });
        d.snap('open');
        await d.click('#np-add-folder');
        d.snap('docs added (the first folder is searched)');
        await d.click('#np-add-folder');
        d.snap('docs again: ignored');
        await d.click('#np-add-folder');
        d.snap('browse cancelled (null)');
        await d.click('#np-add-folder');
        d.snap('browse cancelled (undefined)');
        await d.click('#np-add-folder');
        d.snap('shop added: asks');
        await d.click('#np-add-folder');
        d.snap('api added');
      },
    };
  },
  'create-without-name': () => ({
    results: base(),
    async run(d) {
      await d.open({ name: '   ', folders: [{ path: NOTES }] });
      await d.focus(ADD);
      await d.click(CREATE);
      d.snap('error, focus on the name');
      await d.input(NAME, 'Named');
      await d.click(CREATE);
      d.snap('created');
    },
  }),
  'create-in-place': () => ({
    results: base(),
    async run(d) {
      await d.open({ name: ' Docs site ', folders: [{ path: NOTES }, { path: DOCS }] });
      await d.click(CREATE);
      d.snap('created: the tab is clicked');
    },
  }),
  'create-worktrees': () => ({
    results: base(),
    async run(d) {
      await d.open({ name: 'Big Shop', folders: [{ path: MONO }, { path: SHOP }, { path: NOTES }] });
      await d.click(`${row(MONO)} ${ASK_WORKTREE}`);
      await d.click(`${row(SHOP)} ${ASK_IN_PLACE}`);
      await d.click(`${row(MONO)} ${LINKS}`, 1);
      await d.check(`${row(MONO)} ${FOUND_BOXES}`, true, 0);
      await d.check(`${row(MONO)} ${ENV_BOXES}`, false, 1);
      await d.click(CHANGE);
      await d.input(SHARED_BRANCH, 'topic/big');
      d.snap('ready');
      await d.click(CREATE);
      d.snap('created');
    },
  }),
  'create-per-repository-branches': () => ({
    results: base(),
    async run(d) {
      await d.open({ name: 'Per', folders: [{ path: SHOP, mode: 'worktree' }, { path: API, mode: 'worktree' }, { path: DOCS }] });
      await d.check(SHARED, false);
      await d.input(ROW_BRANCH, '  shop-work  ', 0);
      d.snap('ready');
      await d.click(CREATE);
      d.snap('created');
    },
  }),
  'create-on-the-projects-tab': () => ({
    results: base(),
    async run(d) {
      d.setup({ activeTab: 'projects' });
      await d.open({ name: 'Here', folders: [{ path: NOTES }] });
      await d.click(CREATE);
      d.snap('created: the overview is shown');
    },
  }),
  'create-without-sidebar-tab': () => ({
    results: base(),
    async run(d) {
      d.setup({ projectsTab: false });
      await d.open({ name: 'Nowhere', folders: [{ path: NOTES }] });
      await d.click(CREATE);
      d.snap('created: no tab to click');
    },
  }),
  'create-without-project-in-answer': () => ({
    results: { ...base(), createProject: () => Promise.resolve({}) },
    async run(d) {
      await d.open({ name: 'Bare' });
      await d.click(CREATE);
      d.snap('created');
    },
  }),
  'create-with-worktree-errors': () => ({
    results: { ...base(), createProject: () => Promise.resolve({ project: { id: 'p-new' }, errors: ['shop: branch exists', 'api: locked'] }) },
    async run(d) {
      await d.open({ name: 'Partial', folders: [{ path: SHOP, mode: 'worktree' }] });
      await d.click(CREATE);
      d.snap('created, alert shown');
    },
  }),
  'create-pending': () => {
    const gate = deferred();
    return {
      results: { ...base(), createProject: () => gate.promise },
      async run(d) {
        await d.open({ name: 'Slow', folders: [{ path: SHOP, mode: 'worktree' }] });
        await d.click(CREATE);
        d.snap('creating worktrees');
        await d.act(() => gate.resolve({ project: { id: 'p-slow' } }));
        d.snap('created');
      },
    };
  },
  'create-pending-in-place': () => {
    const gate = deferred();
    return {
      results: { ...base(), createProject: () => gate.promise },
      async run(d) {
        await d.open({ name: 'Slow', folders: [{ path: NOTES }] });
        await d.click(CREATE);
        d.snap('creating');
        await d.act(() => gate.resolve({ error: 'The name is taken.' }));
        d.snap('error shown, button back');
        await d.click(CREATE);
        d.snap('second try');
      },
    };
  },
  'create-answers-an-error': () => ({
    results: { ...base(), createProject: () => Promise.resolve({ error: 'Folder <exists>.' }) },
    async run(d) {
      await d.open({ name: 'Dup', folders: [{ path: SHOP }] });
      await d.click(`${row(SHOP)} ${ASK_IN_PLACE}`);
      await d.click(CREATE);
      d.snap('error shown');
    },
  }),
  'create-answers-nothing': () => ({
    results: { ...base(), createProject: () => Promise.resolve(undefined) },
    async run(d) {
      await d.open({ name: 'Void' });
      await d.click(CREATE);
      d.snap('default message');
    },
  }),
  'create-throws': () => ({
    results: { ...base(), createProject: () => Promise.reject(new Error('ipc down')) },
    async run(d) {
      await d.open({ name: 'Thrown' });
      await d.click(CREATE);
      d.snap('message of the error');
    },
  }),
  'create-throws-at-once': () => ({
    results: { ...base(), createProject: () => { throw new Error('sync failure'); } },
    async run(d) {
      await d.open({ name: 'Thrown' });
      await d.click(CREATE);
      d.snap('message of the error');
    },
  }),
  'create-with-undecided-repository-by-enter': () => ({
    results: base(),
    async run(d) {
      await d.open({ name: 'Undecided', folders: [{ path: SHOP }] });
      d.snap('create is disabled');
      await d.focus(NAME);
      await d.keydown(NAME, 'Enter');
      d.snap('enter creates it in place anyway');
    },
  }),
  'cancel': () => ({
    results: base(),
    async run(d) {
      await d.open({ name: 'Never' });
      await d.click(CANCEL);
      d.snap('closed');
    },
  }),
  'escape': () => ({
    results: base(),
    async run(d) {
      await d.open({ name: 'Never' });
      await d.keydown(NAME, 'Escape');
      d.snap('closed');
    },
  }),
  'enter-in-the-name': () => ({
    results: base(),
    async run(d) {
      await d.open({ name: 'By enter', folders: [{ path: NOTES }] });
      await d.keydown(NAME, 'Enter');
      d.snap('created');
    },
  }),
  'enter-in-the-branch': () => ({
    results: base(),
    async run(d) {
      await d.open({ name: 'By enter', folders: [{ path: SHOP, mode: 'worktree' }] });
      await d.click(CHANGE);
      await d.focus(SHARED_BRANCH);
      await d.keydown(SHARED_BRANCH, 'Enter');
      d.snap('created');
    },
  }),
  'enter-elsewhere-and-other-keys': () => ({
    results: base(),
    async run(d) {
      await d.open({ name: 'Keys', folders: [{ path: NOTES }] });
      await d.focus(ADD);
      await d.keydown(ADD, 'Enter');
      d.snap('enter on the Add folder button: nothing');
      await d.focus(NAME);
      await d.keydown(NAME, 'a');
      await d.keydown(NAME, 'Tab');
      d.snap('other keys: nothing');
    },
  }),
};
