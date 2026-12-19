// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The consents and the settings of a project's factory: the user gives a consent, takes it back, changes the settings
// and says they looked at the tab. Each returns `{ ok }` or `{ error }` with a reason in plain words; none throws.
import { autonomyOfSettings, autopilotConsent, normalizeFactorySettings, raisesAutonomy } from '../../common/factory/settings';
import { FINAL_STAGES } from '../../common/factory/transitions';
import type { FactoryAutonomy, FactorySettings, ProviderStage, StageProvider } from '../../common/factory/types';
import type { EngineCtx } from './engine-core';
import { interruptKey, jobKey } from './engine-core';
import { providerOfStage } from './engine-provider';
import { mergedCount } from './engine-report';
import { codexProblem } from './provider-status';
import type { Done } from './engine-types';

/** Set by the engine alone (`consent`, the pause, `seen`, the breaker): never by a patch of the settings. */
const OWN_KEYS = ['enabledAt', 'autopilotConsentAt', 'mergeConsentAt', 'unprotectedConsentAt', 'paused', 'pausedWhy', 'seenAt', 'failedInARow', 'providerConsents', 'opencodeOffered'];

/** Merged jobs a project needs before it may merge alone. */
const MERGES_NEEDED = 10;

/** The longest login of GitHub (an app's has `[bot]` after it). */
const MAX_LOGIN = 39;
const BOT_SUFFIX = '[bot]';

const CONSENT_PATCH: Partial<Record<string, (at: string, settings: FactorySettings) => Partial<FactorySettings>>> = {
  enable: (at) => ({ enabled: true, enabledAt: at }),
  // The autopilot starts from the level that goes to the pull request: a lower one is raised to it, a higher one stays.
  autopilot: (at, settings) => ({
    autopilotConsentAt: at,
    autonomy: raisesAutonomy(autonomyOfSettings(settings), 'pr') ? 'pr' : autonomyOfSettings(settings),
  }),
  merge: (at) => ({ mergeConsentAt: at }),
  unprotected: (at) => ({ unprotectedConsentAt: at }),
};

/** The level of autonomy `settings` have, or `most` when theirs is higher. */
function cappedAt(settings: FactorySettings, most: FactoryAutonomy): FactoryAutonomy {
  const current = autonomyOfSettings(settings);
  return raisesAutonomy(most, current) ? most : current;
}

