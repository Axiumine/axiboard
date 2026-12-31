// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The types of the modules of src/main/installers, which stay CommonJS for
// main.ts to require (an export there would make esbuild treat them as ES modules).
import type Database from 'better-sqlite3';
import type { OpenDialogOptions, OpenDialogReturnValue, SaveDialogOptions, SaveDialogReturnValue, WebContents } from 'electron';
import type { Installer, InstallerFields } from '../../common/installers/model';
import type { InstallerCli, InstallerSettings } from '../../common/installers/prompt';
import type { InstallerRun } from '../../common/installers/state';
import type { IpcMainLike } from '../ipc/handler-types';
import type { SentNotification } from '../notification-center-types';
import type { ShellResult, ShellRun } from '../shell-run';

export type Saved = { ok: true; id: string } | { ok: false; error: string };

export interface InstallerStoreOptions {
  /** The app's entries: default-installers.json's unless a test gives its own. */
  defaults?: readonly InstallerFields[];
  newId?: () => string;
  now?: () => number;
}

/** The installers of an open database (store.ts says what each does). */
export interface InstallerStoreLike {
  list(): Installer[];
  own(): Installer[];
  changedDefaults(): number;
  save(id: string | null, fields: unknown): Saved;
  addAll(entries: readonly InstallerFields[]): void;
  remove(id: string): boolean;
  restoreDefaults(): void;
  runs(): Record<string, InstallerRun>;
  setRun(id: string, run: InstallerRun): void;
  interruptRuns(): void;
}

export interface InstallerStoreModule {
  InstallerStore: new (db: Database.Database, options?: InstallerStoreOptions) => InstallerStoreLike;
}

/** Where a run starts: a session's folder, its environment and how its shell starts (cli-run-context.ts). */
export interface RunPlace {
  projectPath: string;
  env?: Record<string, string>;
  launch?: Exclude<ShellRun['launch'], undefined>;
}

export interface InstallerRunnerDeps {
  store: Pick<InstallerStoreLike, 'list' | 'setRun'>;
  settings: () => InstallerSettings;
  contextOf: (sessionId: string, cli: string) => Promise<RunPlace>;
  isCliEnabled: (cli: string) => boolean;
  run: (spec: ShellRun) => Promise<ShellResult>;
  /** A run began, or ended: the windows read the list again. */
  changed: () => void;
  /** A run ended by itself: whoever started it, in that session, is told. */
  ended: (sessionId: string, installer: Installer, run: InstallerRun) => void;
  newOpencodeId: () => string;
  /** Keeps OpenCode's helper session out of the lists (archived). */
  hideSession: (id: string) => void;
  log: { warn: (...args: unknown[]) => void };
  tmpDir: string;
  now?: () => number;
}

export type Started = { ok: true } | { ok: false; error: string };

export interface InstallerRunnerLike {
  start(id: string, from: { sessionId: string; cli: string }): Promise<Started>;
  cancel(id: string): boolean;
  stopAll(): void;
}

export interface InstallerRunnerModule {
  InstallerRunner: new (deps: InstallerRunnerDeps) => InstallerRunnerLike;
}

/** Electron's dialog, over the window that asked. */
interface InstallersDialog {
  showOpenDialog(window: unknown, options: OpenDialogOptions): Promise<OpenDialogReturnValue>;
  showSaveDialog(window: unknown, options: SaveDialogOptions): Promise<SaveDialogReturnValue>;
}

/** What the handlers (ipc.ts) read of main.ts when a window asks. */
export interface InstallersDeps {
  store: InstallerStoreLike;
  runner: Pick<InstallerRunnerLike, 'start' | 'cancel'>;
  getSetting: {
    (key: 'global'): { installers?: unknown } | null | undefined;
    (key: string): unknown;
  };
  setSetting: (key: string, value: object) => void;
  emit: (channel: string, ...args: unknown[]) => void;
  /** The CLIs turned on in Settings. */
  clis: () => InstallerCli[];
  dialog: InstallersDialog;
  BrowserWindow: { fromWebContents(page: WebContents): unknown };
  mainWindow: unknown;
}

export interface InstallersIpcModule {
  installersForDevice: () => unknown;
  exportTextForDevice: () => { ok: false; error: string } | { ok: true; text: string; count: number };
  importTextFromDevice: (text: string) => { ok: false; error: string } | { ok: true; added: number; duplicates: number; invalid: number };
  installerPrompt: (id: string, cli: string) => { prompt: string } | { ok: false; error: string };
  registerInstallers: (ipcMain: Pick<IpcMainLike, 'handle'>, get: () => InstallersDeps) => void;
  /** What tells every window that the list, a run or the settings changed. */
  tellInstallers: (deps: InstallersDeps) => void;
  installerSettings: (getSetting: InstallersDeps['getSetting']) => InstallerSettings;
  installNotice: (installer: Installer, run: InstallerRun) => SentNotification;
  isInstallerCli: (cli: string) => cli is InstallerCli;
}
