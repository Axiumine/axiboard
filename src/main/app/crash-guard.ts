// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the main process does with an error nobody caught. Without a handler
// Electron shows its raw error box and the app is left in an unknown state.
// An error that reaches the handlers is logged with its stack and the app goes
// on, also while it starts (Electron only warns of one); one that repeats is
// logged once a minute, with a count, so a loop cannot fill the log.
//
// The start has two ways to fail that end the app, and both are routed here on
// purpose (the app may be half made, and a windowless process would hold the
// single-instance lock): a throw out of loading main.ts (entry.ts) and the
// failure of the main window's step (steps.ts). The box says what failed in plain
// words and where the log is. On Linux a box before 'ready' only writes to
// stderr, so it waits for 'ready' (the log is written at once), and the app
// still exits when 'ready' never comes. Nothing else of the app starts meanwhile.
import type { App, Dialog } from 'electron';
import { present } from '../../common/present';

const REPEAT_MS = 60_000;
const KEYS_KEPT = 50;
/** How long a failed start waits for 'ready' to show its box before it exits without one. */
const READY_WAIT_MS = 15_000;

/** An error whose message is already written for the user (db-open.ts); the box shows `plain` as it is. */
export class StartupProblem extends Error {
  readonly plain: string;

  constructor(plain: string, cause?: unknown) {
    super(plain, { cause });
    this.name = 'StartupProblem';
    this.plain = plain;
  }
}

export interface CrashGuardDeps {
  process: Pick<NodeJS.Process, 'on'>;
  app: Pick<App, 'exit' | 'isReady' | 'whenReady'>;
  dialog: Pick<Dialog, 'showErrorBox'>;
  log: { error(...args: unknown[]): void };
  /** The file the log is written to. */
  logFile: () => string;
  now?: () => number;
}

/** Whether the start has failed: the box is shown or waits for 'ready', and the app is on its way out. */
let failed = false;

/** Where a failed start goes. Without a guard (a test that loads main.ts alone) the error goes up to the caller. */
let route: (err: unknown) => void = (err) => {
  throw err;
};

/** Whether the start has failed: nothing else of the app starts then. */
export function startFailed(): boolean {
  return failed;
}

/** The start cannot go on (the main window's step failed): the box, and the app exits. */
export function failStartup(err: unknown): void {
  route(err);
}

function message(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

/** What tells one error from another: its kind, its message and the line it came from. */
function keyOf(err: unknown): string {
  if (!(err instanceof Error)) return String(err);
  return `${err.name}: ${err.message}\n${(err.stack ?? '').split('\n', 2)[1] ?? ''}`;
}

function plainOf(err: unknown): string {
  if (err instanceof StartupProblem) return err.plain;
  return `Axiboard hit an error while it was starting and cannot go on.\n\n${message(err).split('\n', 1)[0]}`;
}

/** What is logged of an error nobody caught: its stack, and for one that repeats a line once a minute, with a count. */
function reporter(log: CrashGuardDeps['log'], now: () => number): (err: unknown) => void {
  const seen = new Map<string, { at: number; hidden: number }>();
  return (err) => {
    const key = keyOf(err);
    const at = now();
    const before = seen.get(key);
    if (before && at - before.at < REPEAT_MS) {
      before.hidden += 1;
      return;
    }
    if (before?.hidden) log.error(`[main] the error below came ${before.hidden} more times and was not logged each time`);
    log.error('[main] uncaught error', err);
    seen.delete(key);
    seen.set(key, { at, hidden: 0 });
    if (seen.size > KEYS_KEPT) seen.delete(present(seen.keys().next().value, 'oldest key'));
  };
}

/** Installs the handlers and gives back the way out for a startup that failed (entry.ts calls it for main.ts). */
export function installCrashGuard(deps: CrashGuardDeps): (err: unknown) => void {
  const { process: proc, app, dialog, log } = deps;
  let leaving = false;
  failed = false;

  const logFile = (): string => {
    try {
      return deps.logFile();
    } catch {
      return 'the log folder of the app';
    }
  };

  function leave(text: string): void {
    if (leaving) return;
    leaving = true;
    try {
      dialog.showErrorBox('Axiboard could not start', text);
    } catch (boxError) {
      log.error('[startup] the error box did not open', boxError);
    }
    app.exit(1);
  }

  function fail(err: unknown): void {
    if (failed) return;
    failed = true;
    const plain = plainOf(err);
    log.error(`[startup] ${plain}`);
    log.error('[startup]', err);
    const text = `${plain}\n\nThe log has the details: ${logFile()}`;
    if (app.isReady()) {
      leave(text);
      return;
    }
    const limit = setTimeout(() => {
      leave(text);
    }, READY_WAIT_MS);
    void app.whenReady().then(() => {
      clearTimeout(limit);
      leave(text);
    });
  }

  const report = reporter(log, deps.now ?? (() => Date.now()));
  proc.on('uncaughtException', report);
  proc.on('unhandledRejection', report);
  route = fail;
  return fail;
}
