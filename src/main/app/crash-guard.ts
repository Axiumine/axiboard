// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the main process does with an error nobody caught. Without a handler
// Electron shows its raw error box and the app is left in an unknown state.
// While the app starts, an error ends it with a box that says what failed in
// plain words and where the log is (the app may be half made, and a windowless
// process would hold the single-instance lock). Once it has started, the error
// is logged with its stack and the app goes on; one that repeats is logged
// once a minute, with a count, so a loop cannot fill the log.
import type { App, Dialog } from 'electron';

const REPEAT_MS = 60_000;
const KEYS_KEPT = 50;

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
  app: Pick<App, 'exit'>;
  dialog: Pick<Dialog, 'showErrorBox'>;
  log: { error(...args: unknown[]): void };
  /** The file the log is written to. */
  logFile: () => string;
  now?: () => number;
}

/** Whether the ready work is still to be done: an error then is fatal. */
let starting = true;

/** The app has started: from now on an error is logged, and the app goes on. */
export function startupDone(): void {
  starting = false;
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

/** Installs the handlers and gives back the way out for a startup that failed (entry.ts calls it for main.ts). */
export function installCrashGuard(deps: CrashGuardDeps): (err: unknown) => void {
  const { process: proc, app, dialog, log } = deps;
  const now = deps.now ?? (() => Date.now());
  const seen = new Map<string, { at: number; hidden: number }>();
  let leaving = false;
  starting = true;

  const logFile = (): string => {
    try { return deps.logFile(); } catch { return 'the log folder of the app'; }
  };

  function fail(err: unknown): void {
    if (leaving) return;
    leaving = true;
    const plain = plainOf(err);
    log.error(`[startup] ${plain}`);
    log.error('[startup]', err);
    try {
      dialog.showErrorBox('Axiboard could not start', `${plain}\n\nThe log has the details: ${logFile()}`);
    } catch (boxError) {
      log.error('[startup] the error box did not open', boxError);
    }
    app.exit(1);
  }

  function report(err: unknown): void {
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
    if (seen.size > KEYS_KEPT) seen.delete(seen.keys().next().value as string);
  }

  const handle = (err: unknown): void => { if (starting) fail(err); else report(err); };
  proc.on('uncaughtException', handle);
  proc.on('unhandledRejection', handle);
  return fail;
}
