// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// One tick of the engine, per project: check the merged pull requests, let the autopilot queue work, then start the
// step of every job that holds a slot and move queued jobs into the free ones. A step runs on its own (one in flight per
// job); when it ends it asks for another tick, so a job goes from stage to stage without waiting for the clock.
import { resourceLimits } from '../../common/factory/settings';
import { afterError, canMove, RUNNING_STAGES } from '../../common/factory/transitions';
import type { FactoryJob, FactorySettings, FactoryStage } from '../../common/factory/types';
import { autopilot } from './autopilot';
import { releaseBases } from './engine-base';
import { inTrial, reopen } from './engine-breaker';
import { capQuestion, dayLeft, jobLeft } from './engine-budget';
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
  tellRunning,
} from './engine-core';
import { nobodyFor, sparesToRead } from './engine-fallback';
import { reconcile, sweepStacked } from './engine-finish';
import { checksLookedAt, mergingStep } from './engine-merge';
import { findWork } from './engine-finds';
import { lookForLessons } from './engine-lessons';
import { assumeAnswers } from './engine-questions';
import { queueLookedAt } from './engine-queue';
import { queuedStep, sweepQueued } from './engine-queued';
import { readReplies, repliesDue } from './engine-replies';
import { forgetProviderQuotas, otherProviders, pauseOnError, readProviderQuotas, restorePauses } from './engine-provider';
import type { QuotaViews } from './engine-provider';
import { approveStep, intakeStep, reviewStep, specStep } from './engine-steps';
import type { MachineReading } from './engine-types';
import { waitVerdict } from './engine-wait';
import { watchBases } from './engine-watch';
import { costOf } from './stage-run';

type Step = (run: Run, job: FactoryJob) => Promise<void>;

const STEPS = {
  intake: intakeStep,
  spec: specStep,
  build: buildStep,
  gate: gateStep,
  review: reviewStep,
  approve: approveStep,
  // A job whose commit is in the merge queue waits for it there.
  merging: (run, job) => (job.recovery?.queued === undefined || job.recovery.queued.left === true ? mergingStep(run, job) : queuedStep(run, job)),
} satisfies Record<string, Step>;
const isStep = (stage: string): stage is keyof typeof STEPS => Object.hasOwn(STEPS, stage);

/** The stages that spend the user's quota: the gate and the merge run without it. */
const AGENT_STAGES: ReadonlySet<FactoryStage> = new Set<FactoryStage>(['intake', 'spec', 'build', 'review', 'approve']);

/** What one tick of a project goes by: the quotas, whether the machine is busy, and whether that held a stage back. */
interface Gates {
  quota: QuotaViews;
  busy: boolean;
  held: boolean;
}

/** What is left to start: slots, jobs of the day. */
interface Slots {
  free: number;
  started: number;
  dailyJobs: number;
  paused: boolean;
}

/** A stage that failed to run: the job waits for a person, who can retry it. */
async function failStep(run: Run, job: FactoryJob, err: unknown): Promise<void> {
  if (err instanceof Abandoned) return;
  // A provider that has no quota left or needs a new login is paused: the job waits for it, and fails nothing.
  if (await pauseOnError(run, job, err)) return;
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
      // Every running stage has its step (RUNNING_STAGES).
      if (isStep(job.stage)) await STEPS[job.stage](run, job);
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
      tellRunning(ctx);
      // A job's `active` is whether a step is in flight: the tab and the phone read it again, or a stopped job stays "Active".
      ctx.deps.emit(job.projectId);
      ctx.wake();
    }),
  );
  tellRunning(ctx);
}

/** Whether a merge is under way: its step runs, or it waits for the checks of its pull request. */
const mergeUnderWay = (ctx: EngineCtx, other: FactoryJob, job: FactoryJob): boolean =>
  other.waitsFor !== 'queue' && (ctx.inflight.has(jobKey(other)) || (other.waitsFor === 'checks' && job.waitsFor !== 'checks'));

/** Whether another job of the project is merging now into the same base branch of the same folder: merges go one at a time, each on top of the one before. Jobs in the merge queue do not count: it takes several at once. */
function mergeBusy(ctx: EngineCtx, holding: readonly FactoryJob[], job: FactoryJob): boolean {
  return (
    job.stage === 'merging' &&
    job.waitsFor !== 'queue' &&
    holding.some((other) => other.id !== job.id && other.stage === 'merging' && other.folder === job.folder && other.baseBranch === job.baseBranch && mergeUnderWay(ctx, other, job))
  );
}

