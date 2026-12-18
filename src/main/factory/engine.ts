// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The factory engine: every 30 seconds, and whenever something changes, it moves the jobs of every enabled project one
// step on. Jobs, files and settings live in the store; the agents run through the stage runner; git and GitHub are
// reached through their own modules. Everything is injected, so the tests run it on fakes.
import { RUNNING_STAGES } from '../../common/factory/transitions';
import type { FactoryJobView, FactorySource, FactoryState } from '../../common/factory/types';
import { act, consent, enqueue, openSession, saveSettings, stopAll } from './engine-actions';
import type { EngineCtx } from './engine-core';
import { createCtx, freshPreflight, jobKey, startOfDay } from './engine-core';
import { createTicker, tickAll } from './engine-tick';
import type { EngineDeps, FactoryEngine } from './engine-types';

const TICK_MS = 30_000;

function stateOf(ctx: EngineCtx, projectId: string): FactoryState {
  const { store, now } = ctx.deps;
  const jobs = store.listJobs(projectId);
  const views: FactoryJobView[] = jobs.map((job) => ({ ...job, active: ctx.inflight.has(jobKey(job)) }));
  return {
    projectId,
    settings: store.settings(projectId),
    paused: ctx.paused.has(projectId),
    jobs: views,
    marks: store.marks(projectId),
    quota: ctx.quotas.get(projectId) ?? null,
    running: jobs.filter((job) => RUNNING_STAGES.has(job.stage)).length,
    startedToday: store.startedSince(projectId, startOfDay(now())),
  };
}

function readFile(ctx: EngineCtx, projectId: string, jobId: string, name: string): string | null {
  try {
    return ctx.deps.files.read(projectId, jobId, name);
  } catch {
    return null;
  }
}

function createFactoryEngine(deps: EngineDeps): FactoryEngine {
  const timers = deps.timers ?? { setInterval, clearInterval };
  let timer: ReturnType<typeof setInterval> | undefined;
  const ctx = createCtx(deps);
  const tick = createTicker(() => tickAll(ctx));
  ctx.wake = () => void tick();

  return {
    start() {
      timer ??= timers.setInterval(ctx.wake, TICK_MS);
      ctx.wake();
    },
    stop() {
      if (timer !== undefined) timers.clearInterval(timer);
      timer = undefined;
    },
    tick,
    state: (projectId) => stateOf(ctx, projectId),
    workItems: (projectId: string, source: FactorySource) => deps.sources.list(projectId, source),
    enqueue: (projectId, keys, opts) => enqueue(ctx, projectId, keys, opts),
    act: (projectId, jobId, action) => act(ctx, projectId, jobId, action),
    pause(projectId, on) {
      if (on) ctx.paused.add(projectId);
      else ctx.paused.delete(projectId);
      deps.emit(projectId);
      ctx.wake();
    },
    stopAll: (projectId) => stopAll(ctx, projectId),
    setMark(projectId, key, on) {
      deps.store.setMark(projectId, key, on);
      deps.emit(projectId);
      ctx.wake();
    },
    consent: (projectId, what, typed) => consent(ctx, projectId, what, typed),
    saveSettings: (projectId, patch) => saveSettings(ctx, projectId, patch),
    readFile: (projectId, jobId, name) => readFile(ctx, projectId, jobId, name),
    preflight: (projectId, folder) => freshPreflight(ctx, projectId, folder),
    openSession: (projectId, jobId) => openSession(ctx, projectId, jobId),
    onPlanChanged: () => ctx.wake(),
  };
}

export type { EngineDeps, FactoryEngine } from './engine-types';
export { createFactoryEngine };
