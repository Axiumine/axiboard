// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Starts src/main in this process, on the stand-in for Electron, and gives back the engine. The order is the desktop app's
// (src/main/app/entry.ts): the data folder, the log, the handlers of errors, then main.ts.
import { isRecord } from '@axiboard/shared/is-record';
import { textOf } from '@axiboard/shared/text-of';
import fs from 'node:fs';
import path from 'node:path';
import type { ServerApp } from '../electron/app';
import type { Engine } from '../link/link';
import { SESSION_MARK, windowSocket } from '../link/window-wire';
import type { ComputerVoice, Desktop, EngineLog, LocalClientParts } from './desktop.cjs';
import { gitGraphDoors } from './git-graph-doors';
import { createGitRuns } from './git-running';
import { createLink } from './link';
import { logFileOf, ownFolder } from './log-file';
import { followLoginPath } from './login-path';
import { keepNotices } from './notices';
import { logToFile } from './quiet';
import { startDueSchedules } from './schedules';
import { screenRows } from './screen-rows';
import { createAsker } from './window-door';
import { serveWindows } from './window-server';

export interface BootDeps {
  desktop: Desktop;
  app: ServerApp;
  dialog: { showErrorBox: (title: string, content: string) => void };
  onDialog: (heard: (text: string) => void) => void;
  choosing: <T>(file: string, run: () => T) => T;
  /** Hears the notifications the app would show (electron/notification.ts). */
  onAlert: NonNullable<Engine['onAlert']>;
  /** Hears the restart into a new version (electron/updater.ts). */
  onRestart: NonNullable<Engine['onRestart']>;
  /** Gives up the download of one. */
  stopUpdate: () => void;
  process?: NodeJS.Process;
}

const isManifest = (value: unknown): value is { version: string } => typeof value === 'object' && value !== null && 'version' in value && typeof value.version === 'string';

function versionOf(root: string): string {
  const manifest: unknown = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
  if (!isManifest(manifest)) throw new Error(`${root} has no package.json of a build`);
  return manifest.version;
}

/** What Electron knows of an app by itself. */
function describe({ app, desktop }: BootDeps, proc: NodeJS.Process, own: string): void {
  const root = desktop.appRoot();
  app.describe({ version: versionOf(root), root });
  app.setPath('userData', own);
  // The programs and the licences a build carries. A package's launcher says where the package is; from the sources they
  // are beside what was built.
  const packed = proc.env.AXIBOARD_SERVER_ROOT;
  Object.assign(proc, { resourcesPath: packed ? path.join(packed, 'resources') : root });
}

/**
 * A server is often started with no locale (a container, a service, ssh that carries none). The desktop app then gives its
 * sessions LC_CTYPE=UTF-8, a name macOS knows and Linux does not: every shell would say it cannot set it.
 */
function nameLocale(env: NodeJS.ProcessEnv): void {
  if (!['LC_ALL', 'LC_CTYPE', 'LANG'].some((name) => env[name])) env['LC_CTYPE'] = 'C.UTF-8';
}

/**
 * SIGTERM, a closed terminal and Ctrl+C where the terminal does not take it quit in order. The log says what stopped the
 * program and that it stopped, as after a connection that was cut.
 */
function followSignals(app: ServerApp, proc: NodeJS.Process, log: EngineLog): void {
  for (const signal of ['SIGTERM', 'SIGINT', 'SIGHUP'] as const)
    proc.on(signal, () => {
      log.info(`[server] ${signal}: stopping`);
      app.quit();
    });
  app.on('quit', () => log.info('[server] stopped'));
  // Left alone, Node answers it by opening its inspector to every program of the user.
  proc.on('SIGUSR1', () => undefined);
}

/** What main.ts hands over as it loads: its remote API, and the door to its voice. */
type Handed = LocalClientParts & { voice?: ComputerVoice | undefined };

/** Asked before main.ts is loaded, which offers them as it loads; answers what it offered. */
function askedOfMain(desktop: Desktop): () => Handed | undefined {
  const offered: LocalClientParts[] = [];
  const voices: ComputerVoice[] = [];
  desktop.onLocalClient((parts) => {
    offered.push(parts);
  });
  desktop.onComputerVoice((voice) => {
    voices.push(voice);
  });
  // A session's screen, for what is typed into its CLI's prompt with no window to read it.
  desktop.onScreenRows(screenRows);
  return () => {
    const [client] = offered;
    return client && { ...client, voice: voices[0] };
  };
}