/** Whether something other than a slot holds a job in a running stage back now: its own step, the quota, another merge, or checks on GitHub that were just looked at. */
function heldNow(ctx: EngineCtx, holding: readonly FactoryJob[], job: FactoryJob, gates: Gates): boolean {
  if (ctx.inflight.has(jobKey(job)) || mergeBusy(ctx, holding, job) || checksLookedAt(ctx, job) || queueLookedAt(ctx, job)) return true;
  return AGENT_STAGES.has(job.stage) && (dayLeft(ctx.deps, job.projectId) <= 0 || nobodyFor(ctx, gates.quota, job.projectId, job.stage));
}

/** Stops a job that spent its cap before its next stage: a person says whether it goes on. */
function stoppedByCap(ctx: EngineCtx, job: FactoryJob): boolean {
  if (!AGENT_STAGES.has(job.stage) || jobLeft(ctx.deps, job) > 0) return false;
  apply(ctx, job, { kind: 'cap', t: accepted(afterError(job, capQuestion(ctx.deps, job))) });
  return true;
}

/**
 * Starts the step of the jobs in a running stage that have none, the oldest first, while fewer steps than the project's
 * concurrency run. A slot is taken when a step starts, not by a job's place in the list: a job a person moved into a
 * running stage (a retry, feedback) waits for the step in flight to end.
 */
function startSteps(ctx: EngineCtx, projectId: string, settings: FactorySettings, gates: Gates): void {
  const holding = ctx.deps.store.listJobs(projectId).filter((job) => RUNNING_STAGES.has(job.stage));
  let running = holding.filter((job) => ctx.inflight.has(jobKey(job))).length;
  // The machine is one: a stage that runs for another project counts for "the first stage always starts" too.
  const elsewhere = ctx.inflight.size - running;
  for (const job of holding) {
    if (running >= settings.concurrency) return;
    if (heldNow(ctx, holding, job, gates) || stoppedByCap(ctx, job)) continue;
    // The first stage always starts (a busy machine must not stop the factory for good); the next ones wait for room.
    if (running + elsewhere > 0 && gates.busy) {
      gates.held = true;
      return;
    }
    startStep(ctx, job);
    running += 1;
  }
}

