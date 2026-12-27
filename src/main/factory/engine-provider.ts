// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The providers behind the stages: who runs the stage a job is in, whether that provider can take a stage now, and what the
// engine does when it cannot. A provider other than Claude Code that answers "quota used up" or "sign in again" is paused for
// a while (longer each time it fails again), and the jobs of its stages wait where they are: that is no failed job, so the
// breaker does not count it. One of its stages that succeeds lifts the pause.
import type { FactoryJob, FactorySettings, FactoryStage, FactoryState, ProviderPause, ProviderStage, QuotaView, StageProvider } from '../../common/factory/types';
import { PROVIDER_NAMES, stageProvider } from './agent-run';
import { PROVIDER_ORDER } from '../../../shared/src/factory-labels';
import type { EngineCtx, Run } from './engine-core';
import { commit, messageOf } from './engine-core';
import { costOf, failedRunOf } from './stage-run';
import { fieldsOf, holdsTexts, isList, isWhole } from '../../common/unknown-values';

type Pause = Required<ProviderPause> & { strikes: number };

const MINUTE_MS = 60_000;
/** How long a provider is paused the first time, by the reason; each new failure doubles it, up to MAX_PAUSE_MS. */
const FIRST_PAUSE_MS = { quota: 30 * MINUTE_MS, auth: 10 * MINUTE_MS };
const MAX_PAUSE_MS = 6 * 60 * MINUTE_MS;
const REASON_CHARS = 200;

/** The stages of a job that a provider is chosen for. */
const PROVIDER_STAGE_OF: Partial<Record<FactoryStage, ProviderStage>> = {
  intake: 'intake',
  spec: 'spec',
  build: 'build',
  review: 'review',
  approve: 'approve',
};
const PROVIDER_STAGES = Object.values(PROVIDER_STAGE_OF);

/** What the quota of each provider says now: Claude Code's, and the others'. */
interface QuotaViews {
  claude: QuotaView;
  others: Partial<Record<StageProvider, QuotaView>>;
}

/** Who runs the stage a job is in, by the settings; Claude Code for a stage no provider is chosen for. */
function providerOfStage(settings: FactorySettings, stage: FactoryStage): StageProvider {
  const chosen = PROVIDER_STAGE_OF[stage];
  return chosen === undefined ? 'claude' : stageProvider(settings, chosen, '').provider;
}

/**
 * What a pause is kept under: Codex and OpenCode have one login for the whole app, so one pause; Claude Code runs on the account of
 * each project (the projects may have different ones), so a limit of one project's account pauses that project only.
 */
function pauseKey(provider: StageProvider, projectId: string): string {
  return provider === 'claude' ? `claude\0${projectId}` : provider;
}

/** The pause of a provider while it lasts; undefined when there is none or it is over (its record stays, to double the next one). */
function activePause(ctx: EngineCtx, provider: StageProvider, projectId: string): ProviderPause | undefined {
  const pause = ctx.providerPauses.get(pauseKey(provider, projectId));
  if (pause === undefined || pause.until <= ctx.deps.now().toISOString()) return undefined;
  return { reason: pause.reason, until: pause.until };
}

/** The pauses that last now, as the tab shows them; undefined when there is none. */
function pausesView(ctx: EngineCtx, projectId: string): Partial<Record<StageProvider, ProviderPause>> | undefined {
  const active = PROVIDER_ORDER.flatMap((provider) => {
    const pause = activePause(ctx, provider, projectId);
    return pause === undefined ? [] : [[provider, pause] as const];
  });
  return active.length === 0 ? undefined : Object.fromEntries(active);
}

/** What the state of a project says of the providers other than Claude Code: what this computer has, the pauses, the quotas. */
function providerFields(ctx: EngineCtx, projectId: string): Pick<FactoryState, 'providers' | 'providerPause' | 'providerQuota'> {
  const providers = ctx.deps.providerStatus?.();
  const providerPause = pausesView(ctx, projectId);
  const providerQuota = ctx.providerQuotas.get(projectId);
  return {
    ...(providers === undefined ? {} : { providers }),
    ...(providerPause === undefined ? {} : { providerPause }),
    ...(providerQuota === undefined ? {} : { providerQuota }),
  };
}

/** Whether the provider takes no new stage: its quota is used up or unreadable, or it was paused after an error. */
function providerBlocked(ctx: EngineCtx, views: QuotaViews, target: { provider: StageProvider; projectId: string }): boolean {
  const { provider } = target;
  const view = provider === 'claude' ? views.claude : views.others[provider];
  return (view !== undefined && view.pausedBy !== null) || activePause(ctx, provider, target.projectId) !== undefined;
}

/** The providers other than Claude Code that the stages of the settings run on. */
function otherProviders(settings: FactorySettings): StageProvider[] {
  const used = new Set(PROVIDER_STAGES.map((stage) => stageProvider(settings, stage, '').provider));
  used.delete('claude');
  return [...used];
}

/** What the quota of each of those providers says (Claude Code's is read by the tick itself). */
async function readProviderQuotas(ctx: EngineCtx, projectId: string, providers: StageProvider[]): Promise<Partial<Record<StageProvider, QuotaView>>> {
  const views: Partial<Record<StageProvider, QuotaView>> = {};
  for (const provider of providers) views[provider] = await ctx.deps.quota.check(projectId, provider);
  ctx.providerQuotas.set(projectId, views);
  return views;
}

/** No stage runs on another provider: there is no other quota to show. */
function forgetProviderQuotas(ctx: EngineCtx, projectId: string): Partial<Record<StageProvider, QuotaView>> {
  ctx.providerQuotas.delete(projectId);
  return {};
}

