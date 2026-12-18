// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// One tick of the engine, per project: check the merged pull requests, let the autopilot queue work, then start the
// step of every job that holds a slot and move queued jobs into the free ones. A step runs on its own (one in flight per
// job); when it ends it asks for another tick, so a job goes from stage to stage without waiting for the clock.
import { afterError, canMove, RUNNING_STAGES } from '../../common/factory/transitions';
import type { FactoryJob, FactorySettings, FactoryStage, QuotaView } from '../../common/factory/types';
import { autopilot } from './autopilot';
import { buildStep, gateStep } from './engine-build';
import type { EngineCtx, Run } from './engine-core';
import {
  Abandoned,
  accepted,
  apply,
  commit,
  guard,
  jobKey,
  messageOf,
  moveTo,
  needsHuman,
  startOfDay,
} from './engine-core';
import { mergingStep, reconcile, sweepStacked } from './engine-finish';
import { approveStep, intakeStep, reviewStep, specStep } from './engine-steps';

type Step = (run: Run, job: FactoryJob) => Promise<void>;

const STEPS = {
  intake: intakeStep,
  spec: specStep,
  build: buildStep,
  gate: gateStep,
  review: reviewStep,
  approve: approveStep,
  merging: mergingStep,
} satisfies Record<string, Step>;

/** The stages that spend the user's quota: the gate and the merge run without it. */
const AGENT_STAGES: ReadonlySet<FactoryStage> = new Set<FactoryStage>(['intake', 'spec', 'build', 'review', 'approve']);

/** What is left to start: slots, jobs of the day. */
interface Slots {
  free: number;
  started: number;
  dailyJobs: number;
  paused: boolean;
}

/** The dollars a failed run still cost, when the error says. */
function costOf(err: unknown): number {
  const cost = (err as { costUsd?: unknown } | null)?.costUsd;
  return typeof cost === 'number' ? cost : 0;
}

/** A stage that failed to run: the job waits for a person, who can retry it. */
async function failStep(run: Run, job: FactoryJob, err: unknown): Promise<void> {
  if (err instanceof Abandoned) return;
  const message = messageOf(err);
  await commit(run, job, {
    kind: 'error',
    t: accepted(afterError(job, message)),
    patch: { error: message },
    cost: costOf(err),
    data: { message },
  });
}

async function runStep(run: Run, job: FactoryJob): Promise<void> {
  await guard(run.ctx, `${job.stage} of ${job.id}`, async () => {
    try {
      await STEPS[job.stage as keyof typeof STEPS](run, job);
    } catch (err) {
      await failStep(run, job, err);
    }
  });
}

function startStep(ctx: EngineCtx, job: FactoryJob): void {
  if (ctx.closed) return;
  const key = jobKey(job);
  const run: Run = { ctx, key, epoch: ctx.epochs.get(key) ?? 0 };
  ctx.inflight.set(
    key,
    runStep(run, job).finally(() => {
      ctx.inflight.delete(key);
      ctx.kills.delete(key);
      ctx.wake();
    }),
  );
}

/** Starts the step of the jobs in a running stage that have none; they hold the slots, the oldest first. */
function startSteps(ctx: EngineCtx, projectId: string, settings: FactorySettings, quota: QuotaView): void {
  const holding = ctx.deps.store.listJobs(projectId).filter((job) => RUNNING_STAGES.has(job.stage));
  for (const job of holding.slice(0, settings.concurrency)) {
    const waitsForQuota = quota.pausedBy !== null && AGENT_STAGES.has(job.stage);
    if (!ctx.inflight.has(jobKey(job)) && !waitsForQuota) startStep(ctx, job);
  }
}

