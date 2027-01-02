// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What desktop.cjs gives of src/main, written out here: only what the server uses.

export interface EngineLog {
  info: (...data: unknown[]) => void;
  warn: (...data: unknown[]) => void;
  error: (...data: unknown[]) => void;
  debug: (...data: unknown[]) => void;
  transports: {
    file: { resolvePathFn: () => string; setAppName: (name: string) => void };
    console: { writeFn: () => void };
  };
}

export type Sink = (channel: string, args: unknown[]) => void;
export type AddSink = (sink: Sink) => () => unknown;

/** The remote API (src/main/remote-api.ts). */
export interface RemoteApi {
  call: (method: string, params: unknown, client: unknown) => Promise<{ result: unknown } | { error: string }>;
  capabilities: () => string[];
  forwardsEvent: (channel: string) => boolean;
}

/** src/main/local-client.ts. */
export interface LocalClientParts {
  api: RemoteApi;
  launcher: { runSchedule: (scheduleId: string, trusted?: { renewTrust?: boolean }) => Promise<{ error?: string }> };
  onClientClosed: (client: unknown) => void;
  desktopName: string;
  /** Opens a CLI the user added in a folder (src/main/other-cli-start.ts). */
  startOtherCli: (otherCliId: unknown, place: unknown) => Promise<unknown>;
}

export interface CrashGuardDeps {
  process: Pick<NodeJS.Process, 'on'>;
  app: { exit: (code?: number) => void; isReady: () => boolean; whenReady: () => Promise<void> };
  dialog: { showErrorBox: (title: string, content: string) => void };
  log: { error: (...data: unknown[]) => void };
  logFile: () => string;
}

/** child_process.execFile, as far as lsp/locate.ts uses it. */
export type ShellRunner = (file: string, args: string[], options: { readonly env?: NodeJS.ProcessEnv; readonly timeout?: number; readonly killSignal?: NodeJS.Signals }, callback: (error: Error | null, stdout: string) => void) => unknown;

export interface Desktop {
  dataFolder: () => string;
  /** Takes the data folder until the process ends; who has it, in words, when it is not free. */
  holdDataFolder: (app: 'server') => string | null;
  /** Where the built files are: dist/. */
  appRoot: () => string;
  log: () => EngineLog;
  installCrashGuard: (deps: CrashGuardDeps) => (err: unknown) => void;
  startFailed: () => boolean;
  onLocalClient: (receive: (parts: LocalClientParts) => void) => void;
  /** The first steps in Axiboard (src/main/onboarding.ts): who is to see them, and that they were seen. */
  firstSteps: () => { show: () => 'all' | 'voice' | null; end: () => void };
  /** The notice that Claude runs in Bypass (src/main/bypass-notice.ts): whether it is due, and the user's answer. */
  bypassNotice: () => { isDue: () => boolean; keep: () => void };
  loadMain: () => void;
  /** The PATH of the user's login shell (src/main/lsp/locate.ts), or null where there is none to read. */
  readLoginPath: (options: { run: ShellRunner }) => Promise<string | null>;
  addSink: AddSink;
  /** An IPC handler of the app, by its channel: 'handle' for ipcMain.handle, 'on' for ipcMain.on. */
  getHandler: (channel: string) => { kind: 'handle' | 'on'; fn: (event: object, ...args: unknown[]) => unknown } | null | undefined;
  forPhones: (channel: string, args: unknown[]) => unknown[];
  /** What a preview address serves (src/main/preview-assets.ts): the window's protocol, asked with no window. */
  previewAsset: (request: Request) => Promise<Response>;
}

declare const desktop: Desktop;
export default desktop;
