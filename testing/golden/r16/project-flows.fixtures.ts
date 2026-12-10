// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The project flows (legacy/projects-view.js, promptNewTrack ... removeProjectFlow):
// the rename, attach, detach, delete-track, mark-done and stop-all flows with their
// dialogs, the snooze functions and the remove-project confirmation. Scenarios are
// written once against an abstract Driver: the legacy capture
// (project-flows.capture.test.ts) runs them on the extracted legacy code and writes the
// goldens; the TypeScript and React twin (src/renderer/views/project-flows/
// project-flows.golden.test.tsx) runs the same steps and must match them.
//
// The flows read many globals of the other legacy scripts. A World stands in for all of
// them (plain functions that record what they were asked, plain state), the same
// object on both sides: on the legacy side its members become window globals, on the
// twin side it is the environment the flows are built over.
// Made-up demo data only.
/// <reference lib="dom" />

export const NOW = Date.UTC(2026, 0, 1, 12);
export const HOME = '/work/demo';

type Json = Record<string, unknown>;

export interface DemoFolder { path: string; mode: string; branch?: string }
export interface DemoProject {
  id: string;
  name: string;
  slug?: string;
  root?: string;
  status?: string;
  snoozedUntil?: string | null;
  folders?: DemoFolder[];
}

/** What the legacy globals the flows call are replaced by; every call lands in `effects`. */
export interface World {
  effects: unknown[];
  // Knobs of a scenario.
  promptAnswers: Array<string | null>;
  running: Set<string>;
  tasks: Json[];
  projectSessions: Record<string, Json[]>;
  schedules: Json[];
  attention: boolean;
  treeProjects: Json[];
  gitStatusFails: boolean;
  lastFolder: string | null;
  branchName: string | null;
  // The globals.
  projectsUi: { selectedProjectId: string | null; trackByProject: Record<string, string>; navigationByProject: Map<string, unknown>; snoozedKey?: string };
  placeholder: HTMLElement;
  sessionMap: Map<string, Json>;
  activePtyIds: Set<string>;
  sessionBusyState: Map<string, boolean>;
  PICONS: { clock(size: number): string };
  loadProjects(): Promise<void>;
  showPromptDialog(options: Json): Promise<string | null>;
  gitGraphOpenDialog(options: GgOptions): GgHandle;
  saveProjectsUi(): void;
  leaveProjectViews(): void;
  renderProjectList(): void;
  pollActiveSessions(): void;
  projectSessionsAll(project: DemoProject): Json[];
  isSessionRunning(id: string): boolean;
  taskPseudoProject(project: DemoProject): { tasks: Json[] };
  sessionTitle(session: Json): string;
  pathBasename(p: string): string;
  shortPathLabel(p: string): string;
  lastAttachedFolder(project: DemoProject): string | null;
  projectBranchName(project: DemoProject): string | null;
  forgetTerminalHistory(id: string): void;
  forgetPersistedTerminalSession(id: string): void;
  persistTerminalSession(session: Json): void;
  groupState(sessions: Json[]): string;
  currentProjectTree(): { projects: Json[] };
  schedulesForProject(project: DemoProject): Json[];
}

export interface GgOptions {
  title: string;
  bodyHtml: string;
  primaryLabel?: string;
  primaryDanger?: boolean;
  focusSelector?: string;
  onSubmit?: () => unknown;
  onCancel?: () => void;
}
export interface GgHandle { dialog: HTMLElement; close(): void }

/** The names of the World that are page globals (all but the scenario knobs and the effects log). */
export const GLOBAL_NAMES = [
  'projectsUi', 'placeholder', 'sessionMap', 'activePtyIds', 'sessionBusyState', 'PICONS', 'loadProjects', 'showPromptDialog',
  'gitGraphOpenDialog', 'saveProjectsUi', 'leaveProjectViews', 'renderProjectList', 'pollActiveSessions', 'projectSessionsAll',
  'isSessionRunning', 'taskPseudoProject', 'sessionTitle', 'pathBasename', 'shortPathLabel', 'lastAttachedFolder',
  'projectBranchName', 'forgetTerminalHistory', 'forgetPersistedTerminalSession', 'persistTerminalSession', 'groupState',
  'currentProjectTree', 'schedulesForProject',
] as const;

export const SHOP: DemoProject = {
  id: 'p1', name: 'Shop <demo>', slug: 'shop', root: `${HOME}/shop`, status: 'active',
  folders: [
    { path: `${HOME}/shop`, mode: 'in-place' },
    { path: `${HOME}/shop.worktrees/feat`, mode: 'worktree', branch: 'feat/cart' },
  ],
};
const WEB_FOLDERS: DemoFolder[] = [
  { path: `${HOME}/web.worktrees/a`, mode: 'worktree', branch: 'a' },
  { path: `${HOME}/web.worktrees/b`, mode: 'worktree' },
  { path: `${HOME}/web`, mode: 'in-place' },
];
export const WEB: DemoProject = { id: 'p2', name: 'Web', slug: 'web', root: `${HOME}/web`, status: 'active', folders: WEB_FOLDERS };
export const PLAIN: DemoProject = { id: 'p3', name: 'Plain', slug: 'plain', root: `${HOME}/plain`, status: 'active', folders: [{ path: `${HOME}/plain`, mode: 'in-place' }] };

const session = (fields: Json): Json => ({ type: 'claude', ...fields });