/** What a person has to do about a provider that answers "auth": OpenCode has no login, only the OpenRouter key. */
function authHead(provider: StageProvider): string {
  return provider === 'opencode' ? 'Check the OpenRouter key' : 'Sign in again';
}

/** The words of a pause: why the provider takes nothing for now. */
function reasonOf(provider: StageProvider, kind: 'quota' | 'auth', message: string): string {
  const head = kind === 'quota' ? 'Quota used up' : authHead(provider);
  return `${head}: ${message}`.slice(0, REASON_CHARS);
}

/** What stopped a provider: why, in its own words, and when it ends (in milliseconds) if it said. */
interface Outage {
  kind: 'quota' | 'auth';
  message: string;
  end?: number;
}

/**
 * When a used-up limit ends: the time the run said, else the one the project's Claude quota reading says its window resets (for
 * Claude Code, whose quota is read). A time that is not ahead is none, and none is later than the longest pause. Undefined when
 * nothing says.
 */
function limitEnd(ctx: EngineCtx, projectId: string, provider: StageProvider, resetsAt: string | undefined): number | undefined {
  const now = ctx.deps.now().getTime();
  const reading = provider === 'claude' ? ctx.quotas.get(projectId)?.resetsAt : undefined;
  const ahead = [resetsAt, reading].map((text) => Date.parse(text ?? '')).find((at) => at > now);
  return ahead === undefined ? undefined : Math.min(ahead, now + MAX_PAUSE_MS);
}

/**
 * Pauses the provider; true when it is the first failure of this outage (a person is told once). Stages that run together
 * report one outage together: while the pause lasts, a failure is the same outage and changes nothing. Only a failure after
 * the pause was over counts as a strike and doubles the next one, unless the outage says when it ends.
 */
function startPause(ctx: EngineCtx, target: { provider: StageProvider; projectId: string }, outage: Outage): boolean {
  const key = pauseKey(target.provider, target.projectId);
  const before = ctx.providerPauses.get(key);
  if (activePause(ctx, target.provider, target.projectId) !== undefined) return false;
  const strikes = before === undefined ? 0 : before.strikes + 1;
  const now = ctx.deps.now().getTime();
  const until = outage.end ?? now + Math.min(MAX_PAUSE_MS, FIRST_PAUSE_MS[outage.kind] * 2 ** strikes);
  ctx.providerPauses.set(key, { reason: reasonOf(target.provider, outage.kind, outage.message), until: new Date(until).toISOString(), strikes });
  keepPauses(ctx);
  return before === undefined;
}

const NOTE = 'pauses';

/** A pause as the note keeps it: its key, then what it is. */
const isKeptPause = (one: unknown): one is [string, Pause] => isList(one) && typeof one[0] === 'string' && holdsTexts(one[1], ['reason', 'until']) && isWhole(fieldsOf(one[1]).strikes);

/** Keeps the pauses across restarts: the ones of the whole app with every project, the one of an account with its own. */
function keepPauses(ctx: EngineCtx): void {
  const { store, projectIds } = ctx.deps;
  for (const projectId of projectIds().filter((id) => store.settings(id).enabled)) {
    const mine = [...ctx.providerPauses].filter(([key]) => !key.includes('\0') || key === pauseKey('claude', projectId));
    store.saveNote(projectId, NOTE, mine.length === 0 ? null : mine);
  }
}

/** Takes up the pauses an earlier run of the app left, once. */
function restorePauses(ctx: EngineCtx): void {
  if (ctx.restored) return;
  ctx.restored = true;
  for (const projectId of ctx.deps.projectIds()) {
    const kept = ctx.deps.store.note(projectId, NOTE);
    for (const [key, pause] of isList(kept) ? kept.filter(isKeptPause) : []) ctx.providerPauses.set(key, pause);
  }
}

/** A provider that answered well is no longer paused. */
function clearPause(ctx: EngineCtx, provider: StageProvider, projectId: string): void {
  if (!ctx.providerPauses.delete(pauseKey(provider, projectId))) return;
  keepPauses(ctx);
  ctx.deps.emit(projectId);
}

/** Why a provider waits, for the notice of its first pause. */
function waitsFor(provider: StageProvider, kind: 'quota' | 'auth'): string {
  if (kind === 'quota') return 'its quota is used up';
  return provider === 'opencode' ? 'its OpenRouter key is missing or was refused' : 'it needs you to sign in again';
}

/**
 * A stage that failed because its provider has no quota left or needs a new login does not fail the job: the provider is
 * paused, the job stays where it is and starts again when the pause is over. True when the error was one of these.
 */
async function pauseOnError(run: Run, job: FactoryJob, err: unknown): Promise<boolean> {
  const { errorKind, provider, resetsAt } = failedRunOf(err);
  if (provider === undefined || (errorKind !== 'quota' && errorKind !== 'auth')) return false;
  const { deps } = run.ctx;
  const message = messageOf(err);
  const end = errorKind === 'quota' ? limitEnd(run.ctx, job.projectId, provider, resetsAt) : undefined;
  const first = startPause(run.ctx, { provider, projectId: job.projectId }, { kind: errorKind, message, ...(end === undefined ? {} : { end }) });
  await commit(run, job, { kind: 'provider-paused', cost: costOf(err), silent: true, data: { provider, reason: errorKind, message } });
  if (first) deps.notify(job.projectId, job, 'paused', `${PROVIDER_NAMES[provider]} is paused: ${waitsFor(provider, errorKind)}. Its jobs wait and start again by themselves.`);
  deps.emit(job.projectId);
  return true;
}

export { clearPause, forgetProviderQuotas, otherProviders, pauseOnError, providerBlocked, providerFields, providerOfStage, readProviderQuotas, restorePauses };
export type { QuotaViews };
