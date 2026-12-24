// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Stopping or restarting the run of a task that a page shows, and not the one that took its place before the click arrived.
import { fieldsOf } from '../common/unknown-values';

/** Does `act` on the run that started at `startedAt`; on whichever runs now, when the page does not say which one it shows. */
export function onShownRun(getRun: () => unknown, startedAt: unknown, act: () => unknown): unknown {
  if (typeof startedAt !== 'number') return act();
  const run = fieldsOf(getRun());
  if (run.running === true && run.startedAt === startedAt) return act();
  return { ok: false, error: 'This run has already ended.', code: 'other-run' };
}
