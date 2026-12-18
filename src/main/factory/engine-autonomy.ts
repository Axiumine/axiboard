// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The level of autonomy of a project's factory, changed in one step from the Factory tab's dialog (or lowered from a phone).
// Raising it is a decision of the person: to the pull request records the consent of the autopilot, merging alone needs the
// project's name typed, the 10 merged jobs, and records its own consent. Lowering never asks for anything: it switches off
// what the lower level does not use. The answer says what changed. None of it throws.
import { autonomyOfSettings, raisesAutonomy } from '../../common/factory/settings';
import type { FactoryAutonomy, FactorySettings } from '../../common/factory/types';
import { enqueue } from './engine-actions';
import type { EngineCtx } from './engine-core';
import { forgetPreflights, mergeLockProblem, stopMerging, without } from './engine-settings';
import type { AutonomyAnswer } from './engine-types';

interface AutonomyOpts {
  /** The name of the project, typed, for merging alone. */
  typed?: string;
  /** Queue the work items marked for the factory at once, at the new level. */
  runNow?: boolean;
}

/** Why the level cannot go to `to`, or null: only a step up has conditions. */
function problemWith(ctx: EngineCtx, projectId: string, move: { from: FactoryAutonomy; to: FactoryAutonomy }, typed: string | undefined): string | null {
  if (move.to !== 'merge' || move.from === 'merge') return null;
  const name = ctx.deps.projectName(projectId);
  if (name === null || typed !== name) return 'Type the name of the project to confirm.';
  return mergeLockProblem(ctx, projectId);
}

/** The levels where the factory starts work by itself. */
const usesAutopilot = (level: FactoryAutonomy): boolean => level === 'pr' || level === 'merge';

/** The settings at the new level: a step up records the consents it stands on, a step down drops the ones it no longer uses. */
function movedTo(settings: FactorySettings, from: FactoryAutonomy, to: FactoryAutonomy, at: string): FactorySettings {
  if (raisesAutonomy(from, to)) {
    const autopilot = usesAutopilot(to) && !usesAutopilot(from) ? { autopilotConsentAt: at } : {};
    return { ...settings, ...autopilot, ...(to === 'merge' ? { mergeConsentAt: at } : {}), autonomy: to };
  }
  let lower: FactorySettings = { ...settings, autonomy: to };
  if (!usesAutopilot(to)) lower = without(lower, 'autopilotConsentAt');
  return without(lower, 'mergeConsentAt');
}

/** Queues what is marked, one key at a time (a mark whose item is gone must not hold back the others). */
async function queueMarked(ctx: EngineCtx, projectId: string): Promise<{ jobs: string[] } | { error: string }> {
  const jobs: string[] = [];
  const errors: string[] = [];
  for (const key of ctx.deps.store.marks(projectId)) {
    const result = await enqueue(ctx, projectId, [key]);
    if ('error' in result) errors.push(result.error);
    else jobs.push(...result.jobs);
  }
  const first = errors.at(0);
  return jobs.length === 0 && first !== undefined ? { error: first } : { jobs };
}

/** Sets the level of autonomy of the project, and runs the marked work now when asked. */
async function setAutonomy(ctx: EngineCtx, projectId: string, to: FactoryAutonomy, opts: AutonomyOpts = {}): Promise<AutonomyAnswer> {
  const { store, now, emit } = ctx.deps;
  const before = store.settings(projectId);
  const from = autonomyOfSettings(before);
  if (opts.runNow === true && !before.enabled) return { error: 'The factory is not enabled for this project.' };
  const refused = problemWith(ctx, projectId, { from, to }, opts.typed);
  if (refused !== null) return { error: refused };
  if (to !== from) {
    store.saveSettings(projectId, movedTo(before, from, to, now().toISOString()));
    if (from === 'merge') stopMerging(ctx, projectId);
    forgetPreflights(ctx, projectId);
    emit(projectId);
    ctx.wake();
  }
  const answer: AutonomyAnswer = { ok: true, autonomy: { from, to }, jobs: [] };
  if (opts.runNow !== true) return answer;
  const queued = await queueMarked(ctx, projectId);
  return 'error' in queued ? { error: `The level is now ${to}, but the work was not queued: ${queued.error}` } : { ...answer, jobs: queued.jobs };
}

export { setAutonomy };
