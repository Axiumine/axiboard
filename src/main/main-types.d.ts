// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Types main.ts needs and no module exports: the modules that stay CommonJS
// (module.exports = api, so the tests can replace their functions; TypeScript
// cannot read their exports, and an `export type` would make esbuild treat them
// as ES modules), described by what main.ts and the modules it hands them to
// use of them.

import type * as GitGraphService from './git-graph-service';
import type { IpcMainLike } from './ipc/handler-types';
import type { Harness } from './harnesses/types';
import type * as LspProjectServers from './lsp/project-servers';
import type * as Projects from './projects';
import type * as SessionCache from './session-cache';
import type * as SessionControl from './session-control';
import type * as SessionControlTokens from './session-control-tokens';
import type * as Worktrees from './worktrees';
import type * as OpenWindows from './app/open-windows';
import type * as PendingLaunch from './app/pending-launch';
import type * as SquadStart from './app/squad-start';

type FirstArg<F> = F extends (first: infer A, ...rest: never[]) => unknown ? A : never;
type DbOf<F> = NonNullable<FirstArg<F>> extends { db?: infer D } ? NonNullable<D> : never;
type GotFrom<F> = F extends (get: () => infer D) => unknown ? D : never;

/** A row of session_meta, as db.ts returns it. */
export interface SessionMetaRow {
  sessionId: string;
  name: string | null;
  starred: number | null;
  archived: number | null;
  projectId: string | null;
  trackId: string | null;
  formerTrackName: string | null;
  scheduleId: string | null;
  scheduledAt: string | null;
  starTint: number | null;
  pinRank: number | null;
  launchedBy: string | null;
  squadId: string | null;
  squadName: string | null;
  controlTokenHash: string | null;
  opencodeText: number | null;
}

/** A session_cache row, as db.ts's getCachedSession returns it. */
export type CachedRow = {
  sessionId: string;
  folder: string;
  projectPath: string | null;
  summary: string | null;
  firstPrompt: string | null;
  created: string | null;
  modified: string | null;
  messageCount: number | null;
  slug: string | null;
  aiTitle: string | null;
  fileMtime: string | null;
  runtime: string;
  sessionFile: string | null;
  customTitle: string | null;
  textContent: string | null;
  headHash: string | null;
  indexedBytes: number | null;
  firstTimestamp: string | null;
  lastTimestamp: string | null;
  headTexts: string | null;
  tailTexts: string | null;
};

/** What main.ts itself calls of db.ts (signatures as db.ts has them). */
interface MainDb {
  DATA_DIR: string;
  getMeta(sessionId: string): SessionMetaRow | null;
  getCachedSession(sessionId: string): CachedRow | null;
  /** The same without the session's text (db-session-rows.d.ts). */
  readonly getCachedSessionInfo: (sessionId: string) => Omit<CachedRow, 'textContent'> | null;
  getAllMeta(): Map<string, SessionMetaRow>;
  toggleStar(sessionId: string): { starred: number | null; starTint: number | null };
  setPinnedOrder(sessionIds: string[]): void;
  setName(sessionId: string, name: string | null): void;
  setArchived(sessionId: string, archived: unknown): void;
  isCachePopulated(): boolean;
  getFolderMeta(folder: string): { folder: string; projectPath: string | null; indexMtimeMs: number | null } | null;
  deleteSearchType(type: string): void;
  searchByType(type: string, query: string, options?: { limit?: number; titleOnly?: boolean; sessionIds?: string[] | null }): { id: string; snippet: string }[];
  isSearchIndexPopulated(): boolean;
  searchFtsRecreated: boolean;
  getSetting(key: 'global'): GlobalSettings | null | undefined;
  getSetting(key: `project:${string}`): ProjectSettings | null | undefined;
  getSetting(key: string): unknown;
  setSetting(key: string, value: unknown): void;
  updateSearchTitle(sessionId: string, type: string, title: string): void;
  upsertSearchEntries(entries: { id: string; type: string; folder?: string | null; title?: string | null; body?: string | null }[]): void;
  listSchedules(): Array<{ name?: string; sessionConfig?: Record<string, unknown> | null } | null>;
  deleteSetting(key: string): void;
  copySessionAssignment(fromId: string, toId: string): boolean;
  moveSessionAssignment(fromId: string, toId: string): boolean;
  rekeyPlanLinks(fromId: string, toId: string): number;
  rekeySessionLaunch(fromId: string, toId: string): void;
  closeDb(): void;
  setOpencodeText(sessionId: string, written: unknown): void;
  setControlTokenHash(sessionId: string, hash: string | null | undefined): void;
  clearControlTokenHash(hash: string | null | undefined): void;
  clearControlTokenHashes(): void;
  withImmediateTransaction<T>(fn: () => T): T;
}

