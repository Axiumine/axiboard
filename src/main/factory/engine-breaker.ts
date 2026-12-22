// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// engine-breaker.ts: the breaker. Three jobs in a row that end needing a person for a failure (an error, the checks, the
// rounds, a safety stop) pause the project, so a failing setup does not spend the quota all night. A job that reaches
// a ready pull request or a merge starts the count again. The count lives in the project's settings, so a restart
// keeps it. With the rule `recover` on the pause ends by itself: after an hour one job at a time is tried, two that end well
// make the project go on as before, and one that fails pauses it again for twice as long. A pause a person makes never ends by itself.
import { rulesOf } from '../../../shared/src/factory-rules';
import type { FactoryJob, FactorySettings, HumanReason } from '../../common/factory/types';
import type { EngineDeps } from './engine-types';

type Deps = Pick<EngineDeps, 'store' | 'notify' | 'emit' | 'now'>;

/** The reasons that count as a failed job (a question, a spec to review or a conflict does not). */
const FAILURES: ReadonlySet<HumanReason | undefined> = new Set<HumanReason>(['error', 'gate', 'rounds', 'safety']);
const SUCCESSES: ReadonlySet<string> = new Set(['pr-ready', 'merged']);
const LIMIT = 3;
const PAUSED_TEXT = 'Paused after 3 failed jobs in a row.';
const AGAIN_TEXT = 'Paused: the job that was tried after the pause failed too.';
const FIRST_WAIT_MINUTES = 60;
const MAX_WAIT_MINUTES = 8 * 60;
const TRIAL_JOBS = 2;
const MINUTE_MS = 60_000;

/** The settings without the breaker's own pause: a person paused the project, or let it go on. */
function withoutBreaker(settings: FactorySettings): FactorySettings {
  const plain = { ...settings };
  delete plain.breaker;
  return plain;
}

/** Whether one job at a time runs, to see if the project can go on after the breaker's pause. */
const inTrial = (settings: FactorySettings): boolean => settings.breaker !== undefined && settings.paused !== true;

/** A job ended well: the count starts again, and the second one after a pause ends the trial. */
function endedWell(deps: Deps, projectId: string, settings: FactorySettings): void {
  const { breaker } = settings;
  if (breaker === undefined) {
    if ((settings.failedInARow ?? 0) > 0) deps.store.saveSettings(projectId, { ...settings, failedInARow: 0 });
    return;
  }
  // A stage that was still running when the pause began ends now: it is no trial, and the pause keeps its end.
  if (settings.paused === true) return;
  const passed = (breaker.passed ?? 0) + 1;
  deps.store.saveSettings(projectId, passed < TRIAL_JOBS ? { ...settings, failedInARow: 0, breaker: { ...breaker, passed } } : { ...withoutBreaker(settings), failedInARow: 0 });
}

/** The project is paused, and (with the rule on) until when. */
function pause(deps: Deps, job: FactoryJob, settings: FactorySettings, { text, waitMinutes }: { text: string; waitMinutes: number }): void {
  const until = new Date(deps.now().getTime() + waitMinutes * MINUTE_MS);
  const again = rulesOf(settings).recover;
  const pausedWhy = again ? `${text} One job is tried at ${until.toTimeString().slice(0, 5)}.` : text;
  const breaker = again ? { breaker: { waitMinutes, until: until.toISOString() } } : {};
  deps.store.saveSettings(job.projectId, { ...withoutBreaker(settings), ...breaker, failedInARow: 0, paused: true, pausedWhy });
  deps.notify(job.projectId, job, 'paused', pausedWhy);
  deps.emit(job.projectId);
}

/**
 * Counts the move of a job from `before` to `after`; at the third failure in a row the project is paused. A job that
 * resumes from a stop waits for a person again with what it was asked: that failure was counted when it first happened.
 */
function trackBreaker(deps: Deps, before: FactoryJob, after: FactoryJob): void {
  if (before.stage === after.stage || before.stage === 'stopped') return;
  const settings = deps.store.settings(after.projectId);
  if (SUCCESSES.has(after.stage)) {
    endedWell(deps, after.projectId, settings);
    return;
  }
  if (after.stage !== 'needs-human' || !FAILURES.has(after.humanReason) || settings.paused === true) return;
  if (settings.breaker !== undefined) {
    pause(deps, after, settings, { text: AGAIN_TEXT, waitMinutes: Math.min(MAX_WAIT_MINUTES, settings.breaker.waitMinutes * 2) });
    return;
  }
  const streak = (settings.failedInARow ?? 0) + 1;
  if (streak < LIMIT) deps.store.saveSettings(after.projectId, { ...settings, failedInARow: streak });
  else pause(deps, after, settings, { text: PAUSED_TEXT, waitMinutes: FIRST_WAIT_MINUTES });
}

/** Ends the breaker's pause when its time is over: the project goes on with one job at a time. */
function reopen(deps: Pick<Deps, 'store' | 'emit' | 'now'>, projectId: string): void {
  const settings = deps.store.settings(projectId);
  const { breaker } = settings;
  if (settings.paused !== true || breaker?.until === undefined || breaker.until > deps.now().toISOString()) return;
  deps.store.saveSettings(projectId, { ...settings, paused: false, breaker: { waitMinutes: breaker.waitMinutes } });
  deps.emit(projectId);
}

export { inTrial, reopen, trackBreaker, withoutBreaker };