/** main.ts, up to the end of its start. A start that fails throws what the desktop app would show in its box. */
async function loadMain(deps: BootDeps, proc: NodeJS.Process, log: EngineLog, logFile: string): Promise<Handed> {
  const { desktop, app, dialog, onDialog } = deps;
  let box = 'The engine could not start';
  onDialog((text) => {
    box = text;
    log.error(text);
  });
  const handed = askedOfMain(desktop);
  const leave = app.leave;
  app.leave = () => undefined;
  desktop.installCrashGuard({ process: proc, app, dialog, log, logFile: () => logFile });
  // main.ts opens the files its command line names as it starts: it has none, the arguments are the interface's.
  const argv = proc.argv;
  proc.argv = argv.slice(0, 1);
  try {
    desktop.loadMain();
    // main.ts asked for this first: its start has run when this goes on.
    await app.whenReady();
  } catch (err) {
    log.error('[startup]', err);
    throw new Error(`The engine could not start: ${err instanceof Error ? err.message : String(err)}\nThe log has the details: ${logFile}`, { cause: err });
  } finally {
    proc.argv = argv;
  }
  if (desktop.startFailed()) throw new Error(box);
  app.leave = leave;
  const client = handed();
  if (!client) throw new Error(`The engine did not give its remote API. The log has the details: ${logFile}`);
  return client;
}

/** Where the one that has the folder serves second windows, says how to have one. */
const heldBy = (held: string, dataDir: string): string => (fs.existsSync(windowSocket(dataDir)) ? `${held}\nFor a second window on that Axiboard Server: axiboard-server --attach` : held);

/** Engine.stop(): the desktop app's quit, without ending the process. */
function stopper(app: ServerApp, close: () => void): () => Promise<void> {
  let stopped: Promise<void> | null = null;
  return () =>
    (stopped ??= new Promise((resolve) => {
      app.leave = () => {
        resolve();
      };
      close();
      app.quit();
    }));
}

/**
 * The sessions that run, or null where that cannot be told: herdr-core did not start (session-pty-boot.ts), so what it
 * kept from before may still run, and its marks stay.
 */
async function runningSessions(getHandler: Desktop['getHandler']): Promise<unknown> {
  // It answers once the kept sessions are picked up: what the terminal engine says is then final.
  const states = await getHandler('get-session-states')?.fn({});
  const terminals = await getHandler('get-terminal-engine')?.fn({});
  const isDown = isRecord(terminals) && textOf(terminals['reason']).startsWith('herdr-core could not start');
  return isDown ? null : states;
}

export async function boot(deps: BootDeps): Promise<Engine> {
  const { desktop, app, process: proc = process } = deps;
  // Before anything opens the database.
  const held = desktop.holdDataFolder('server');
  if (held) throw new Error(heldBy(held, desktop.dataFolder()));
  const dataDir = desktop.dataFolder();
  const own = ownFolder(dataDir);
  const logFile = logFileOf(dataDir);
  const log = desktop.log();
  logToFile(log, logFile, proc);
  describe(deps, proc, own);
  nameLocale(proc.env);
  // Every session inherits it (main.ts reads the environment as it loads): no second window is opened from inside one.
  proc.env[SESSION_MARK] = '1';
  followSignals(app, proc, log);
  const client = await loadMain(deps, proc, log, logFile);
  void followLoginPath(proc.env, desktop.readLoginPath);
  const { addSink, forPhones } = desktop;
  const getHandler = gitGraphDoors(desktop);
  const parts = { ...client, addSink, getHandler, forPhones, log, choosing: deps.choosing, runs: createGitRuns(), firstSteps: desktop.firstSteps, bypassNotice: desktop.bypassNotice, stopUpdate: deps.stopUpdate };
  const { link, close } = createLink(parts);
  startDueSchedules({ addSink, launcher: client.launcher, log });
  keepNotices({ addSink, publish: (notices) => getHandler('session-notices')?.fn({}, notices), states: () => runningSessions(getHandler), file: path.join(own, 'notices.json'), log });
  const version = app.getVersion();
  const asker = createAsker();
  const stopWindows = serveWindows({ dataDir, version, open: (buffered) => createLink({ ...parts, buffered }), onAlert: deps.onAlert, log, asker: asker.current });
  log.info(`[server] Axiboard Server ${version} is up, data folder ${dataDir}`);
  const end = (): void => {
    stopWindows();
    close();
  };
  return { link, version, dataDir, stop: stopper(app, end), onAlert: deps.onAlert, onRestart: deps.onRestart, onWindowAsk: asker.listen };
}