/** db.ts: what main.ts calls, and what every module main.ts hands it to declares it needs. */
export type DbModule = MainDb & { database: import('better-sqlite3').Database }
  & DbOf<typeof SessionCache.init>
  & DbOf<typeof Projects.init>
  & DbOf<typeof GitGraphService.init>
  & DbOf<typeof Worktrees.init>
  & DbOf<typeof LspProjectServers.createProjectServers>
  & DbOf<typeof SessionControl.createSessionControl>
  & DbOf<typeof SessionControlTokens.createControlTokens>
  & GotFrom<typeof OpenWindows.createOpenWindows>['dbModule']
  & GotFrom<typeof PendingLaunch.createPendingLaunch>['dbModule']
  & ReturnType<Parameters<typeof SquadStart.register>[1]>['dbModule']
  & Parameters<typeof import('./ipc/app').register>[1]['dbModule']
  & Parameters<typeof import('./ipc/sessions').register>[1]['dbModule'];

/** OpenCode's harness: it makes its own session ids, and tells the tools of its sessions (opencode-tools.ts). */
export type OpencodeHarness = Harness & { newSessionId(): string }
  & ReturnType<NonNullable<Parameters<typeof import('./opencode-tools').createOpencodeTools>[0]>['harness']>;

/** What session-control.ts reads of schedules through projects.ts: a start's context, and why one waits. */
export interface ScheduleReaders {
  resolveScheduleContext: (spec: { projectId: string; trackId: string | null }) => { target: { projectPath: string }; error?: string };
  schedulePausedReason: (schedule: object) => string | null;
}

/** session-states.ts, whose live sessions the tools read: one of theirs has its folder, and a CLI they know. */
export interface StatesModule {
  sessionStates: (sessions: Parameters<typeof import('./session-states').sessionStates>[0]) =>
    (import('./session-states').SessionState & import('./session-control-types').ControlLiveState)[];
}

/** harnesses/index.ts. */
export interface HarnessesModule {
  HARNESSES: Record<string, Harness>;
  DEFAULT_HARNESS: string;
  getHarness(harnessId: 'opencode'): OpencodeHarness;
  getHarness(harnessId: string | null | undefined): Harness;
  allHarnesses(): Harness[];
  availableHarnesses(): Harness[];
  harnessForFolder(folder: unknown): Harness;
  transcriptPath(row: Partial<import('./harnesses/types').SessionRow> | Omit<CachedRow, 'textContent'>): string | null;
  progressBusyState(state: { level?: unknown; titleBusy?: boolean }): 'busy' | 'idle' | null;
}

/** schedule-runner.ts. */
export interface ScheduleRunnerModule {
  scanSchedules(log?: { info?(...args: unknown[]): void; warn?(...args: unknown[]): void; error?(...args: unknown[]): void } | null): NonNullable<Parameters<typeof Projects.importLegacySchedules>[0]>;
}

/** session-indexer.ts: the class session-cache.ts is handed an instance of. */
export interface SessionIndexerModule {
  SessionIndexer: new (options: {
    projectsDir: string;
    onStatus?: (text: string, state: Parameters<typeof SessionCache.sendStatus>[1]) => void;
    onChanged?: () => void;
    onActivity?: (progress: { read: number; left: number }) => void;
    onError?: (err: unknown) => void;
  }) => NonNullable<FirstArg<typeof SessionCache.init>['indexer']> & {
    initialComplete: boolean;
    activity(scope?: 'found' | 'all'): Promise<unknown>;
    maintain(job: import('./maintenance/jobs').MaintenanceJob): Promise<import('./maintenance/jobs').MaintenanceResult>;
    close(): Promise<void>;
  };
}

