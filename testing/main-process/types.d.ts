// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The types of the main.ts harness (testing/main-process/*.js): declarations only.
// The wiring main writes is typed by the sources themselves.

// Loaded for what it declares: what each require() of main.ts answers.
import '../../src/main/main-require';
import type { EventEmitter } from 'events';
import type { SpawnOptions } from 'child_process';
import type { AboutPanelOptionsOptions, BrowserWindowConstructorOptions, FocusOptions } from 'electron';
import type { CbmClientModule, CbmLocatorModule, DbModule, HarnessesModule, KnowledgeModule } from '../../src/main/main-types';

// ---- the fake electron (electron-fake.js) ----

export type FakeElectron = ReturnType<typeof import('./electron-fake').createElectron>;
export type FakeWindow = FakeElectron['windows'][number];
export type { BrowserWindowConstructorOptions };

export interface ElectronSetup {
  platform: NodeJS.Platform;
  packaged: boolean;
  userData: string;
  appPath: string;
  calls?: Calls;
}

export interface FakeApp extends EventEmitter {
  name: string;
  isPackaged: boolean;
  focused: number;
  quits: number;
  userData: string;
  getVersion(): string;
  getName(): string;
  getPreferredSystemLanguages(): string[];
  getPath(name: string): string;
  setPath(name: string, value: string): void;
  getAppPath(): string;
  setAboutPanelOptions(options: AboutPanelOptionsOptions): void;
  setAppUserModelId(id: string): void;
  quit(): void;
  exit(): void;
  focus(options?: FocusOptions): void;
  whenReady(): { then(onReady: () => unknown, onError?: (error: unknown) => unknown): Promise<unknown> };
  about?: AboutPanelOptionsOptions;
  userModelId?: string;
  focusOptions?: FocusOptions;
}

export interface FakeMenuItem {
  label?: string;
  submenu?: FakeMenuItem[];
  click?: () => void;
}

export interface FakeMenu {
  template: { template: FakeMenuItem[] } | null;
  built: FakeMenuItem[] | null;
}

export interface FakeDialog {
  calls: unknown[][];
  answer: number;
  showMessageBox(...args: unknown[]): Promise<{ response: number }>;
  showMessageBoxSync(...args: unknown[]): number;
  showOpenDialog(): Promise<{ canceled: boolean; filePaths: string[] }>;
}

export interface FakeProtocol {
  handled: Record<string, unknown>;
  schemes: { scheme: string }[] | null;
  registerSchemesAsPrivileged(schemes: { scheme: string }[]): void;
  handle(scheme: string, fn: unknown): void;
}

/** A web contents a test puts in the fake's list by hand. */
export interface ListedContents {
  id: number;
  isDestroyed(): boolean;
  send(...args: unknown[]): unknown;
}

// ---- a session as the scenarios put it in main's list ----

export interface FakeActivity {
  state(): object;
  needsPoll?(): boolean;
  feedProcess?(name: string | null, now?: number, shellInFront?: boolean): boolean | null;
  tick?(): boolean | null;
}

export interface FakePtyHandle {
  pid?: number;
  cols?: number;
  rows?: number;
  readonly process?: string;
  readonly shellInFront?: boolean;
  detach?: unknown;
  write?(data: string): void;
  kill?(): unknown;
  resize?(...size: number[]): void;
  onData?(listener: unknown): void;
  onExit?(listener: unknown): void;
}

export interface FakeSession {
  id?: string;
  pty?: FakePtyHandle | null;
  exited?: boolean;
  isPlainTerminal?: boolean;
  projectPath?: string;
  realSessionId?: string;
  runtime?: string;
  _openedAt?: number;
  _cliTitle?: string | null;
  _cliBusy?: boolean;
  _subagentsBusy?: boolean;
  _needsAttention?: boolean;
  stopRequested?: boolean;
  tools?: { launchId: string | null; tokenHash: string } | null;
  opencode?: boolean;
  launchAddDirs?: string[];
  claudeAccount?: string | null;
  desktopSize?: { cols: number; rows: number };
  remoteFit?: unknown;
  activity?: FakeActivity | null;
  outputBuffer?: string[];
  outputBufferSize?: number;
}

/**
 * A function taken with looser arguments than it declares, for a scenario that gives it only what it reads. A method's
 * type, so that the one with the declared arguments still fits.
 */
export type Loose<A extends unknown[], R = unknown> = { call(...args: A): R }['call'];

// ---- what main hands to the modules it wires ----