/** The state a scenario starts from: the same on both sides. */
export function createWorld(document: Document): World {
  const effects: unknown[] = [];
  const record = (entry: Json): void => { effects.push(entry); };
  const world: World = {
    effects,
    promptAnswers: [],
    running: new Set(),
    tasks: [],
    projectSessions: {},
    schedules: [],
    attention: false,
    treeProjects: [],
    gitStatusFails: false,
    lastFolder: `${HOME}/last`,
    branchName: null,
    projectsUi: { selectedProjectId: null, trackByProject: {}, navigationByProject: new Map() },
    placeholder: document.createElement('div'),
    sessionMap: new Map<string, Json>([
      ['s1', session({ sessionId: 's1', trackId: 't1', name: 'Fix login' })],
      ['s2', session({ sessionId: 's2', trackId: 't1', type: 'terminal' })],
      ['s3', session({ sessionId: 's3', trackId: 't2' })],
      ['s4', session({ sessionId: 's4', trackId: null, type: 'terminal' })],
    ]),
    activePtyIds: new Set(['s1', 's2', 's3']),
    sessionBusyState: new Map<string, boolean>(),
    PICONS: { clock: (size: number) => `<svg class="clock" width="${size}"></svg>` },
    loadProjects: async () => { record({ loadProjects: true }); },
    showPromptDialog: async (options) => { record({ prompt: options }); return world.promptAnswers.length ? (world.promptAnswers.shift() as string | null) : null; },
    gitGraphOpenDialog: (options) => fakeGitGraphDialog(document, options),
    saveProjectsUi: () => record({ saveProjectsUi: true }),
    leaveProjectViews: () => record({ leaveProjectViews: true }),
    renderProjectList: () => record({ renderProjectList: true }),
    pollActiveSessions: () => record({ pollActiveSessions: true }),
    projectSessionsAll: (project) => world.projectSessions[project.id] || [],
    isSessionRunning: (id) => world.running.has(id),
    taskPseudoProject: () => ({ tasks: world.tasks }),
    sessionTitle: (s) => String(s.name || s.summary || s.sessionId),
    pathBasename: (p) => p.split('/').filter(Boolean).pop() || p,
    shortPathLabel: (p) => (p.startsWith(HOME) ? `~${p.slice(HOME.length)}` : p),
    lastAttachedFolder: () => world.lastFolder,
    projectBranchName: () => world.branchName,
    forgetTerminalHistory: (id) => record({ forgetTerminalHistory: id }),
    forgetPersistedTerminalSession: (id) => record({ forgetPersistedTerminalSession: id }),
    persistTerminalSession: (s) => record({ persistTerminalSession: { sessionId: s.sessionId, trackId: s.trackId, formerTrackName: s.formerTrackName } }),
    groupState: () => (world.attention ? 'attention' : 'idle'),
    currentProjectTree: () => ({ projects: world.treeProjects }),
    schedulesForProject: () => world.schedules,
  };
  return world;
}

/** A stand-in for git-graph-dialogs.js gitGraphOpenDialog (RF2's), with the same scaffold and keys. */
function fakeGitGraphDialog(document: Document, options: GgOptions): GgHandle {
  const { title, bodyHtml, primaryLabel = 'OK', primaryDanger = false, focusSelector, onSubmit, onCancel } = options;
  const overlay = document.createElement('div');
  overlay.className = 'add-project-overlay gg-dialog-overlay';
  const dialog = document.createElement('div');
  dialog.className = 'add-project-dialog gg-dialog';
  dialog.setAttribute('role', 'dialog');
  dialog.setAttribute('aria-modal', 'true');
  const text = (value: string): string => value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  dialog.innerHTML = `
    <h3>${text(title)}</h3>
    <div class="gg-dialog-body">${bodyHtml}</div>
    <div class="gg-dialog-error" role="alert" hidden></div>
    <div class="add-project-actions">
      <button type="button" class="add-project-cancel-btn gg-dialog-cancel">Cancel</button>
      <button type="button" class="add-project-add-btn gg-dialog-primary${primaryDanger ? ' gg-dialog-primary-danger' : ''}">${text(primaryLabel)}</button>
    </div>`;
  overlay.appendChild(dialog);
  document.body.appendChild(overlay);
  let closed = false;
  const error = dialog.querySelector('.gg-dialog-error') as HTMLElement;
  const close = (): void => {
    if (closed) return;
    closed = true;
    overlay.remove();
    document.removeEventListener('keydown', onKey, true);
  };
  const cancel = (): void => { close(); if (onCancel) onCancel(); };
  const submit = async (): Promise<void> => {
    if (closed || !onSubmit) return;
    error.textContent = '';
    error.hidden = true;
    try { await onSubmit(); } catch (err) {
      if (!closed) { error.textContent = (err as { message?: string }).message || String(err); error.hidden = false; }
    }
  };
  function onKey(e: KeyboardEvent): void {
    if (closed) return;
    if (e.key === 'Escape') { e.stopPropagation(); cancel(); return; }
    if (e.key === 'Enter') { e.preventDefault(); void submit(); }
  }
  document.addEventListener('keydown', onKey, true);
  (dialog.querySelector('.gg-dialog-cancel') as HTMLButtonElement).onclick = cancel;
  (dialog.querySelector('.gg-dialog-primary') as HTMLButtonElement).onclick = () => { void submit(); };
  const toFocus = dialog.querySelector(focusSelector || 'input,select,textarea') as HTMLInputElement | null;
  if (toFocus) { toFocus.focus(); toFocus.select(); }
  return { dialog, close };
}

/** A started call: `done` settles when the function does (boxed so awaiting the start does not wait for it). */
export interface Started { done: Promise<unknown> }