/** cbm-locator.ts. */
export interface CbmLocatorModule {
  createCbmLocate(options: { configured?: () => string | null | undefined }): () => Promise<unknown>;
}

/** What knowledge.ts and the Node Knowledge tab are handed: cbm-client.ts's client. */
export interface CbmClient {
  [method: string]: unknown;
  stop(): unknown; call: import('./graph-usage-types').CbmCaller['call'];
  request(method: string, params: unknown, opts?: { timeoutMs?: number; job?: boolean }): Promise<unknown>;
  refresh(options?: { fresh?: boolean }): { path: string; ok: boolean } | null;
}

/** cbm-client.ts. */
export interface CbmClientModule {
  createCbmClient(options: {
    locate: () => Promise<unknown>;
    env?: () => NodeJS.ProcessEnv;
    cwd?: () => string;
    log?: { info(...args: unknown[]): void; warn(...args: unknown[]): void; error(...args: unknown[]): void };
    clientInfo?: { name: string; version: string };
  }): CbmClient;
}

/** A project's folder as knowledge.ts hears of it. */
interface KnowledgeFolderChange { projectId?: string; folder?: { path?: string } | null; change?: string }

/** A session's code graph, as knowledge.ts's sessionLaunch gives it: for the tools (session-mcp-config.ts) and for OpenCode's service. */
export type GraphLaunch = NonNullable<McpGraphArg> & { mcpConfig?: string; opencodeServer?: unknown };

/** knowledge.ts. */
export type KnowledgeModule = {
  globalSettings(): { binaryPath?: string | null };
  init(ctx: {
    db: DbModule;
    log: unknown;
    projects: unknown;
    client: CbmClient;
    emit: (channel: string, ...args: unknown[]) => void;
    watchRepo: (dir: string) => unknown;
    syncBrief: (id: string) => unknown;
    cbmDir: () => string;
    onGraphOff: (projectId: string, folders: string[], kept: string[]) => unknown;
  }): void;
  briefSection(projectId: string): string | null;
  projectCreated(event?: { projectId?: string }): void;
  folderChanged(event?: KnowledgeFolderChange): void;
  projectDeleted(event?: { projectId?: string; root?: unknown }): Promise<void>;
  scheduleRefresh(folderPath: string): void;
  startWatching(): void;
  stopWatching(): void;
  sweepOrphans(): Promise<unknown>;
  applyConfigDefaults(): Promise<unknown>;
  reconcileExclusions(): Promise<unknown>;
  refreshProjectFolders(): unknown;
  sessionEnded(projectId: string | null | undefined): unknown;
  sessionLaunch(projectId: string | null | undefined, harnessId: string, claudeConfigFile?: string): GraphLaunch;
} & import('./graph-usage-types').KnowledgeService
  /** What the Node Knowledge tab's handlers (ipc/knowledge.ts) call of it. */
  & ReturnType<Parameters<typeof import('./ipc/knowledge').register>[1]>['knowledge'];

/** What main.ts itself reads and writes of a session. */
interface MainOwnSession {
  pty: { detach?: () => void; kill(): unknown; pid?: number; cols?: number; rows?: number; process?: string };
  exited?: boolean;
  stopRequested?: boolean;
  realSessionId?: string;
  _cliBusy?: boolean;
  _subagentsBusy?: boolean;
  _openedAt?: number;
  tools?: { launchId?: string } | null;
}

type SessionIn<M> = M extends ReadonlyMap<string, infer S> ? S : unknown;
type SessionsOf<T> = T extends { activeSessions?: infer M } ? SessionIn<NonNullable<M>> : unknown;

/**
 * A session of main.ts's activeSessions: everything each module main.ts hands
 * the map to reads or writes of it, as that module declares it.
 */