/** What taking a consent back does to the settings: its timestamp goes, and what stood on it is switched off. */
const REVOKE: Partial<Record<string, (settings: FactorySettings) => FactorySettings>> = {
  enable: (settings) => ({ ...without(settings, 'enabledAt'), enabled: false }),
  // No autopilot without its consent: the level goes back to the one where the person starts the jobs.
  autopilot: (settings) => ({ ...without(settings, 'autopilotConsentAt'), autonomy: cappedAt(settings, 'assisted') }),
  merge: (settings) => ({ ...without(settings, 'mergeConsentAt'), autonomy: cappedAt(settings, 'pr') }),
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
  const settings = store.settings(projectId);
  store.saveSettings(projectId, { ...settings, ...make(now().toISOString(), settings) });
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

/** The stages a job passes through before its spec is done: a job still there goes on to the pull request or stops after the spec by the level it has. */
const BEFORE_SPEC_DONE: ReadonlySet<string> = new Set(['queued', 'intake', 'needs-info', 'spec']);

/** The open jobs that have not finished their spec stop after it: the first level, which no job goes past on its own. */
function stopAfterSpec(ctx: EngineCtx, projectId: string): void {
  const { store, now } = ctx.deps;
  for (const job of store.listJobs(projectId)) {
    if (job.level === 'spec' || FINAL_STAGES.has(job.stage) || !BEFORE_SPEC_DONE.has(job.resumeStage ?? job.stage)) continue;
    store.saveJob({ ...job, level: 'spec', updatedAt: now().toISOString() });
  }
}

/** What the open jobs lose when the autonomy goes from `from` down to `to`: the merge, and at the first level the way to the pull request. */
function lowerJobs(ctx: EngineCtx, projectId: string, move: { from: FactoryAutonomy; to: FactoryAutonomy }): void {
  if (move.from === 'merge') stopMerging(ctx, projectId);
  if (move.to === 'manual') stopAfterSpec(ctx, projectId);
}

/** The levels where the factory starts work by itself. */
const usesAutopilot = (level: FactoryAutonomy): boolean => level === 'pr' || level === 'merge';

/**
 * The settings after the autonomy went down (`after` already has the lower one): the typed consent goes, and so does the
 * autopilot's when the level no longer uses it. A level that does use it keeps the consent it stood on, which was the typed one
 * when merging alone had no consent of its own: a step down never leaves the autopilot on without one.
 */
function lowerSettings(before: FactorySettings, after: FactorySettings): FactorySettings {
  let lower = after;
  if (!usesAutopilot(autonomyOfSettings(after))) lower = without(lower, 'autopilotConsentAt');
  else if (lower.autopilotConsentAt === undefined) {
    const kept = autopilotConsent(before);
    if (kept !== undefined) lower = { ...lower, autopilotConsentAt: kept };
  }
  return without(lower, 'mergeConsentAt');
}

/** The folders' preflights are read again at the next use: what a consent allowed (or took back) is not remembered. */
function forgetPreflights(ctx: EngineCtx, projectId: string): void {
  const mine = [...ctx.preflights.keys()].filter((key) => key.startsWith(`${projectId}\0`));
  for (const key of mine) ctx.preflights.delete(key);
}

/** What a preflight reads of the folders' settings, as one text: the base branch and the check command of each folder. */
function preflightReads(settings: FactorySettings): string {
  return JSON.stringify(Object.entries(settings.folders).map(([folder, one]) => [folder, one.baseBranch, one.checkCommand]));
}

/** Takes a consent back: the timestamp goes, so giving the consent again is a new decision. */
function revoke(ctx: EngineCtx, projectId: string, what: string): Done {
  const { store, emit } = ctx.deps;
  const make = REVOKE[what];
  if (make === undefined) return { error: `There is no consent called ${what}.` };
  const before = store.settings(projectId);
  const after = make(before);
  store.saveSettings(projectId, after);
  lowerJobs(ctx, projectId, { from: autonomyOfSettings(before), to: autonomyOfSettings(after) });
  if (what === 'merge') stopMerging(ctx, projectId);
  forgetPreflights(ctx, projectId);
  emit(projectId);
  ctx.wake();
  return { ok: true };
}

/** The stages the settings give to `provider`, taken off: they run on Claude Code again. */
function withoutProvider(settings: FactorySettings, provider: StageProvider): Partial<Record<ProviderStage, StageProvider>> {
  const kept = Object.entries(settings.providers ?? {}).filter(([, chosen]) => chosen !== provider);
  return Object.fromEntries(kept);
}

/** The models left when the stages that ran on `provider` in `before` lose theirs: a model chosen for a provider means nothing elsewhere. */
function modelsWithout(before: FactorySettings, provider: StageProvider): Pick<FactorySettings, 'providerModels'> {
  const kept = Object.entries(before.providerModels ?? {}).filter(([stage]) => before.providers?.[stage as ProviderStage] !== provider);
  return kept.length === 0 ? {} : { providerModels: Object.fromEntries(kept) };
}

/** Why the provider may not be given the project's code, or null: Codex where it cannot run stages, OpenCode while the project does not offer it. */
function providerProblem(ctx: EngineCtx, settings: FactorySettings, provider: 'codex' | 'opencode'): string | null {
  if (provider === 'codex') return codexProblem(ctx.deps.providerStatus?.().codex);
  return settings.opencodeOffered === true ? null : 'Turn on "Offer OpenCode (experimental)" for this project first.';
}

/** Kills the stages that run on `provider` for this project, by the settings they were started with: their answers are thrown away and they run again, on Claude Code. */
function interruptProviderStages(ctx: EngineCtx, settings: FactorySettings, projectId: string, provider: StageProvider): void {
  for (const job of ctx.deps.store.listJobs(projectId)) {
    const key = jobKey(job);
    if (ctx.inflight.has(key) && providerOfStage(settings, job.stage) === provider) interruptKey(ctx, key);
  }
}

/**
 * The project's consent that its code goes to a provider other than Claude Code (Codex: only where Codex can run stages).
 * Taking it back puts every stage of that provider on Claude Code again, drops the models chosen for those stages, and kills the ones that run there now. Either way the provider's pause is lifted: the person
 * has looked at it.
 */
function providerConsent(ctx: EngineCtx, projectId: string, provider: 'codex' | 'opencode', on: boolean): Done {
  const { store, now, emit } = ctx.deps;
  const settings = store.settings(projectId);
  const { [provider]: given, ...others } = settings.providerConsents ?? {};
  if (on) {
    const problem = providerProblem(ctx, settings, provider);
    if (problem !== null) return { error: problem };
    store.saveSettings(projectId, { ...settings, providerConsents: { ...others, [provider]: given ?? now().toISOString() } });
  } else {
    store.saveSettings(projectId, { ...without(settings, 'providerModels'), providerConsents: others, providers: withoutProvider(settings, provider), ...modelsWithout(settings, provider) });
    interruptProviderStages(ctx, settings, projectId, provider);
  }
  ctx.providerPauses.delete(provider);
  emit(projectId);
  ctx.wake();
  return { ok: true };
}

/**
 * Whether the project offers OpenCode (experimental), off until it is turned on. Turning it on gives no consent. Turning it off
 * takes the consent back first, by the path of any other consent: its stages go to Claude Code with their models, the ones that run
 * now are killed and the pause is lifted. Nothing of OpenCode stays in the settings.
 */
function offerOpencode(ctx: EngineCtx, projectId: string, on: boolean): Done {
  const { store, emit } = ctx.deps;
  if (on) {
    store.saveSettings(projectId, { ...store.settings(projectId), opencodeOffered: true });
  } else {
    providerConsent(ctx, projectId, 'opencode', false);
    store.saveSettings(projectId, without(store.settings(projectId), 'opencodeOffered'));
  }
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
  if (settings.autopilot && autopilotConsent(settings) === undefined) {
    return 'The autopilot needs your consent.';
  }
  if (settings.enabled && settings.enabledAt === undefined) return 'The factory needs your consent to be enabled.';
  return null;
}

/** Whether the project has merged the jobs it needs to merge alone. */
function earned(ctx: EngineCtx, projectId: string): boolean {
  return mergedCount(ctx.deps.store.listJobs(projectId)) >= MERGES_NEEDED;
}

/** Why a run may not merge alone yet (the project has not merged 10 jobs), or null. */
function mergeLockProblem(ctx: EngineCtx, projectId: string): string | null {
  return earned(ctx, projectId) ? null : `Wait for ${MERGES_NEEDED} merged jobs before merging alone.`;
}

/** What is raised before the project has earned it: merging alone. */
function thresholdProblem(ctx: EngineCtx, projectId: string, before: FactorySettings, after: FactorySettings): string | null {
  return after.level === 'merge' && before.level !== 'merge' ? mergeLockProblem(ctx, projectId) : null;
}

/**
 * The settings a patch makes. The level of autonomy decides `level` and `autopilot`: a patch that names it wins, and one that
 * names only `level` or `autopilot` (a page that does not know the autonomy yet) changes the autonomy through them.
 */
function patched(before: FactorySettings, given: [string, unknown][]): FactorySettings {
  const keys = given.map(([key]) => key);
  const merged: Record<string, unknown> = { ...before, ...Object.fromEntries(given) };
  if (!keys.includes('autonomy') && (keys.includes('level') || keys.includes('autopilot'))) {
    delete merged.autonomy;
    // An autopilot switched off cannot stay at the level that merges by itself: the person starts the jobs again.
    if (given.some(([key, value]) => key === 'autopilot' && value === false) && merged.level === 'merge') merged.level = 'pr';
  }
  return normalizeFactorySettings(merged);
}

function saveSettings(
  ctx: EngineCtx,
  projectId: string,
  patch: unknown,
): { ok: true; settings: FactorySettings } | { error: string } {
  const { store, emit } = ctx.deps;
  const before = store.settings(projectId);
  const given = isRecord(patch) ? Object.entries(patch).filter(([key]) => !OWN_KEYS.includes(key)) : [];
  const asked = patched(before, given);
  const move = { from: autonomyOfSettings(before), to: autonomyOfSettings(asked) };
  const lowering = raisesAutonomy(move.to, move.from);
  const settings = lowering ? lowerSettings(before, asked) : asked;
  const problem = settingsProblem(settings) ?? thresholdProblem(ctx, projectId, before, settings);
  if (problem !== null) return { error: problem };
  store.saveSettings(projectId, settings);
  if (preflightReads(before) !== preflightReads(settings)) forgetPreflights(ctx, projectId);
  if (settings.issueLabel !== before.issueLabel || JSON.stringify(settings.trustedBots) !== JSON.stringify(before.trustedBots)) ctx.issuePolls.delete(projectId);
  if (lowering) lowerJobs(ctx, projectId, move);
  emit(projectId);
  ctx.wake();
  return { ok: true, settings };
}

/** Whether `login` is one of GitHub: letters, digits and dashes, none at either end, with `[bot]` after it for an app. */
function isLogin(login: string): boolean {
  const name = login.endsWith(BOT_SUFFIX) ? login.slice(0, -BOT_SUFFIX.length) : login;
  return name.length > 0 && name.length <= MAX_LOGIN && /^[A-Za-z0-9-]+$/.test(name) && !name.startsWith('-') && !name.endsWith('-');
}

/**
 * A bot whose label may start an issue by itself (a production error): its login is added to the trusted ones, once. The
 * login is the exact one GitHub shows on the issue (a bot's ends in `[bot]`); anything else is refused.
 */
function trustBot(ctx: EngineCtx, projectId: string, login: string): Done {
  const { store, emit } = ctx.deps;
  if (!isLogin(login)) return { error: 'This is not the login of a GitHub account or bot.' };
  const settings = store.settings(projectId);
  if (settings.trustedBots.includes(login)) return { ok: true };
  store.saveSettings(projectId, { ...settings, trustedBots: [...settings.trustedBots, login] });
  // The labeled issues the autopilot has read were judged by the bots of that time.
  ctx.issuePolls.delete(projectId);
  emit(projectId);
  ctx.wake();
  return { ok: true };
}

export { consent, forgetPreflights, lowerJobs, lowerSettings, mergeLockProblem, offerOpencode, providerConsent, revoke, saveSettings, seen, trustBot, usesAutopilot };
