// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The breaker: three jobs in a row that end needing a person because something failed (an error, the checks, the
// rounds, a safety stop) pause the project, so a failing setup does not spend the quota all night. A job that reaches
// a ready pull request or a merge starts the count again. The count lives in the project's settings, so a restart
// keeps it.
import type { FactoryJob, HumanReason } from '../../common/factory/types';
import type { EngineDeps } from './engine-types';

/** The reasons that count as a failed job (a question, a spec to review or a conflict does not). */
const FAILURES: ReadonlySet<HumanReason | undefined> = new Set<HumanReason>(['error', 'gate', 'rounds', 'safety']);
const SUCCESSES: ReadonlySet<string> = new Set(['pr-ready', 'merged']);
const LIMIT = 3;
const PAUSED_TEXT = 'Paused after 3 failed jobs in a row.';

/**
 * Counts the move of a job from `before` to `after`; at the third failure in a row the project is paused. A job that
 * resumes from a stop waits for a person again with what it was asked: that failure was counted when it first happened.
 */
function trackBreaker(deps: Pick<EngineDeps, 'store' | 'notify' | 'emit'>, before: FactoryJob, after: FactoryJob): void {
  if (before.stage === after.stage || before.stage === 'stopped') return;
  const { store } = deps;
  const settings = store.settings(after.projectId);
  const streak = settings.failedInARow ?? 0;
  if (SUCCESSES.has(after.stage)) {
    if (streak > 0) store.saveSettings(after.projectId, { ...settings, failedInARow: 0 });
    return;
  }
  if (after.stage !== 'needs-human' || !FAILURES.has(after.humanReason)) return;
  if (streak + 1 < LIMIT) {
    store.saveSettings(after.projectId, { ...settings, failedInARow: streak + 1 });
    return;
  }
  store.saveSettings(after.projectId, { ...settings, failedInARow: 0, paused: true, pausedWhy: PAUSED_TEXT });
  deps.notify(after.projectId, after, 'paused', PAUSED_TEXT);
  deps.emit(after.projectId);
}

export { trackBreaker };