export type MainSession = MainOwnSession
  & SessionsOf<FirstArg<typeof SessionCache.init>>
  & SessionsOf<FirstArg<typeof Projects.initPlanWatch>>
  & SessionsOf<Parameters<typeof import('./ipc/projects').register>[1]>
  & SessionsOf<Parameters<typeof import('./ipc/sessions').register>[1]>
  & SessionsOf<Parameters<typeof import('./ipc/terminals').register>[1]>
  & SessionsOf<GotFrom<typeof import('./app/terminal-io').createRemoteTerminals>>
  & SessionsOf<GotFrom<typeof import('./app/terminal-io').createTypeIntoSession>>
  & SessionsOf<FirstArg<typeof import('./session-windows').createSessionWindows>>
  & SessionsOf<FirstArg<typeof import('./remote-launch').createSessionLauncher>>
  & SessionIn<Parameters<typeof import('./session-states').sessionStates>[0]>
  & SessionIn<NonNullable<FirstArg<typeof import('./opencode-tools').createOpencodeTools>['sessions']>>
  & SessionsOf<ReturnType<FirstArg<typeof import('./app/wire-session-pty').createWireSessionPty>['exit']>>
  & SessionIn<ReturnType<FirstArg<typeof import('./app/wire-session-pty').createWireSessionPty>['sessions']>>
  & SessionsOf<GotFrom<typeof import('./app/hc-adopt').createHcAdopt>>
  & SessionsOf<GotFrom<typeof import('./app/open-terminal-launch').createLaunchHelpers>>
  & SessionsOf<ReturnType<Parameters<typeof import('./app/open-terminal').register>[1]>>
  & SessionsOf<ReturnType<Parameters<typeof import('./app/terminal-size').register>[1]>>
  & SessionsOf<FirstArg<typeof import('./session-transitions').init>>
  & SessionsOf<GotFrom<typeof PendingLaunch.createPendingLaunch>>;

/** The 'global' setting, as main.ts reads it. */
export interface GlobalSettings {
  [key: string]: unknown;
  windowBounds?: { x?: number; y?: number; width?: number; height?: number };
  languageServers?: boolean;
  promptImprover?: unknown;
  projectsRoot?: string;
  desktopNotifications?: boolean;
  terminalEngine?: string;
  disabledHarnesses?: string[];
  shellProfile?: string;
}

/**
 * Electron, as main.ts requires it: its ipcMain takes any listener (it hands
 * each an IpcMainInvokeEvent or IpcMainEvent first), as the ipc/* modules
 * declare it (ipc/handler-types.ts).
 */
export type ElectronMain = typeof import('electron') & {
  ipcMain: import('electron').IpcMain & IpcMainLike;
  dialog: import('electron').Dialog & import('./ipc/handler-types').Dialogs;
};

/** app/commands-window.ts, which stays CommonJS. */
export interface CommandsWindowModule {
  createCommandsWindow(
    ipcMain: IpcMainLike,
    addSink: (sink: (channel: string, args: unknown[]) => void) => unknown,
    get: () => { bringForward(win: import('electron').BrowserWindow): void; createPageWindow: PageWindows['createPageWindow']; appPaths: { page(name: string): string }; mainWindow?: import('electron').BrowserWindow | null },
  ): { commandsWindows: Map<string, import('electron').BrowserWindow>; insertInChat: import('./app/chat-insert-relay').AskChat };
}
type PageWindows = ReturnType<typeof import('./app/page-windows').createPageWindows>;

/** A local scanner of commands as main.ts hands it to command-catalog.ts: its entries are the catalog's. */
export type CatalogScanner<F extends (options?: never) => unknown> = (options: Parameters<F>[0]) => ReturnType<CatalogLocalScanner>;
type CatalogOptions = NonNullable<Parameters<typeof import('./command-catalog').createCommandCatalog>[0]>;
type CatalogLocalScanner = NonNullable<NonNullable<CatalogOptions['localScanners']>[string]>;

