// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Two small guards of the engine's steps: no external effect (a push, a pull request, a merge) happens for a run a person
// stopped, and a wait that a test can shorten.
import { Abandoned } from './engine-core';
import type { Run } from './engine-core';

/** Throws Abandoned when a person stopped or rejected the job since this run began: nothing external may follow. */
function alive(run: Run): void {
  if ((run.ctx.epochs.get(run.key) ?? 0) !== run.epoch) throw new Abandoned();
}

/** Waits `ms` milliseconds. */
function pause(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export { alive, pause };