export interface Driver {
  world: World;
  /** Call one of the flows' functions by name and wait for it. */
  call(name: string, ...args: unknown[]): Promise<unknown>;
  /** Call it without waiting (a flow that opens a dialog). */
  start(name: string, ...args: unknown[]): Promise<Started>;
  click(selector: string): Promise<void>;
  input(selector: string, value: string): Promise<void>;
  keydown(selector: string, key: string): Promise<void>;
  /** Tick or untick a checkbox/radio and fire its change event. */
  check(selector: string, on: boolean): Promise<void>;
  /** The window gets focus. */
  focusWindow(): Promise<void>;
  /** Move the fake clock. */
  tick(ms: number): Promise<void>;
  /** The fake clock's now (ms). */
  now(): number;
  settle(): Promise<void>;
  /** Record the overlays' HTML, the api calls, effects and native dialogs since the last snap, the focused element and `extra`. */
  snap(label: string, extra?: unknown): void;
}

export interface Scenario {
  /** Canned answers of window.api. */
  results?: Record<string, unknown>;
  /** What confirm() answers (default true). */
  confirm?: boolean;
  run: (d: Driver) => Promise<void>;
}

/** A value as a golden keeps it: functions become '[fn]', Maps and Sets lists. */
export function plainValue(value: unknown): unknown {
  return JSON.parse(JSON.stringify(value, (_key, v: unknown) => {
    if (typeof v === 'function') return '[fn]';
    if (v instanceof Map) return [...v];
    if (v instanceof Set) return [...v];
    return v;
  }) ?? 'null');
}

const DIALOG = '.add-project-dialog';
const CONFIRM = '.add-project-add-btn';
const CANCEL = '.add-project-cancel-btn';

const patchRecorder = (d: Driver) => async (patch: unknown): Promise<void> => { d.world.effects.push({ patch }); };
const iso = (ms: number): string => new Date(ms).toISOString();
const IN_HOURS = (h: number): string => iso(NOW + h * 3_600_000);