/** session-version.ts's versionsFor as the catalog calls it, with a transcript's path or nothing. */
export type VersionsFor = { call(options?: { cli?: string; transcript?: unknown }): unknown }['call'];

/** ipc-registry.ts: the handler of get-memories answers the memories (ipc/app.ts). */
export type RegistryModule = {
  getHandler: (channel: 'get-memories') => { fn(event: null): import('../../shared/src/remote/dto-files').MemoriesAnswer } | null;
} & typeof import('./ipc-registry');

/** remote-launch.ts, as main.ts hands it the database's rows, projects.ts's schedules and the open-terminal handler. */
export interface LauncherModule {
  createSessionLauncher: (deps: Omit<LauncherDeps, 'openTerminal' | 'getCachedSession' | 'resolveScheduleLaunch'> & {
    openTerminal(...args: unknown[]): unknown;
    getCachedSession(sessionId: string | undefined): unknown;
    resolveScheduleLaunch(scheduleId: string): unknown;
  }) => ReturnType<typeof import('./remote-launch').createSessionLauncher> & ControlDeps['launcher'];
}

/** remote-tunnels.ts, handed Node's own spawn. */
export interface TunnelsModule {
  createRemoteTunnels: (deps: Omit<Parameters<typeof import('./remote-tunnels').createRemoteTunnels>[0], 'spawn'> & {
    spawn: typeof import('child_process').spawn;
  }) => ReturnType<typeof import('./remote-tunnels').createRemoteTunnels>;
}

/** web-page.ts, handed Electron's own app and session. */
export interface WebPagesSetup {
  setupWebPages(electron: {
    app: import('electron').App;
    session: typeof import('electron').session;
    shell: import('electron').Shell;
    clipboard: import('electron').Clipboard;
    Menu: typeof import('electron').Menu;
    log: unknown;
  }): void;
}

/** session-notices.ts: a phone watches under its own handle, which the notices only tell apart. */
export interface NoticesModule {
  createSessionNotices: (options: Parameters<typeof import('./session-notices').createSessionNotices>[0]) =>
    ReturnType<typeof import('./session-notices').createSessionNotices> & {
      setViewing(client: import('./remote-server').ClientHandle, sessionId: string | null | undefined): boolean;
      clientClosed(client: import('./remote-server').ClientHandle): void;
    };
}

/** settings-model.ts's values fill every field of the catalog: the alerts' ones are there. */
export interface AlertValues {
  effectiveGlobalValues(stored: Record<string, unknown> | null | undefined, appDefaults: object): import('./app/session-alert-wiring-types').AlertSettings;
}

/** A 'project:<path>' setting, as main.ts reads it. */
export interface ProjectSettings {
  shellProfile?: string;
}

/** One live session or running task, as the Task Manager measures it. */
export interface ProcessOwner {
  kind: string;
  id: string;
  pid?: number | null;
  type: string;
  runtime?: string | null;
  projectPath?: string | null;
  label?: string;
  startedAt?: number | null;
  busy?: boolean;
  stopRequested?: boolean;
}

/** What remote-launch.ts and session-control.ts are handed. */
export type LauncherDeps = Parameters<typeof import('./remote-launch').createSessionLauncher>[0];
export type ControlDeps = Parameters<typeof import('./session-control').createSessionControl>[0];

/** The arguments of a session's PTY spawn (app/open-terminal.ts), of a session's MCP options (session-mcp-config.ts) and of a launch's check (app/open-terminal-launch.ts). */
export type SpawnPtyArgs = Parameters<ReturnType<typeof import('./app/open-terminal').createSpawnSessionPty>['spawnSessionPty']>;
export type McpGraphArg = Parameters<typeof import('./session-mcp-config').sessionMcpOptions>[0]['graph'];
export type LaunchErrorOptions = Parameters<ReturnType<typeof import('./app/open-terminal-launch').createLaunchHelpers>['launchedSessionError']>[0];

/** What giveTools made for a session, and endTools undoes. */
export type SessionTools = Partial<Record<'launchId' | 'tokenHash', string | null | undefined>>;
