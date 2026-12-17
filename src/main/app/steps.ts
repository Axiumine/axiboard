// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The start and the quit of the app are lists of steps. Each step runs on its
// own: one that throws, or whose promise rejects, is logged and the others go
// on, so a failing watcher does not leave the updater, the phone access or the
// schedule clock unstarted, and a failing server does not leave the sessions
// unstopped.
import { startupDone } from './crash-guard';

export type Step = readonly [name: string, run: () => unknown];

interface StepLog {
  error(...args: unknown[]): void;
}

function isThenable(value: unknown): value is PromiseLike<unknown> {
  return typeof (value as { then?: unknown } | null)?.then === 'function';
}

/** Runs one step: a failure, now or later, is logged under `scope` and `name`, and goes no further. */
export function attempt(log: StepLog, scope: string, name: string, run: () => unknown): void {
  const failed = (err: unknown): void => { log.error(`[${scope}] ${name} failed`, err); };
  try {
    const result = run();
    if (isThenable(result)) result.then(undefined, failed);
  } catch (err) {
    failed(err);
  }
}

/** Runs the steps in order, each on its own. */
export function runSteps(log: StepLog, scope: string, steps: readonly Step[]): void {
  for (const [name, run] of steps) attempt(log, scope, name, run);
}

/**
 * The start: every step on its own, except the one called `essential` (the main window). Its failure stops the
 * start and is thrown to the caller: the app cannot go on without it, and the crash guard (crash-guard.ts) tells
 * the user and ends the app. When the steps have run, the app counts as started.
 */
export function runStartup(log: StepLog, steps: readonly Step[], essential: string): void {
  for (const [name, run] of steps) {
    if (name === essential) run();
    else attempt(log, 'start', name, run);
  }
  startupDone();
}
