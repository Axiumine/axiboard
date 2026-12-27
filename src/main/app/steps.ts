// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The start and the quit of the app are lists of steps. Each step runs on its
// own: one that throws, or whose promise rejects, is logged and the others go
// on, so a failing watcher does not leave the updater, the phone access or the
// schedule clock unstarted, and a failing server does not leave the sessions
// unstopped.
import { failStartup, startFailed } from './crash-guard';
import { fieldOf } from '../../common/unknown-values';

export type Step = readonly [name: string, run: () => unknown];

interface StepLog {
  error(...args: unknown[]): void;
}

function isThenable(value: unknown): value is PromiseLike<unknown> {
  return value !== null && value !== undefined && typeof fieldOf(value, 'then') === 'function';
}

/** Runs one step: a failure, now or later, is logged under `scope` and `name`, and goes no further. */
export function attempt(log: StepLog, scope: string, name: string, run: () => unknown): void {
  const failed = (err: unknown): void => {
    log.error(`[${scope}] ${name} failed`, err);
  };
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
 * start and goes to the crash guard (crash-guard.ts), which tells the user and ends the app; no step after it runs.
 * A start that has failed before (main.ts did not load whole) runs nothing.
 */
export function runStartup(log: StepLog, steps: readonly Step[], essential: string): void {
  if (startFailed()) return;
  for (const [name, run] of steps) {
    if (name !== essential) {
      attempt(log, 'start', name, run);
      continue;
    }
    try {
      run();
    } catch (err) {
      failStartup(err);
      return;
    }
  }
}