export const SCENARIOS: Record<string, Scenario> = {
  // --- tracks, project, session ---
  'new-track-ok': {
    async run(d) {
      d.world.promptAnswers.push('Build');
      await d.call('promptNewTrack', SHOP);
      d.snap('done');
    },
  },
  'new-track-cancel': {
    async run(d) {
      await d.call('promptNewTrack', SHOP);
      d.snap('done');
    },
  },
  'new-track-error': {
    results: { createTrack: { error: 'A track with this name exists.' } },
    async run(d) {
      d.world.promptAnswers.push('Build');
      await d.call('promptNewTrack', SHOP);
      d.snap('done');
    },
  },
  'rename-project-ok': {
    async run(d) {
      d.world.promptAnswers.push('Shop v2');
      await d.call('renameProjectFlow', SHOP);
      d.snap('done');
    },
  },
  'rename-project-same-or-cancel': {
    async run(d) {
      d.world.promptAnswers.push(SHOP.name);
      await d.call('renameProjectFlow', SHOP);
      d.snap('same');
      await d.call('renameProjectFlow', SHOP);
      d.snap('cancelled');
    },
  },
  'rename-project-error': {
    results: { updateProject: { error: 'Could not save.' } },
    async run(d) {
      d.world.promptAnswers.push('New');
      await d.call('renameProjectFlow', SHOP);
      d.snap('done');
    },
  },
  'rename-track': {
    async run(d) {
      const track = { id: 't1', name: 'Build' };
      d.world.promptAnswers.push('Ship', 'Build', null);
      await d.call('renameTrackFlow', SHOP, track);
      d.snap('renamed');
      await d.call('renameTrackFlow', SHOP, track);
      d.snap('same');
      await d.call('renameTrackFlow', SHOP, track);
      d.snap('cancelled');
    },
  },
  'rename-track-error': {
    results: { updateTrack: { error: 'Nope' } },
    async run(d) {
      d.world.promptAnswers.push('Ship');
      await d.call('renameTrackFlow', SHOP, { id: 't1', name: 'Build' });
      d.snap('done');
    },
  },
  'rename-session': {
    async run(d) {
      const named = { sessionId: 's1', name: 'Fix login', aiTitle: 'Login page fix', summary: 'x' };
      d.world.promptAnswers.push('Better name', 'Login page fix', 'Fix login', null, 'From summary');
      await d.call('renameSessionFlow', named);
      d.snap('renamed', { session: named });
      await d.call('renameSessionFlow', named);
      d.snap('back-to-title', { session: named });
      const fresh = { sessionId: 's2', name: 'Fix login', aiTitle: 'Login page fix' };
      await d.call('renameSessionFlow', fresh);
      d.snap('same-as-current', { session: fresh });
      await d.call('renameSessionFlow', fresh);
      d.snap('cancelled', { session: fresh });
      const noTitle = { sessionId: 's3', summary: 'Summary line' };
      await d.call('renameSessionFlow', noTitle);
      d.snap('from-summary', { session: noTitle });
    },
  },
  // --- attach / detach ---
  'attach-folder': {
    results: { browseFolder: `${HOME}/picked` },
    async run(d) {
      await d.call('attachFolderFlow', SHOP, 'in-place');
      d.snap('browsed');
      await d.call('attachFolderFlow', SHOP, 'in-place', `${HOME}/given`);
      d.snap('given');
    },
  },
  'attach-folder-browse-cancelled': {
    results: { browseFolder: null },
    async run(d) {
      await d.call('attachFolderFlow', SHOP, 'worktree');
      d.snap('done');
    },
  },
  'attach-worktree-asks-branch': {
    async run(d) {
      d.world.promptAnswers.push('feat/new');
      await d.call('attachFolderFlow', SHOP, 'worktree', `${HOME}/wt/<one>`);
      d.snap('attached');
      await d.call('attachFolderFlow', SHOP, 'worktree', `${HOME}/wt/two`);
      d.snap('branch-cancelled');
    },
  },
  'attach-worktree-with-branch': {
    async run(d) {
      d.world.branchName = 'main';
      await d.call('attachFolderFlow', SHOP, 'worktree', `${HOME}/wt/three`);
      d.snap('done');
    },
  },
  'attach-folder-error': {
    results: { attachProjectFolder: { error: 'Not a git folder.' } },
    async run(d) {
      await d.call('attachFolderFlow', SHOP, 'in-place', `${HOME}/x`);
      d.snap('done');
    },
  },
  'detach-in-place': {
    async run(d) {
      const folder = SHOP.folders![0];
      const run = await d.start('detachFolderFlow', SHOP, folder);
      await d.settle();
      d.snap('open');
      await d.click(CONFIRM);
      await run.done;
      d.snap('done');
    },
  },
  'detach-worktree-remove': {
    async run(d) {
      const folder = SHOP.folders![1];
      const run = await d.start('detachFolderFlow', SHOP, folder);
      await d.settle();
      d.snap('open');
      await d.check('.detach-folder-remove', true);
      d.snap('checked');
      await d.click(CONFIRM);
      await run.done;
      d.snap('done');
    },
  },
  'detach-worktree-no-branch-keep': {
    async run(d) {
      const folder = { path: `${HOME}/shop.worktrees/free`, mode: 'worktree' };
      const run = await d.start('detachFolderFlow', SHOP, folder);
      await d.settle();
      d.snap('open');
      await d.check('.detach-folder-remove', true);
      await d.check('.detach-folder-remove', false);
      d.snap('unchecked');
      await d.click(CONFIRM);
      await run.done;
      d.snap('done');
    },
  },
  'detach-cancel-and-escape': {
    async run(d) {
      const folder = SHOP.folders![1];
      let run = await d.start('detachFolderFlow', SHOP, folder);
      await d.settle();
      await d.click(CANCEL);
      await run.done;
      d.snap('cancelled');
      run = await d.start('detachFolderFlow', SHOP, folder);
      await d.settle();
      await d.keydown(DIALOG, 'Escape');
      await run.done;
      d.snap('escaped');
    },
  },
  'detach-dirty-force': {
    results: { detachProjectFolder: (_id: unknown, _path: unknown, opts: { force?: boolean }) => (opts && opts.force ? { ok: true } : { dirty: true, error: 'It has uncommitted changes.' }) },
    async run(d) {
      const folder = SHOP.folders![1];
      const run = await d.start('detachFolderFlow', SHOP, folder);
      await d.settle();
      await d.check('.detach-folder-remove', true);
      await d.click(CONFIRM);
      await run.done;
      d.snap('done');
    },
  },
  'detach-dirty-declined': {
    confirm: false,
    results: { detachProjectFolder: { dirty: true, error: 'It has uncommitted changes.' } },
    async run(d) {
      const folder = SHOP.folders![1];
      const run = await d.start('detachFolderFlow', SHOP, folder);
      await d.settle();
      await d.click(CONFIRM);
      await run.done;
      d.snap('done');
    },
  },
  'detach-error': {
    results: { detachProjectFolder: { error: 'Could not detach.' } },
    async run(d) {
      const run = await d.start('detachFolderFlow', SHOP, SHOP.folders![0]);
      await d.settle();
      await d.click(CONFIRM);
      await run.done;
      d.snap('done');
    },
  },
  // --- delete track ---
  'delete-track-plain': {
    results: { deleteTrack: { sessionIds: ['s3'], formerTrackName: 'Build' } },
    async run(d) {
      d.world.projectsUi.trackByProject = { p1: 't1', p2: 't9' };
      const run = await d.start('deleteTrackFlow', SHOP, { id: 't1', name: 'Build <fast>' });
      await d.settle();
      d.snap('open');
      await d.click(CONFIRM);
      await run.done;
      d.snap('done', { sessions: [...d.world.sessionMap.values()], ui: d.world.projectsUi.trackByProject });
    },
  },
  'delete-track-archive': {
    results: { deleteTrack: { sessionIds: [], formerTrackName: 'Build' } },
    async run(d) {
      d.world.projectsUi.trackByProject = { p1: 't9' };
      const run = await d.start('deleteTrackFlow', SHOP, { id: 't1', name: 'Build' });
      await d.settle();
      await d.check('.delete-track-archive', true);
      d.snap('checked');
      await d.click(CONFIRM);
      await run.done;
      d.snap('done', { sessions: [...d.world.sessionMap.values()], ui: d.world.projectsUi.trackByProject });
    },
  },
  'delete-track-cancel-escape': {
    async run(d) {
      let run = await d.start('deleteTrackFlow', SHOP, { id: 't1', name: 'Build' });
      await d.settle();
      await d.click(CANCEL);
      await run.done;
      d.snap('cancelled');
      run = await d.start('deleteTrackFlow', SHOP, { id: 't1', name: 'Build' });
      await d.settle();
      await d.keydown(DIALOG, 'Escape');
      await run.done;
      d.snap('escaped', { sessions: [...d.world.sessionMap.values()] });
    },
  },
  'delete-track-error': {
    results: { deleteTrack: { error: 'Could not delete.' } },
    async run(d) {
      const run = await d.start('deleteTrackFlow', SHOP, { id: 't1', name: 'Build' });
      await d.settle();
      await d.click(CONFIRM);
      await run.done;
      d.snap('done', { sessions: [...d.world.sessionMap.values()] });
    },
  },
  // --- worktrees, running work ---
  'worktrees-with-state': {
    results: { getProjectGitStatus: { byPath: { [`${HOME}/web.worktrees/a`]: { git: true, dirty: true }, [`${HOME}/web.worktrees/b`]: { git: false, dirty: true } } } },
    async run(d) {
      d.snap('web', { list: await d.call('projectWorktreesWithState', WEB) });
      d.snap('none', { list: await d.call('projectWorktreesWithState', PLAIN) });
    },
  },
  'worktrees-with-state-git-fails': {
    results: { getProjectGitStatus: () => { throw new Error('boom'); } },
    async run(d) {
      d.snap('web', { list: await d.call('projectWorktreesWithState', WEB) });
    },
  },
  'delete-project-worktrees': {
    results: { detachProjectFolder: (_id: unknown, p: string) => (p.endsWith('/a') ? { error: 'Failed <a>' } : p.endsWith('/b') ? { dirty: true, error: 'dirty' } : { ok: true }) },
    async run(d) {
      const kept = await d.call('deleteProjectWorktrees', WEB, [
        { path: `${HOME}/web.worktrees/a`, dirty: false },
        { path: `${HOME}/web.worktrees/b`, dirty: true },
        { path: `${HOME}/web.worktrees/c`, dirty: true },
      ]);
      d.snap('done', { kept });
    },
  },
  'running-work-helpers': {
    async run(d) {
      d.world.projectSessions.p1 = [{ sessionId: 's1', name: 'Fix login' }, { sessionId: 's2', summary: 'Terminal <x>' }, { sessionId: 's3' }];
      d.world.running = new Set(['s1', 's2']);
      d.world.tasks = [{ label: 'dev server', projectPath: SHOP.root, run: { running: true } }, { label: 'idle task', projectPath: SHOP.root, run: { running: false } }, { label: 'no run' }];
      d.world.sessionBusyState = new Map([['s1', true], ['s2', false]]);
      // Mid-turn state is read from the world's map: both sides see it.
      const running = (await d.call('runningWorkInProject', SHOP)) as { sessions: Json[]; tasks: Json[]; busy: Json[] };
      d.snap('running', { running, any: await d.call('anyRunningWork', running), lines: await d.call('runningWorkLines', running), busy: await d.call('busyNote', running) });
      const idle = { sessions: [], tasks: [], busy: [] };
      d.snap('idle', { any: await d.call('anyRunningWork', idle), lines: await d.call('runningWorkLines', idle), busy: await d.call('busyNote', idle) });
      const two = { sessions: running.sessions, tasks: [], busy: running.sessions };
      d.snap('two-busy', { busy: await d.call('busyNote', two), lines: await d.call('runningWorkLines', two) });
      const noBusyField = { sessions: running.sessions, tasks: [] };
      d.snap('no-busy-field', { busy: await d.call('busyNote', noBusyField), lines: await d.call('runningWorkLines', noBusyField) });
      d.world.running = new Set();
      d.snap('none-running', { running: await d.call('runningWorkInProject', SHOP) });
    },
  },
  'stop-running-work': {
    results: { stopSession: (id: string) => (id === 's2' ? Promise.reject(new Error('gone')) : Promise.resolve(true)), stopTask: () => { throw new Error('no task'); } },
    async run(d) {
      const running = { sessions: [{ sessionId: 's1' }, { sessionId: 's2' }], tasks: [{ label: 'dev', projectPath: '/p' }, { label: 'lint', projectPath: '/p' }], busy: [] };
      await d.call('stopRunningWork', running);
      d.snap('stopped', { pty: [...d.world.activePtyIds] });
    },
  },
  'dialog-list-html': {
    async run(d) {
      const many = Array.from({ length: 11 }, (_, i) => `item <${i + 1}>`);
      d.snap('lists', { three: await d.call('dialogListHtml', ['a', 'b & c', '<d>']), many: await d.call('dialogListHtml', many), capped: await d.call('dialogListHtml', many, 3), empty: await d.call('dialogListHtml', []) });
    },
  },
  // --- stop all ---
  'confirm-stop-work': {
    async run(d) {
      d.world.sessionBusyState = new Map([['s1', true]]);
      const work = { sessions: [{ sessionId: 's1', name: 'Fix login' }, { sessionId: 's2', name: 'Docs' }], tasks: [{ label: 'dev server' }], busy: [{ sessionId: 's1' }] };
      const run = await d.start('confirmStopWork', SHOP, work);
      await d.settle();
      d.snap('open');
      await d.click(CONFIRM);
      d.snap('confirmed', { answer: await run.done });
    },
  },
  'confirm-stop-work-where-many': {
    async run(d) {
      const sessions = Array.from({ length: 10 }, (_, i) => ({ sessionId: `x${i}`, name: `Session ${i}` }));
      const run = await d.start('confirmStopWork', SHOP, { sessions, tasks: [], busy: [] }, { where: 'matching "api"' });
      await d.settle();
      d.snap('open');
      await d.click(CANCEL);
      d.snap('cancelled', { answer: await run.done });
    },
  },
  'confirm-stop-work-escape': {
    async run(d) {
      const run = await d.start('confirmStopWork', null, { sessions: [{ sessionId: 's1', name: 'One' }], tasks: [{ label: 't' }], busy: [] });
      await d.settle();
      d.snap('open');
      await d.keydown(DIALOG, 'Escape');
      d.snap('escaped', { answer: await run.done });
    },
  },
  'stop-all-in-project': {
    async run(d) {
      d.world.projectSessions.p1 = [{ sessionId: 's1', name: 'One' }];
      await d.call('stopAllInProject', SHOP);
      d.snap('nothing-running');
      d.world.running = new Set(['s1']);
      let run = await d.start('stopAllInProject', SHOP);
      await d.settle();
      d.snap('open');
      await d.click(CANCEL);
      await run.done;
      d.snap('cancelled');
      run = await d.start('stopAllInProject', SHOP);
      await d.settle();
      await d.click(CONFIRM);
      await run.done;
      d.snap('stopped', { pty: [...d.world.activePtyIds] });
    },
  },
  // --- mark done ---
  'mark-done-running': {
    async run(d) {
      d.world.sessionBusyState = new Map([['s1', true], ['s2', true]]);
      const running = { sessions: [{ sessionId: 's1', name: 'One' }, { sessionId: 's2', name: 'Two' }], tasks: [{ label: 'dev' }], busy: [{ sessionId: 's1' }, { sessionId: 's2' }] };
      const run = await d.start('confirmMarkDone', PLAIN, { running, schedules: [], worktrees: [] });
      await d.settle();
      d.snap('open');
      await d.click(CONFIRM);
      d.snap('confirmed', { answer: await run.done });
    },
  },
  'mark-done-schedules': {
    async run(d) {
      const none = { sessions: [], tasks: [], busy: [] };
      const run = await d.start('confirmMarkDone', PLAIN, { running: none, schedules: [{ name: 'Nightly <build>' }, { name: 'Weekly' }], worktrees: [] });
      await d.settle();
      d.snap('open');
      await d.click(CANCEL);
      d.snap('cancelled', { answer: await run.done });
    },
  },
  'mark-done-one-worktree': {
    async run(d) {
      const none = { sessions: [], tasks: [], busy: [] };
      const worktrees = [{ path: `${HOME}/web.worktrees/a`, branch: 'a', dirty: true }];
      const run = await d.start('confirmMarkDone', WEB, { running: none, schedules: [], worktrees });
      await d.settle();
      d.snap('open');
      await d.check('input[value="delete"]', true);
      d.snap('delete-selected');
      await d.check('input[value="keep"]', true);
      d.snap('keep-selected');
      await d.check('input[value="delete"]', true);
      await d.click(CONFIRM);
      d.snap('confirmed', { answer: await run.done });
    },
  },
  'mark-done-many-worktrees': {
    async run(d) {
      const none = { sessions: [], tasks: [], busy: [] };
      const worktrees = [
        { path: `${HOME}/web.worktrees/a`, branch: 'a', dirty: true },
        { path: `${HOME}/web.worktrees/b`, branch: '', dirty: false },
        { path: `/other/<c>`, branch: 'c', dirty: true },
      ];
      const run = await d.start('confirmMarkDone', WEB, { running: none, schedules: [{ name: 'Nightly' }], worktrees });
      await d.settle();
      d.snap('open');
      await d.check('input[value="delete"]', true);
      d.snap('delete-selected');
      await d.click(CONFIRM);
      d.snap('confirmed', { answer: await run.done });
    },
  },
  'mark-done-clean-worktrees-keep-escape': {
    async run(d) {
      const none = { sessions: [], tasks: [], busy: [] };
      const worktrees = [{ path: `${HOME}/web.worktrees/a`, branch: 'a', dirty: false }, { path: `${HOME}/web.worktrees/b`, branch: 'b', dirty: false }];
      let run = await d.start('confirmMarkDone', WEB, { running: none, schedules: [], worktrees });
      await d.settle();
      d.snap('open');
      await d.click(CONFIRM);
      d.snap('kept', { answer: await run.done });
      run = await d.start('confirmMarkDone', WEB, { running: none, schedules: [], worktrees });
      await d.settle();
      await d.keydown(DIALOG, 'Escape');
      d.snap('escaped', { answer: await run.done });
    },
  },
  'toggle-track-done': {
    async run(d) {
      const track = { id: 't1', name: 'Build', status: 'active' };
      const patch = patchRecorder(d);
      await d.call('toggleTrackDone', SHOP, track, patch);
      d.snap('no-schedules');
      d.world.schedules = [{ trackId: 't1', enabled: true }, { trackId: 't1', enabled: false }, { trackId: 't2', enabled: true }];
      await d.call('toggleTrackDone', SHOP, track, patch);
      d.snap('one-paused');
      d.world.schedules = [{ trackId: 't1', enabled: true }, { trackId: 't1', enabled: true }];
      await d.call('toggleTrackDone', SHOP, track, patch);
      d.snap('two-paused');
      await d.call('toggleTrackDone', SHOP, { ...track, status: 'done' }, patch);
      d.snap('reopen');
    },
  },
  'toggle-track-done-declined': {
    confirm: false,
    async run(d) {
      d.world.schedules = [{ trackId: 't1', enabled: true }];
      await d.call('toggleTrackDone', SHOP, { id: 't1', name: 'Build', status: 'active' }, patchRecorder(d));
      d.snap('done');
    },
  },
  'toggle-project-reopen': {
    async run(d) {
      await d.call('toggleProjectDone', { ...SHOP, status: 'done' });
      d.snap('done');
    },
  },
  'toggle-project-reopen-error': {
    results: { updateProject: { error: 'Could not save.' } },
    async run(d) {
      await d.call('toggleProjectDone', { ...SHOP, status: 'done' });
      d.snap('done');
    },
  },
  'toggle-project-nothing-to-ask': {
    async run(d) {
      await d.call('toggleProjectDone', PLAIN);
      d.snap('done');
    },
  },
  'toggle-project-confirm-keep': {
    results: { getProjectGitStatus: { byPath: { [`${HOME}/web.worktrees/b`]: { git: true, dirty: true } } } },
    async run(d) {
      d.world.projectSessions.p2 = [{ sessionId: 's1', name: 'One' }];
      d.world.running = new Set(['s1']);
      d.world.schedules = [{ name: 'Nightly', enabled: true }, { name: 'Off', enabled: false }];
      const run = await d.start('toggleProjectDone', WEB);
      await d.settle();
      d.snap('open');
      await d.click(CONFIRM);
      await run.done;
      d.snap('done', { pty: [...d.world.activePtyIds] });
    },
  },
  'toggle-project-confirm-delete': {
    results: {
      getProjectGitStatus: { byPath: { [`${HOME}/web.worktrees/b`]: { git: true, dirty: true } } },
      detachProjectFolder: (_id: unknown, p: string) => (p.endsWith('/b') ? { error: 'Locked', dirty: true } : { ok: true }),
    },
    async run(d) {
      const run = await d.start('toggleProjectDone', WEB);
      await d.settle();
      await d.check('input[value="delete"]', true);
      d.snap('delete-selected');
      await d.click(CONFIRM);
      await run.done;
      d.snap('done');
    },
  },
  'toggle-project-cancel': {
    async run(d) {
      d.world.projectSessions.p2 = [{ sessionId: 's1', name: 'One' }];
      d.world.running = new Set(['s1']);
      const run = await d.start('toggleProjectDone', WEB);
      await d.settle();
      await d.click(CANCEL);
      await run.done;
      d.snap('done', { pty: [...d.world.activePtyIds] });
    },
  },
  'toggle-project-update-error': {
    results: { updateProject: { error: 'Could not save.' } },
    async run(d) {
      await d.call('toggleProjectDone', PLAIN);
      d.snap('done');
    },
  },
  // --- snooze ---
  'snooze-state': {
    async run(d) {
      const future = { ...SHOP, snoozedUntil: IN_HOURS(5) };
      const past = { ...SHOP, snoozedUntil: IN_HOURS(-1) };
      d.snap('snoozed', { is: await d.call('isProjectSnoozed', future), chip: await d.call('projectStatusChip', future) });
      d.snap('past', { is: await d.call('isProjectSnoozed', past), chip: await d.call('projectStatusChip', past) });
      d.snap('active', { is: await d.call('isProjectSnoozed', SHOP), chip: await d.call('projectStatusChip', SHOP) });
      d.snap('done', { chip: await d.call('projectStatusChip', { ...future, status: 'done' }) });
      d.world.attention = true;
      d.snap('attention', { is: await d.call('isProjectSnoozed', future), chip: await d.call('projectStatusChip', future) });
      d.world.attention = false;
      d.snap('key', { key: await d.call('projectSnoozedKey', [future, past, SHOP, { ...WEB, snoozedUntil: IN_HOURS(2) }]), none: await d.call('projectSnoozedKey', []) });
    },
  },
  'snooze-menu-items': {
    async run(d) {
      const future = { ...SHOP, snoozedUntil: IN_HOURS(5) };
      d.snap('done-project', { items: plainValue(await d.call('snoozeMenuItems', { ...SHOP, status: 'done' })) });
      d.snap('plain', { items: plainValue(await d.call('snoozeMenuItems', SHOP)) });
      d.snap('snoozed', { items: plainValue(await d.call('snoozeMenuItems', future)) });
      d.world.attention = true;
      d.snap('attention', { items: plainValue(await d.call('snoozeMenuItems', SHOP)) });
    },
  },
  'snooze-menu-click-preset': {
    async run(d) {
      const items = (await d.call('snoozeMenuItems', SHOP)) as Array<{ submenu?: Array<{ onClick?: () => unknown }> }>;
      await items[0].submenu![1].onClick!();
      await d.settle();
      d.snap('three-hours');
    },
  },
  'snooze-menu-wake-now': {
    async run(d) {
      const items = (await d.call('snoozeMenuItems', { ...SHOP, snoozedUntil: IN_HOURS(5) })) as Array<{ onClick?: () => unknown }>;
      await items[0].onClick!();
      await d.settle();
      d.snap('woken');
    },
  },
  'snooze-project': {
    async run(d) {
      d.world.projectsUi.selectedProjectId = 'p9';
      await d.call('snoozeProject', SHOP, IN_HOURS(2));
      d.snap('other-selected', { selected: d.world.projectsUi.selectedProjectId });
      d.world.projectsUi.selectedProjectId = 'p1';
      await d.call('snoozeProject', SHOP, IN_HOURS(2));
      d.snap('selected', { selected: d.world.projectsUi.selectedProjectId, placeholder: d.world.placeholder.style.display });
      d.world.projectsUi.selectedProjectId = 'p1';
      await d.call('wakeProject', SHOP);
      d.snap('wake-keeps-page', { selected: d.world.projectsUi.selectedProjectId });
    },
  },
  'snooze-project-error': {
    results: { updateProject: { error: 'Could not save.' } },
    async run(d) {
      d.world.projectsUi.selectedProjectId = 'p1';
      await d.call('snoozeProject', SHOP, IN_HOURS(2));
      d.snap('done', { selected: d.world.projectsUi.selectedProjectId });
    },
  },
  'snooze-pick-time': {
    async run(d) {
      d.world.promptAnswers.push('2026-01-01T15:30', '2026-01-01T11:00', 'not a date', null);
      await d.call('pickSnoozeTime', SHOP);
      d.snap('future');
      await d.call('pickSnoozeTime', SHOP);
      d.snap('past');
      await d.call('pickSnoozeTime', SHOP);
      d.snap('invalid');
      await d.call('pickSnoozeTime', SHOP);
      d.snap('cancelled');
    },
  },
  'snooze-wake-timer': {
    async run(d) {
      const at = (hours: number): string => iso(d.now() + hours * 3_600_000);
      await d.call('armProjectWakeTimer', [SHOP]);
      await d.tick(10 * 3_600_000);
      d.snap('nothing-snoozed');
      await d.call('armProjectWakeTimer', [{ ...SHOP, snoozedUntil: at(2) }, { ...WEB, snoozedUntil: at(1) }]);
      await d.tick(3_599_000);
      d.snap('before-wake');
      await d.tick(2_000);
      d.snap('woke');
      await d.tick(5 * 3_600_000);
      d.snap('no-repeat');
      await d.call('armProjectWakeTimer', [{ ...SHOP, snoozedUntil: at(2) }]);
      await d.call('armProjectWakeTimer', [{ ...SHOP, snoozedUntil: at(3) }]);
      await d.tick(2 * 3_600_000 + 1000);
      d.snap('rearmed-not-yet');
      await d.tick(3_600_000);
      d.snap('rearmed-fires');
      await d.call('armProjectWakeTimer', [{ ...SHOP, snoozedUntil: at(2) }]);
      await d.call('armProjectWakeTimer', []);
      await d.tick(10 * 3_600_000);
      d.snap('cleared');
    },
  },
  'snooze-window-focus': {
    async run(d) {
      await d.focusWindow();
      d.snap('empty-tree');
      d.world.treeProjects = [{ id: 'p1' }, { id: 'p2', snoozedUntil: IN_HOURS(1) }];
      await d.focusWindow();
      d.snap('snoozed-in-tree');
    },
  },
  // --- remove project ---
  'remove-project-word': {
    async run(d) {
      const inputs = ['delete', 'DELETE', ' Delete ', '', 'delet', 'deleted', 'remove', 'de lete', null, undefined, 0];
      d.snap('words', { results: await Promise.all(inputs.map((value) => d.call('isRemoveProjectWord', value))) });
    },
  },
  'remove-project-confirm': {
    async run(d) {
      const run = await d.start('confirmRemoveProject', { id: 'p1', name: 'Shop <demo>', root: `${HOME}/<shop>` });
      await d.settle();
      d.snap('open');
      await d.input('#ws-remove-word', 'dele');
      d.snap('partial');
      await d.input('#ws-remove-word', ' DELETE ');
      d.snap('typed');
      await d.click('.gg-dialog-primary');
      d.snap('confirmed', { answer: await run.done });
    },
  },
  'remove-project-confirm-no-root-cancel': {
    async run(d) {
      let run = await d.start('confirmRemoveProject', { id: 'p1', name: 'Bare' });
      await d.settle();
      d.snap('open');
      await d.click('.gg-dialog-cancel');
      d.snap('cancelled', { answer: await run.done });
      run = await d.start('confirmRemoveProject', { id: 'p1', name: 'Bare' });
      await d.settle();
      await d.keydown('#ws-remove-word', 'Escape');
      d.snap('escaped', { answer: await run.done });
    },
  },
  'remove-project-enter-submits-only-when-typed': {
    async run(d) {
      const run = await d.start('confirmRemoveProject', { id: 'p1', name: 'Shop', root: HOME });
      await d.settle();
      await d.keydown('#ws-remove-word', 'Enter');
      d.snap('enter-empty');
      await d.input('#ws-remove-word', 'delete');
      await d.keydown('#ws-remove-word', 'Enter');
      d.snap('enter-typed', { answer: await run.done });
    },
  },
  'remove-project-flow': {
    async run(d) {
      d.world.projectsUi.selectedProjectId = 'p1';
      d.world.projectsUi.navigationByProject = new Map([['p1', { tab: 'sessions' }], ['p2', { tab: 'git' }]]);
      const run = await d.start('removeProjectFlow', SHOP);
      await d.settle();
      await d.input('#ws-remove-word', 'delete');
      await d.click('.gg-dialog-primary');
      await run.done;
      d.snap('removed', { selected: d.world.projectsUi.selectedProjectId, navigation: [...d.world.projectsUi.navigationByProject.keys()], placeholder: d.world.placeholder.style.display });
    },
  },
  'remove-project-flow-other-selected': {
    async run(d) {
      d.world.projectsUi.selectedProjectId = 'p2';
      d.world.projectsUi.navigationByProject = new Map([['p1', { tab: 'sessions' }], ['p2', { tab: 'git' }]]);
      const run = await d.start('removeProjectFlow', SHOP);
      await d.settle();
      await d.input('#ws-remove-word', 'delete');
      await d.click('.gg-dialog-primary');
      await run.done;
      d.snap('removed', { selected: d.world.projectsUi.selectedProjectId, navigation: [...d.world.projectsUi.navigationByProject.keys()] });
    },
  },
  'remove-project-flow-cancel': {
    async run(d) {
      const run = await d.start('removeProjectFlow', SHOP);
      await d.settle();
      await d.click('.gg-dialog-cancel');
      await run.done;
      d.snap('cancelled');
    },
  },
  'remove-project-flow-error': {
    results: { deleteProject: { error: 'Could not remove.' } },
    async run(d) {
      d.world.projectsUi.selectedProjectId = 'p1';
      const run = await d.start('removeProjectFlow', SHOP);
      await d.settle();
      await d.input('#ws-remove-word', 'delete');
      await d.click('.gg-dialog-primary');
      await run.done;
      d.snap('error', { selected: d.world.projectsUi.selectedProjectId });
    },
  },
};
