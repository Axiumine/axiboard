// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the project flow scenarios (project-flows.fixtures.ts) run in: the globals the flows call, the demo projects and the driver both sides implement.

export const NOW = Date.UTC(2026, 0, 1, 12);

export const HOME = '/work/demo';

export type Json = Record<string, unknown>;

interface DemoFolder {
  path: string;
  mode: string;
  branch?: string;
}

interface DemoProject {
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

export interface GgHandle {
  dialog: HTMLElement;
  close(): void;
}

/** The names of the World that are page globals (all but the scenario knobs and the effects log). */
export const GLOBAL_NAMES = [
  'projectsUi',
  'placeholder',
  'sessionMap',
  'activePtyIds',
  'sessionBusyState',
  'PICONS',
  'loadProjects',
  'showPromptDialog',
  'gitGraphOpenDialog',
  'saveProjectsUi',
  'leaveProjectViews',
  'renderProjectList',
  'pollActiveSessions',
  'projectSessionsAll',
  'isSessionRunning',
  'taskPseudoProject',
  'sessionTitle',
  'pathBasename',
  'shortPathLabel',
  'lastAttachedFolder',
  'projectBranchName',
  'forgetTerminalHistory',
  'forgetPersistedTerminalSession',
  'persistTerminalSession',
  'groupState',
  'currentProjectTree',
  'schedulesForProject',
] as const;

export const SHOP: DemoProject = {
  id: 'p1',
  name: 'Shop <demo>',
  slug: 'shop',
  root: `${HOME}/shop`,
  status: 'active',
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

export const session = (fields: Json): Json => ({ type: 'claude', ...fields });

/** A started call: `done` settles when the function does (boxed so awaiting the start does not wait for it). */
export interface Started {
  done: Promise<unknown>;
}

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

export const DIALOG = '.add-project-dialog';

export const CONFIRM = '.add-project-add-btn';

export const CANCEL = '.add-project-cancel-btn';

export const patchRecorder =
  (d: Driver) =>
  (patch: unknown): Promise<void> => {
    d.world.effects.push({ patch });
    return Promise.resolve();
  };

export const iso = (ms: number): string => new Date(ms).toISOString();

export const IN_HOURS = (h: number): string => iso(NOW + h * 3_600_000);