/** A job that waits for its parent: it goes on when the parent has a pull request, and to a person when it ended. */
function moveWaiting(ctx: EngineCtx, job: FactoryJob, slots: Slots): boolean {
  const parent = ctx.deps.store.getJob(job.projectId, job.parentJobId as string);
  if (parent === null) return false;
  if (parent.stage === 'rejected' || parent.stage === 'stopped') {
    const question = `The job this one waited for was ${parent.stage}: ${parent.item.title}.`;
    apply(ctx, job, { kind: 'dependency', t: needsHuman(job, 'dependency', question) });
    return true;
  }
  const resume = job.resumeStage as FactoryStage;
  const ready = parent.stage === 'pr-ready' || parent.stage === 'merged';
  if (!ready || slots.free <= 0 || !canMove('queued', resume)) return false;
  apply(ctx, job, { kind: 'start', t: moveTo(job, resume) });
  slots.free -= 1;
  return true;
}

/** A new job starts when a slot is free, the daily cap and the quota allow it. */
function moveNew(ctx: EngineCtx, job: FactoryJob, slots: Slots): boolean {
  if (slots.free <= 0 || slots.started >= slots.dailyJobs || slots.paused) return false;
  apply(ctx, job, { kind: 'start', t: moveTo(job, 'intake'), patch: { startedAt: ctx.deps.now().toISOString() } });
  slots.free -= 1;
  slots.started += 1;
  return true;
}

/** Jobs that left the queue today: the day's cap counts them, whoever queued them. */
function startedCount(jobs: FactoryJob[], now: Date): number {
  const since = startOfDay(now);
  return jobs.filter((job) => job.startedAt !== undefined && job.startedAt >= since).length;
}

/** Queued jobs, oldest first, move into the free slots. */
function advanceQueue(ctx: EngineCtx, projectId: string, settings: FactorySettings, quota: QuotaView): void {
  const jobs = ctx.deps.store.listJobs(projectId);
  const slots: Slots = {
    free: settings.concurrency - jobs.filter((job) => RUNNING_STAGES.has(job.stage)).length,
    started: startedCount(jobs, ctx.deps.now()),
    dailyJobs: settings.dailyJobs,
    paused: quota.pausedBy !== null,
  };
  let moved = false;
  for (const job of jobs.filter((queued) => queued.stage === 'queued')) {
    const waiting = job.resumeStage !== undefined && job.parentJobId !== undefined;
    if (waiting ? moveWaiting(ctx, job, slots) : moveNew(ctx, job, slots)) moved = true;
  }
  if (moved) ctx.wake();
}

async function tickProject(ctx: EngineCtx, projectId: string): Promise<void> {
  const { store } = ctx.deps;
  if (!store.settings(projectId).enabled || ctx.closed) return;
  await reconcile(ctx, projectId);
  await sweepStacked(ctx, projectId);
  // Read again: the user may have paused while the pull requests were being looked at.
  const settings = store.settings(projectId);
  if (settings.paused === true) return;
  await autopilot(ctx, projectId, settings);
  const quota = await ctx.deps.quota.check(projectId);
  ctx.quotas.set(projectId, quota);
  startSteps(ctx, projectId, settings, quota);
  advanceQueue(ctx, projectId, settings, quota);
}

/** The work of one tick, over every project; a project that fails does not stop the others. */
async function tickAll(ctx: EngineCtx): Promise<void> {
  await guard(ctx, 'tick', async () => {
    for (const projectId of ctx.deps.projectIds()) {
      await guard(ctx, `project ${projectId}`, () => tickProject(ctx, projectId));
    }
  });
}

/** A tick that never overlaps itself: one requested while another runs makes that one run once more. */
function createTicker(once: () => Promise<void>): () => Promise<void> {
  const state: { running: Promise<void> | null; again: boolean } = { running: null, again: false };
  const asked = (): boolean => state.again;
  const loop = async (): Promise<void> => {
    try {
      do {
        state.again = false;
        await once();
      } while (asked());
    } finally {
      // Cleared where the loop ends, so a tick requested after its last check starts a new run.
      state.running = null;
    }
  };
  return () => {
    if (state.running !== null) {
      state.again = true;
      return state.running;
    }
    state.running = loop();
    return state.running;
  };
}

export { createTicker, tickAll };
