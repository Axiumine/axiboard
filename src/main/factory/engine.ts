// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The factory engine: every 30 seconds, and whenever something changes, it moves the jobs of every enabled project one
// step on. Jobs, files and settings live in the store; the agents run through the stage runner; git and GitHub are
// reached through their own modules. Everything is injected, so the tests run it on fakes.
import { RUNNING_STAGES } from '../../common/factory/transitions';
import type { FactoryJobView, FactorySource, FactoryState } from '../../common/factory/types';
import { ask } from './ask';
import { act, enqueue, haltAll, openSession, setPaused, stopAll } from './engine-actions';
import { dayLeft, spentToday } from './engine-budget';
import type { EngineCtx } from './engine-core';
import { createCtx, freshPreflight, guard, jobKey, startOfDay } from './engine-core';
import { folderViews } from './engine-folders';
import { providerFields } from './engine-provider';
import { sweepQueued } from './engine-queued';
import { buildReport, mergedCount } from './engine-report';
import { secondOpinion } from './engine-opinion';
import { recordRuns } from './engine-runs';
import { setAutonomy } from './engine-autonomy';
import { consent, offerOpencode, providerConsent, revoke, saveSettings, seen, trustBot } from './engine-settings';
import { createTicker, tickAll } from './engine-tick';
import type { EngineDeps, FactoryEngine } from './engine-types';

const TICK_MS = 30_000;

/** Why no new stage starts, apart from a pause and the quotas: the day's dollars are spent, or the machine is busy; and what was spent of the day's cap. */
function waitingFor(ctx: EngineCtx, projectId: string): Pick<FactoryState, 'waitingFor' | 'spentToday'> {
  const capped = dayLeft(ctx.deps, projectId) !== Infinity;
  const spent = capped ? { spentToday: spentToday(ctx.deps, projectId) } : {};
  if (dayLeft(ctx.deps, projectId) <= 0) return { ...spent, waitingFor: 'budget' };
  return ctx.rooms.get(projectId)?.waiting === true ? { ...spent, waitingFor: 'resources' } : spent;
}

function stateOf(ctx: EngineCtx, projectId: string): FactoryState {
  const { store, now } = ctx.deps;
  const jobs = store.listJobs(projectId);
  const settings = store.settings(projectId);
  const report = buildReport(ctx.deps, settings, jobs);
  const views: FactoryJobView[] = jobs.map((job) => ({ ...job, active: ctx.inflight.has(jobKey(job)) }));
  const room = ctx.rooms.get(projectId);
  return {
    projectId,
    settings,
    paused: settings.paused === true,
    jobs: views,
    marks: store.marks(projectId),
    quota: ctx.quotas.get(projectId) ?? null,
    running: jobs.filter((job) => RUNNING_STAGES.has(job.stage)).length,
    startedToday: store.startedSince(projectId, startOfDay(now())),
    mergedCount: mergedCount(jobs),
    ...providerFields(ctx, projectId),
    ...waitingFor(ctx, projectId),
    ...(room?.resources === undefined ? {} : { resources: room.resources }),
    defaultFolder: ctx.deps.defaultFolder(projectId),
    folders: folderViews(ctx, projectId),
    ...(report === null ? {} : { report }),
  };
}

function readFile(ctx: EngineCtx, projectId: string, jobId: string, name: string): string | null {
  try {
    return ctx.deps.files.read(projectId, jobId, name);
  } catch {
    return null;
  }
}

/** What a person just took back leaves the merge queue at once rather than at the next tick: it may land meanwhile. */
function withdrawing<T>(ctx: EngineCtx, projectId: string, done: T): T {
  void guard(ctx, 'withdraw from the merge queue', () => sweepQueued(ctx, projectId));
  return done;
}

function stopEverything(ctx: EngineCtx, projectId: string): void {
  stopAll(ctx, projectId);
  withdrawing(ctx, projectId, null);
}

function createFactoryEngine(deps: EngineDeps): FactoryEngine {
  const timers = deps.timers ?? { setInterval, clearInterval };
  let timer: ReturnType<typeof setInterval> | undefined;
  const ctx = createCtx(deps);
  // Every stage that ends writes who ran it on the job.
  recordRuns(ctx);
  const tick = createTicker(() => tickAll(ctx));
  ctx.wake = () => void tick();
  ctx.settle = secondOpinion;

  return {
    start() {
      ctx.closed = false;
      timer ??= timers.setInterval(ctx.wake, TICK_MS);
      ctx.wake();
    },
    /** The app quits: nothing keeps running, and the jobs keep their stage, so the next start goes on with them. */
    stop() {
      if (timer !== undefined) timers.clearInterval(timer);
      timer = undefined;
      ctx.closed = true;
      haltAll(ctx);
    },
    tick,
    state: (projectId) => stateOf(ctx, projectId),
    workItems: (projectId: string, source: FactorySource) => deps.sources.list(projectId, source),
    enqueue: (projectId, keys, opts) => enqueue(ctx, projectId, keys, opts),
    act: (projectId, jobId, action) => withdrawing(ctx, projectId, act(ctx, projectId, jobId, action)),
    pause: (projectId, on) => setPaused(ctx, projectId, on),
    stopAll: (projectId) => stopEverything(ctx, projectId),
    setMark(projectId, key, on) {
      deps.store.setMark(projectId, key, on);
      deps.emit(projectId);
      ctx.wake();
    },
    consent: (projectId, what, typed) => consent(ctx, projectId, what, typed),
    revoke: (projectId, what) => withdrawing(ctx, projectId, revoke(ctx, projectId, what)),
    providerConsent: (projectId, provider, on) => providerConsent(ctx, projectId, provider, on),
    offerOpencode: (projectId, on) => offerOpencode(ctx, projectId, on),
    setAutonomy: (projectId, to, opts) => withdrawing(ctx, projectId, setAutonomy(ctx, projectId, to, opts)),
    trustBot: (projectId, login) => trustBot(ctx, projectId, login),
    seen: (projectId) => seen(ctx, projectId),
    ask: (projectId, text) => ask(ctx, projectId, text),
    saveSettings: (projectId, patch) => withdrawing(ctx, projectId, saveSettings(ctx, projectId, patch)),
    readFile: (projectId, jobId, name) => readFile(ctx, projectId, jobId, name),
    preflight: (projectId, folder) => freshPreflight(ctx, projectId, folder),
    openSession: (projectId, jobId) => openSession(ctx, projectId, jobId),
    onPlanChanged: () => ctx.wake(),
  };
}

export type { FactoryEngine } from './engine-types';
export { createFactoryEngine };
