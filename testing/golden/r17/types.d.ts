// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
/// <reference lib="dom" />
// The types of the R17 golden pages and scenarios (the task runner, the tile view): declarations only.
import type { LegacyEnv, LegacyPageOptions, DomWindow } from '../r20b/env';
import type { PageDocument, PageElement } from '../r18a/types';
import type { CoreEnv, Env, PageWindow } from '../types';

export type { PageElement };

export type Dims = { cols: number; rows: number };

/** An addon of the task runner page's fake xterm. */
export type Addon = {
  __name?: string;
  activate?(terminal: unknown): void;
  dispose?(): void;
  dims?: Dims;
  handler?(event: object, url: string): void;
};

/** The fake xterm, as far as the scenarios drive it. */
export type Terminal = {
  id: number;
  dataHandlers: ((data: string) => void)[];
  resizeHandlers: ((size: Dims) => void)[];
  addons: Addon[];
};

export type TaskRun = {
  projectPath?: string;
  label: string;
  state?: string;
  running?: boolean;
  exitCode?: number;
  error?: string;
  output?: string;
};

export type Task = {
  label: string;
  type: string;
  detail: string;
  supported: boolean;
  run?: TaskRun;
  error?: string;
  projectPath?: string;
  groupLabel?: string;
  taskSource?: object;
};

export type TaskProject = {
  id?: string;
  projectPath: string;
  projectPaths?: string[];
  tasks: Task[];
  hasTaskFile?: boolean | number;
  taskError?: string | null;
};

export type TaskList = { tasks: Task[] | null; error?: string | null; hasTaskFile?: boolean | number };

/** A node of the project tree, with the project taskPseudoProject makes of it. */
export type TreeNode = { id: string; pseudo: object };

export type RunnerState = {
  webglThrows: boolean;
  tree?: Record<string, TreeNode>;
  hydrated?: object;
  found?: unknown;
  counts?: unknown;
};

/** The task runner on its page (task-runner.page.js). */
export type TaskRunnerPage<E = CoreEnv> = {
  env: E;
  effects: unknown[];
  note: (...entry: unknown[]) => void;
  terminals: Terminal[];
  state: RunnerState;
};

export type TaskApi = {
  listTasksForProjects(paths: string[]): Promise<unknown>;
  listProjectTasks(path: string): Promise<unknown>;
  getTaskRun(path: string, label: string): Promise<unknown>;
  startTask(path: string, label: string): Promise<unknown>;
  restartTask(path: string, label: string): Promise<unknown>;
  stopTask(path: string, label: string): Promise<unknown>;
  stopAllTasks(): Promise<unknown>;
};

/** What the task api of one scenario answers. */
export type Answers = {
  tasksFor: Record<string, TaskList>;
  runs: Record<string, TaskRun>;
  started: Record<string, TaskRun>;
  restarted: Record<string, TaskRun | null>;
  stopped: Record<string, { ok: boolean }>;
  failGetRun: boolean;
  failList: boolean;
  projectTasks: Record<string, TaskList>;
  results: Partial<TaskApi>;
};

/** The page's window, with what the driver evaluates in it (the overloads come before PageWindow's own). */
export type TaskWindow = {
  eval(code: `(v) => { ${string} = v; }`): (value: unknown) => void;
  eval(code: `JSON.stringify(${string}`): string;
} & PageWindow;

export type Anchor = { getBoundingClientRect(): unknown };

/** The driver of one task runner scenario. */
export type Driver = {
  env: Env;
  answers: Answers;
  state: RunnerState;
  terminals: Terminal[];
  call: ReturnType<typeof import('./call').caller>;
  setLexical(name: string, value: unknown): void;
  entry(projectPath: string, label: string): unknown;
  snap(label: string): void;
  projects(cached: TaskProject[], all?: TaskProject[]): Promise<void>;
  button(project: TaskProject, worktree?: boolean): Promise<HTMLElement>;
  popover(project: TaskProject, anchor: Anchor): Promise<void>;
  click(selector: string): Promise<unknown>;
  pointerdown(selector: string): Promise<unknown>;
  emit(method: string, ...args: unknown[]): Promise<unknown>;
  tick(ms: number): Promise<void>;
  resizeWindow(): Promise<void>;
  typeInto(index: number, data: string): Promise<void>;
  resizeTerminal(index: number, cols: number, rows: number): Promise<void>;
  fitDims(index: number, dims: Dims): void;
  openLink(index: number, url: string): Promise<void>;
};

export type Scenario = {
  sessionStorage?: Record<string, string>;
  webglThrows?: boolean;
  run(driver: Driver): Promise<void>;
};