/** One recorded call of a create, register, init or on of a module of main. */
export interface WiredCall {
  key: string;
  name: string;
  args: unknown[];
  result: unknown;
}

/** The recorded calls: of the wiring (objects) and of what a lenient object did not have (lists). */
export type Calls = Array<unknown[] | WiredCall>;

export type Wired<F extends (...args: never[]) => unknown> = WiredCall & { args: Parameters<F>; result: ReturnType<F> };

/** The wired functions the scenarios read: factories by name, `register` and `init` by name and module. */
export interface WiredFns {
  createAccountWatch: typeof import('../../src/main/app/claude-account-watch').createAccountWatch;
  createActivity: typeof import('../../src/main/app/activity-wiring').createActivity;
  createAlertCentre: import('../../src/main/app/session-alert-wiring-types').AlertWiringModule['createAlertCentre'];
  createAttachments: typeof import('../../src/main/remote-attachments').createAttachments;
  createClaudeAccounts: typeof import('../../src/main/claude-accounts').createClaudeAccounts;
  createClaudeHome: typeof import('../../src/main/app/claude-accounts-wiring').createClaudeHome;
  createCommandCatalog: typeof import('../../src/main/command-catalog').createCommandCatalog;
  createDesktopNotifications: typeof import('../../src/main/desktop-notifications').createDesktopNotifications;
  createDiskUsage: typeof import('../../src/main/disk-usage').createDiskUsage;
  createDocsRefresher: typeof import('../../src/main/command-docs-refresh').createDocsRefresher;
  createDraftStore: typeof import('../../src/main/file-drafts').createDraftStore;
  createFormatter: typeof import('../../src/main/formatter').createFormatter;
  createGitWindows: typeof import('../../src/main/app/git-windows').createGitWindows;
  createLicenseDocuments: typeof import('../../src/main/license-documents').createLicenseDocuments;
  createListedFiles: typeof import('../../src/main/remote-listed-files').createListedFiles;
  createLookingCheck: typeof import('../../src/main/desktop-notifications').createLookingCheck;
  createLspManager: typeof import('../../src/main/lsp/manager').createLspManager;
  createNotifications: typeof import('../../src/main/app/notifications-wiring').createNotifications;
  createPageWindows: typeof import('../../src/main/app/page-windows').createPageWindows;
  createPhoneFiles: typeof import('../../src/main/remote-files').createPhoneFiles;
  createProcessMonitor: typeof import('../../src/main/process-monitor').createProcessMonitor;
  createProjectServers: typeof import('../../src/main/lsp/project-servers').createProjectServers;
  createProjectsWatcher: typeof import('../../src/main/app/projects-watcher').createProjectsWatcher;
  createPromptImprover: typeof import('../../src/main/prompt-improver').createPromptImprover;
  createRemoteApi: typeof import('../../src/main/remote-api').createRemoteApi;
  createRemoteTasks: typeof import('../../src/main/remote-tasks').createRemoteTasks;
  createRemoteTunnels: typeof import('../../src/main/remote-tunnels').createRemoteTunnels;
  createSessionAlerts: typeof import('../../src/main/session-alerts').createSessionAlerts;
  createSessionControl: typeof import('../../src/main/session-control').createSessionControl;
  createSessionLauncher: typeof import('../../src/main/remote-launch').createSessionLauncher;
  createSessionNotices: typeof import('../../src/main/session-notices').createSessionNotices;
  createSessionWindows: typeof import('../../src/main/session-windows').createSessionWindows;
  createSettingsPatcher: typeof import('../../src/main/settings-patch').createSettingsPatcher;
  createShortcuts: import('../../src/main/shortcuts-store-types').ShortcutsModule['createShortcuts'];
  createSidebarWindow: typeof import('../../src/main/sidebar-window').createSidebarWindow;
  createSquadDelivery: typeof import('../../src/main/squad-delivery').createSquadDelivery;
  createTaskManager: typeof import('../../src/main/task-manager').createTaskManager;
  createTerminalFanout: typeof import('../../src/main/terminal-fanout').createTerminalFanout;
  createWindowTheme: typeof import('../../src/main/window-theme').createWindowTheme;
  createWireSessionPty: typeof import('../../src/main/app/wire-session-pty').createWireSessionPty;
  onFolderChange: typeof import('../../src/main/projects').onFolderChange;
  onProjectDeleted: typeof import('../../src/main/projects').onProjectDeleted;
  'init git-graph-avatars': typeof import('../../src/main/git-graph-avatars').init;
  'init knowledge': KnowledgeModule['init'];
  'init projects': typeof import('../../src/main/projects').init;
  'init session-cache': typeof import('../../src/main/session-cache').init;
  'register app/open-terminal': typeof import('../../src/main/app/open-terminal').register;
  'register ipc/app': typeof import('../../src/main/ipc/app').register;
  'register ipc/claude-accounts': typeof import('../../src/main/ipc/claude-accounts').register;
  'register ipc/commands': typeof import('../../src/main/ipc/commands').register;
  'register ipc/github': typeof import('../../src/main/ipc/github').register;
  'register ipc/lsp': typeof import('../../src/main/ipc/lsp').register;
  'register ipc/process-usage': typeof import('../../src/main/ipc/process-usage').register;
  'register ipc/project-files': typeof import('../../src/main/ipc/project-files').register;
  'register ipc/projects': typeof import('../../src/main/ipc/projects').register;
  'register ipc/remote': typeof import('../../src/main/ipc/remote').register;
  'register ipc/sessions': typeof import('../../src/main/ipc/sessions').register;
  'register ipc/settings': typeof import('../../src/main/ipc/settings').register;
  'register ipc/task-manager': typeof import('../../src/main/ipc/task-manager').register;
  'register ipc/terminals': typeof import('../../src/main/ipc/terminals').register;
}

