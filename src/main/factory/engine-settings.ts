// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The consents and the settings of a project's factory: the user gives a consent, takes it back, changes the settings
// and says they looked at the tab. Each returns `{ ok }` or `{ error }` with a reason in plain words; none throws.
import { normalizeFactorySettings } from '../../common/factory/settings';
import { FINAL_STAGES } from '../../common/factory/transitions';
import type { FactorySettings } from '../../common/factory/types';
import type { EngineCtx } from './engine-core';
import { interruptKey, jobKey } from './engine-core';
import { mergedCount } from './engine-report';
import type { Done } from './engine-types';

/** Set by the engine alone (`consent`, the pause, `seen`, the breaker): never by a patch of the settings. */
const OWN_KEYS = ['enabledAt', 'autopilotConsentAt', 'mergeConsentAt', 'unprotectedConsentAt', 'paused', 'seenAt', 'failedInARow'];

/** Merged jobs a project needs before it may work on more than one job at a time or merge alone. */
const MERGES_NEEDED = 10;

const CONSENT_PATCH: Partial<Record<string, (at: string) => Partial<FactorySettings>>> = {
  enable: (at) => ({ enabled: true, enabledAt: at }),
  autopilot: (at) => ({ autopilot: true, autopilotConsentAt: at }),
  merge: (at) => ({ mergeConsentAt: at }),
  unprotected: (at) => ({ unprotectedConsentAt: at }),
};

/** What taking a consent back does to the settings: its timestamp goes, and what stood on it is switched off. */
const REVOKE: Partial<Record<string, (settings: FactorySettings) => FactorySettings>> = {
  enable: (settings) => ({ ...without(settings, 'enabledAt'), enabled: false }),
  autopilot: (settings) => ({ ...without(settings, 'autopilotConsentAt'), autopilot: false }),
  merge: (settings) => ({
    ...without(settings, 'mergeConsentAt'),
    level: settings.level === 'merge' ? 'pr' : settings.level,
  }),
  unprotected: (settings) => without(settings, 'unprotectedConsentAt'),
};

/** The consents that ask the person to type the project's name. */
const TYPED: ReadonlySet<string> = new Set(['merge', 'unprotected']);

function without(settings: FactorySettings, key: keyof FactorySettings): FactorySettings {
  return Object.fromEntries(Object.entries(settings).filter(([name]) => name !== key)) as unknown as FactorySettings;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function consent(ctx: EngineCtx, projectId: string, what: string, typed?: string): Done {
  const { store, now, projectName, emit } = ctx.deps;
  const make = CONSENT_PATCH[what];
  if (make === undefined) return { error: `There is no consent called ${what}.` };
  const name = projectName(projectId);
  if (TYPED.has(what) && (name === null || typed !== name)) {
    return { error: 'Type the name of the project to confirm.' };
  }
  store.saveSettings(projectId, { ...store.settings(projectId), ...make(now().toISOString()) });
  forgetPreflights(ctx, projectId);
  emit(projectId);
  ctx.wake();
  return { ok: true };
}

/**
 * The open jobs that were to merge on their own go back to a pull request: the consent they stood on is gone. A job that is
 * merging has its step stopped: the next one finds the level changed and leaves the merge to the person.
 */
function stopMerging(ctx: EngineCtx, projectId: string): void {
  const { store, now } = ctx.deps;
  for (const job of store.listJobs(projectId)) {
    if (job.level !== 'merge' || FINAL_STAGES.has(job.stage)) continue;
    store.saveJob({ ...job, level: 'pr', updatedAt: now().toISOString() });
    if (job.stage === 'merging') interruptKey(ctx, jobKey(job));
  }
}

/** The folders' preflights are read again at the next use: what a consent allowed (or took back) is not remembered. */
function forgetPreflights(ctx: EngineCtx, projectId: string): void {
  for (const key of ctx.preflights.keys()) if (key.startsWith(`${projectId}\0`)) ctx.preflights.delete(key);
}

/** Takes a consent back: the timestamp goes, so giving the consent again is a new decision. */
function revoke(ctx: EngineCtx, projectId: string, what: string): Done {
  const { store, emit } = ctx.deps;
  const make = REVOKE[what];
  if (make === undefined) return { error: `There is no consent called ${what}.` };
  store.saveSettings(projectId, make(store.settings(projectId)));
  if (what === 'merge') stopMerging(ctx, projectId);
  forgetPreflights(ctx, projectId);
  emit(projectId);
  ctx.wake();
  return { ok: true };
}

/** The user looked at the tab: the report starts again from now. */
function seen(ctx: EngineCtx, projectId: string): void {
  const { store, now, emit } = ctx.deps;
  store.saveSettings(projectId, { ...store.settings(projectId), seenAt: now().toISOString() });
  emit(projectId);
}

/** What a set of settings may not be without the user's consent. */
function settingsProblem(settings: FactorySettings): string | null {
  if (settings.level === 'merge' && settings.mergeConsentAt === undefined) {
    return 'Merging alone needs your typed consent.';
  }
  if (settings.autopilot && settings.autopilotConsentAt === undefined) {
    return 'The autopilot needs your consent.';
  }
  if (settings.enabled && settings.enabledAt === undefined) return 'The factory needs your consent to be enabled.';
  return null;
}

/** Whether the project has merged the jobs it needs to run more than one at a time or to merge alone. */
function earned(ctx: EngineCtx, projectId: string): boolean {
  return mergedCount(ctx.deps.store.listJobs(projectId)) >= MERGES_NEEDED;
}

/** Why a run may not merge alone yet (the project has not merged 10 jobs), or null. */
function mergeLockProblem(ctx: EngineCtx, projectId: string): string | null {
  return earned(ctx, projectId) ? null : `Wait for ${MERGES_NEEDED} merged jobs before merging alone.`;
}

/** What is raised before the project has earned it: more than one job at a time, merging alone. */
function thresholdProblem(ctx: EngineCtx, projectId: string, before: FactorySettings, after: FactorySettings): string | null {
  const raisesConcurrency = after.concurrency > 1 && after.concurrency > before.concurrency;
  const raisesLevel = after.level === 'merge' && before.level !== 'merge';
  if (raisesConcurrency && !earned(ctx, projectId)) {
    return `Wait for ${MERGES_NEEDED} merged jobs before running more than one job at a time.`;
  }
  return raisesLevel ? mergeLockProblem(ctx, projectId) : null;
}

function saveSettings(
  ctx: EngineCtx,
  projectId: string,
  patch: unknown,
): { ok: true; settings: FactorySettings } | { error: string } {
  const { store, emit } = ctx.deps;
  const before = store.settings(projectId);
  const given = isRecord(patch) ? Object.entries(patch).filter(([key]) => !OWN_KEYS.includes(key)) : [];
  const settings = normalizeFactorySettings({ ...before, ...Object.fromEntries(given) });
  const problem = settingsProblem(settings) ?? thresholdProblem(ctx, projectId, before, settings);
  if (problem !== null) return { error: problem };
  store.saveSettings(projectId, settings);
  emit(projectId);
  ctx.wake();
  return { ok: true, settings };
}

export { consent, mergeLockProblem, revoke, saveSettings, seen };