// ---- the tile view ----

export type TileNode = { session: string } | { split: string; ratio: number; a: TileNode; b: TileNode };

export type TileSession = {
  sessionId: string;
  name: string;
  projectPath: string;
  runtime: string;
  modified: number;
  commands: boolean;
  improve: boolean;
  archived?: boolean;
};

export type TileEntry = {
  session: TileSession;
  element: PageElement;
  closed: boolean;
  shadow?: object;
  terminal: { focus(): unknown; scrollToBottom(): unknown };
};

/** tile-view's state, as far as the snapshots read it. */
export type TileView = {
  layoutId: string | null;
  focusedId: string | null;
  zoomedId: string | null;
  tree: TileNode | null;
  panes: Map<string, unknown>;
};

export type TileMenuItem = { label: string; sep?: boolean; submenu?: unknown[]; onClick(): unknown };

export type TileMenuAt = { anchor?: PageElement; x?: number; y?: number };

/** A map of the page, looked up by the scenarios for what their page has: typed as found. */
export type FoundMap<V> = { get(key: string): V } & Map<string, V>;

export type LaunchOptions = { model?: string; runtime?: string };

/** The window of the tile view's page: its stand-ins and what tile-view declares. */
export type TileWindow = Omit<DomWindow, 'document'> & {
  document: PageDocument;
  sessionMap: FoundMap<TileSession>;
  openSessions: FoundMap<TileEntry>;
  activeSessionId: string | null;
  activePtyIds: Set<string>;
  sessionBusyState: Map<string, boolean>;
  ideLostSessions: Set<string>;
  terminalsEl: PageElement;
  terminalArea: PageElement;
  gridViewActive: boolean;
  isMac: boolean;
  filePanelState: Map<string, object>;
  currentPanelSessionId: string | null;
  commandPalette: unknown;
  lastMenu: TileMenuItem[];
  LAUNCH_CLIS: string[];
  terminalGpu: { touch(id: string): unknown };
  setActiveSession(id: string): unknown;
  clearNotifications(id: string): unknown;
  showTerminalHeader(session: TileSession): unknown;
  isAtBottom(): boolean;
  safeFit(entry: TileEntry): unknown;
  fitAndScroll(entry: TileEntry): unknown;
  cleanDisplayName(name: string): string;
  sessionTitle(session: TileSession): string;
  sessionMenuItems(session: TileSession): { label: string }[];
  showContextMenu(items: TileMenuItem[], at?: TileMenuAt): unknown;
  confirmAndStopSession(id: string): unknown;
  popOutSession(id: string): unknown;
  showSessionWindow(id: string): unknown;
  openSession(session: TileSession): Promise<void>;
  projectForSession(session: TileSession): object | null;
  sessionHasCommandCatalog(session: TileSession): boolean;
  sessionCanImprove(session: TileSession): boolean;
  openCommandPalette(): unknown;
  openPromptImprover(): unknown;
  toggleProjectBrowser(): unknown;
  sessionsTabUnavailable(): boolean;
  startSessionDrag(event: Event): unknown;
  harnessLabel(id: string): string;
  resolveDefaultSessionOptions(): Promise<LaunchOptions>;
  launchNewSession(project: { projectPath: string }, options: LaunchOptions): Promise<string>;
  showSession(id: string): void;
  syncTileLayout?: (id: string) => void;
  splitTile(tree: TileNode, at: string, id: string, options: { direction: string }): TileNode;
  tileStore(): { set(id: string, tree: TileNode, where: string): void };
  placeTileDrop(target: string, source: string, side: string): unknown;
  placeTileSplit(target: string, source: string, options: { direction: string }): unknown;
  tileDropTargetAt(element: PageElement): { id: string; rect?: unknown } | null;
  removeFromSplit(id: string): unknown;
  focusTilePane(id: string): unknown;
  toggleTileZoom(id: string): unknown;
  unmountTileView(): unknown;
  installTileHeaderButtons(): void;
  refreshTileHeaderButtons(): void;
};

export type TileEnv = {
  document: PageDocument;
  eval(code: 'tileState'): TileView;
} & LegacyEnv<TileWindow>;

/** testing/golden as the tile page is given it. */
export type TileGolden = { loadLegacy(options: LegacyPageOptions<TileWindow>): Promise<TileEnv> };

/** What loadTilePage gives. */
export type TilePage = {
  env: TileEnv;
  w: TileWindow;
  log: string[];
  snap(): object;
  ids: string[];
  legacy: boolean;
};