export type WiredId<N extends string, K extends string> = N extends 'register' | 'init' ? `${N} ${K}` : N;
export type WiredAs<N extends string, K extends string> = Wired<WiredId<N, K> extends keyof WiredFns ? WiredFns[WiredId<N, K>] : (...args: unknown[]) => unknown>;

// ---- the fakes of module-fakes.js ----

export interface FakeCbm {
  calls: unknown[][];
  stopped: number;
  client: {
    call(...args: unknown[]): Promise<never>;
    prompt(): Promise<object>;
    request(): Promise<object>;
    refresh(): Promise<object>;
    reset(): void;
    stop(): void;
    status(): { running: boolean };
    on(): void;
    off(): void;
  };
  locate(...args: unknown[]): { path: string };
  options?: Parameters<CbmClientModule['createCbmClient']>[0];
  locateOptions?: Parameters<CbmLocatorModule['createCbmLocate']>[0];
}

export interface FoundHc {
  path: string;
  version: string;
  source: string;
}

export interface KeptRecord {
  labels: { launchId?: string; sid?: string };
}

export interface FakeHc {
  found: FoundHc | null;
  created: Parameters<typeof import('../../src/main/hc-engine').createHcEngine>[0][];
  error: Error | null;
  located: unknown[];
  closed: number;
  records: unknown[];
  mayBe: KeptRecord[];
  spawned: unknown[][];
  connected: boolean;
  reconnects: number;
  listError: Error | null;
  gate?: Promise<unknown>;
  engine: {
    mayBeRunning(): KeptRecord[];
    close(): void;
    list(): Promise<unknown[]>;
    adopt(record: unknown): Promise<{ record: unknown; detach: boolean; kill(): void }>;
    isConnected(): boolean;
    reconnectIfLost(): void;
    spawn(...args: unknown[]): { hc: boolean };
  };
}

export interface RemoteResult {
  running: boolean;
  error?: string;
}

export interface RemoteServerFake {
  status(): { running: boolean; error: string | undefined; clients: unknown[] };
  start(port: number): Promise<RemoteResult>;
  stop(): Promise<void>;
  eventSink(channel: string, args: unknown[]): void;
}

export interface FakeRemote {
  starts: number[];
  stops: number;
  events: unknown[][];
  running: boolean;
  error: string | undefined;
  clients: unknown[];
  results: RemoteResult[];
  options?: Parameters<typeof import('../../src/main/remote-server').createRemoteServer>[0];
  make(options: NonNullable<FakeRemote['options']>): RemoteServerFake;
}

export interface FakeControl {
  starts: number[];
  stops: number;
  port: number;
  startError: Error | null;
  urlValue: string;
  gate?: Promise<unknown>;
  forcePort?: number;
  options?: Parameters<typeof import('../../src/main/session-control-mcp').createMcpHttpServer>[0];
  make(options: NonNullable<FakeControl['options']>): { start(port: number): Promise<number>; stop(): Promise<void>; url(): string };
}

export interface FakeOpencode {
  calls: unknown[][];
  states: Map<string, string>;
  has?: boolean;
  options?: Parameters<typeof import('../../src/main/opencode-tools').createOpencodeTools>[0];
  make(options: NonNullable<FakeOpencode['options']>): Record<string, (...args: unknown[]) => unknown>;
}