/** A job that waits for other jobs (its parents, jobs on the same paths): it goes on when they allow it, and to a person when a parent ended. */
function moveWaiting(ctx: EngineCtx, job: FactoryJob, slots: Slots): boolean {
  // The base branch fails its checks: engine-base.ts says when it moved.
  if (job.waitsFor === 'base') return false;
  const verdict = waitVerdict(ctx, job);
  if (verdict.kind === 'dependency') {
    const question = `The job this one waited for was ${verdict.parent.stage}: ${verdict.parent.item.title}.`;
    apply(ctx, job, { kind: 'dependency', t: needsHuman(job, 'dependency', question) });
    return true;
  }
  const resume = job.resumeStage;
  if (verdict.kind === 'wait' || slots.free <= 0 || resume === undefined || !canMove('queued', resume)) return false;
  apply(ctx, job, { kind: 'start', t: moveTo(job, resume), patch: verdict.patch });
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
function advanceQueue(ctx: EngineCtx, projectId: string, settings: FactorySettings, gates: Gates): void {
  const jobs = ctx.deps.store.listJobs(projectId);
  const queued = jobs.filter((job) => job.stage === 'queued');
  // A merge that waits, for its checks, in the merge queue or for the merge before it, takes no slot from other work.
  const slots: Slots = {
    free: settings.concurrency - jobs.filter((job) => RUNNING_STAGES.has(job.stage) && job.waitsFor !== 'checks' && job.waitsFor !== 'queue' && !mergeBusy(ctx, jobs, job)).length,
    started: startedCount(jobs, ctx.deps.now()),
    dailyJobs: settings.dailyJobs,
    paused: dayLeft(ctx.deps, projectId) <= 0 || nobodyFor(ctx, gates.quota, projectId, 'intake'),
  };
  // A busy machine takes no new stage beside a running one: the jobs wait in the queue (the first one always moves).
  if (gates.busy && ctx.inflight.size > 0) {
    gates.held ||= slots.free > 0 && queued.length > 0;
    slots.free = 0;
  }
  let moved = false;
  for (const job of queued) {
    const waiting = job.resumeStage !== undefined;
    if (waiting ? moveWaiting(ctx, job, slots) : moveNew(ctx, job, slots)) moved = true;
  }
  if (moved) ctx.wake();
}

/** The computer as it is now; none when the engine is not given a reading, or the reading fails. */
function readMachine(ctx: EngineCtx): MachineReading | undefined {
  const { machine, log } = ctx.deps;
  try {
    return machine?.();
  } catch (err) {
    log(`factory: machine: ${messageOf(err)}`);
    return undefined;
  }
}

/** Whether the machine has no room for another stage: the load over the cores, or the free memory, past the project's limits. */
function isBusy(machine: MachineReading | undefined, settings: FactorySettings): boolean {
  if (machine === undefined) return false;
  const limits = resourceLimits(settings);
  return machine.load / Math.max(1, machine.cpus) > limits.maxLoadPerCpu || machine.freeMb < limits.minFreeMemoryMb;
}

/** A project that is off or paused keeps nothing of the machine, and its merges that wait for checks no longer keep the computer awake. */
function rest(ctx: EngineCtx, projectId: string): void {
  ctx.rooms.delete(projectId);
  for (const key of ctx.awaiting) if (key.startsWith(`${projectId}\0`)) ctx.awaiting.delete(key);
  tellRunning(ctx);
}

/** Keeps what the tick read of the machine; the tab shows that the factory waits for it, so it hears when that starts and when it ends. */
function noteRoom(ctx: EngineCtx, projectId: string, gates: Gates, machine: MachineReading | undefined): void {
  const waited = ctx.rooms.get(projectId)?.waiting === true;
  ctx.rooms.set(projectId, { waiting: gates.held, ...(machine === undefined ? {} : { resources: machine }) });
  if (waited !== gates.held) ctx.deps.emit(projectId);
}

async function tickProject(ctx: EngineCtx, projectId: string): Promise<void> {
  const { store } = ctx.deps;
  // Before anything else: what a stopped job or a paused project left in the merge queue must not land.
  if (!ctx.closed) await sweepQueued(ctx, projectId);
  if (!store.settings(projectId).enabled || ctx.closed) {
    rest(ctx, projectId);
    return;
  }
  await reconcile(ctx, projectId);
  await watchBases(ctx, projectId);
  const asked = repliesDue(ctx, projectId);
  if (asked.length > 0) await readReplies(ctx, asked);
  await sweepStacked(ctx, projectId);
  reopen(ctx.deps, projectId);
  // Read again: the user may have paused while the pull requests were being looked at.
  const settings = store.settings(projectId);
  if (settings.paused === true) {
    rest(ctx, projectId);
    return;
  }
  assumeAnswers(ctx, projectId);
  await findWork(ctx, projectId);
  await autopilot(ctx, projectId, settings);
  const claude = await ctx.deps.quota.check(projectId);
  ctx.quotas.set(projectId, claude);
  const used = [...new Set([...otherProviders(settings), ...sparesToRead(ctx, projectId, claude)])];
  const quota: QuotaViews = { claude, others: used.length === 0 ? forgetProviderQuotas(ctx, projectId) : await readProviderQuotas(ctx, projectId, used) };
  // Read again: the reads above took time, and a person may have paused, stopped everything or lowered the autonomy meanwhile.
  const live = store.settings(projectId);
  if (!live.enabled || live.paused === true) {
    rest(ctx, projectId);
    return;
  }
  const machine = readMachine(ctx);
  const gates: Gates = { quota, busy: isBusy(machine, live), held: false };
  lookForLessons(ctx, projectId);
  await releaseBases(ctx, projectId);
  const paced = inTrial(live) ? { ...live, concurrency: 1 } : live;
  startSteps(ctx, projectId, paced, gates);
  advanceQueue(ctx, projectId, paced, gates);
  noteRoom(ctx, projectId, gates, machine);
}

/** The work of one tick, over every project; a project that fails does not stop the others. */
async function tickAll(ctx: EngineCtx): Promise<void> {
  await guard(ctx, 'tick', async () => {
    restorePauses(ctx);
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