export interface FakeBridge {
  calls: unknown[][];
  initError: Error | null;
  reconcileError: Error | null;
  diffs: unknown[];
  module: Record<string, unknown>;
}

export type FakeUpdater = EventEmitter & {
  checks: number;
  isUpdaterActive(): boolean;
  checkForUpdates(): Promise<void>;
  autoDownload?: boolean;
  autoInstallOnAppQuit?: boolean;
  forceDevUpdateConfig?: boolean;
  quitAndInstall?: (...args: unknown[]) => unknown;
};

export interface FakePty {
  spawned: unknown[][];
  spawn(...args: unknown[]): object;
}

export interface Fakes {
  cbm: FakeCbm;
  hc: FakeHc;
  remote: FakeRemote;
  control: FakeControl;
  opencode: FakeOpencode;
  bridge: FakeBridge;
  updater: FakeUpdater;
  pty: FakePty;
  spawnError?: Error | null;
}

export type FakeChild = EventEmitter & { unrefd?: boolean; unref(): void };

export interface Spawned {
  command: string;
  args: readonly string[];
  options: SpawnOptions;
  child: FakeChild;
}

/** What replaces or changes a module's exports. */
export type Patch = (exports: Record<string, unknown>) => object;

/** What a fake reads of the boot it belongs to. */
export interface FakeHost {
  electron: FakeElectron['electron'];
  calls: Calls;
  logCalls: unknown[][];
  spawned: Spawned[];
}

// ---- boot.js ----

export interface TimerEntry {
  id: number;
  fn: () => unknown;
  ms: number;
  repeat: boolean;
  cleared: boolean;
  unref: boolean;
}

export type TimerMatch = number | ((timer: TimerEntry) => boolean);

export interface BootOptions {
  platform?: NodeJS.Platform;
  packaged?: boolean;
  stubs?: Record<string, unknown>;
  patches?: Record<string, Patch>;
  leaf?: Record<string, unknown>;
  env?: Record<string, string>;
  before?: (ctx: Ctx) => void;
  argv?: string[];
}

export interface Ctx extends Omit<FakeElectron, 'calls' | 'platform'>, FakeHost {
  platform: NodeJS.Platform;
  stubs: Record<string, unknown>;
  timers: TimerEntry[];
  root: string;
  leaf: Record<string, unknown>;
  patches: Record<string, Patch>;
  cache: { wrapped: WeakMap<object, unknown>; functions: WeakMap<(...args: unknown[]) => unknown, (...args: unknown[]) => unknown> };
  fakes: Fakes;
  flush(): Promise<void>;
  until(done: () => unknown, what?: string): Promise<void>;
  platformAs<T>(name: NodeJS.Platform, run: () => T): Promise<T>;
  recorded<N extends string, K extends string>(name: N, key?: K): WiredAs<N, K>[];
  first<N extends string, K extends string>(name: N, key?: K): WiredAs<N, K>;
  handler(channel: string): import('../../src/main/ipc-registry').RegisteredHandler;
  invoke(channel: string, ...args: unknown[]): unknown;
  fire(match: TimerMatch): Promise<unknown>;
}

/** What boot.js keeps for the whole process. */
export interface World {
  prepared: boolean;
  current: Ctx | null;
  load: ModuleLoader['_load'] | null;
  root: string;
  timers: TimerEntry[];
}

/** What the improver is told of a session (app/cli-run-context.ts); the scenarios read the transcript with no count. */
export type RunContext = Omit<import('../../src/main/app/cli-run-context-types').CliRunContext, 'readEntries'> & {
  readEntries?: (turns?: number) => Promise<unknown[]>;
};

/** The internals of Node's module loader boot.js hooks. */
export interface ModuleLoader {
  _load(this: unknown, request: string, parent: unknown, isMain?: boolean): unknown;
  _resolveFilename(request: string, parent: unknown): string;
  _extensions: Record<string, (mod: NodeJS.Module & { _compile(code: string, filename: string): void }, filename: string) => void>;
}

/** What the classes of main a scenario captures are made with. */
export interface Captured {
  InstallerRunner: ConstructorParameters<import('../../src/main/installers/types').InstallerRunnerModule['InstallerRunner']>;
  UntitledWindows: ConstructorParameters<import('../../src/main/app/untitled-types').UntitledWindowsModule['UntitledWindows']>;
}

/** The modules of main `real()` is asked for. */
export interface RealModules {
  broadcast: typeof import('../../src/main/broadcast');
  db: DbModule;
  'harnesses/index': HarnessesModule;
}
