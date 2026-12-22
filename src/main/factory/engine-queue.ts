// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A job of a repository whose project has the merge queue on lands through the queue instead of being merged by the engine:
// its commit is sent once, with `factory` as its sender and the job as its reference. What is kept on the job
// (`recovery.queued`) is written before the commit is sent, so that a restart never sends it twice, and a job that no
// longer waits for the queue takes its commit back. The wait itself is engine-queued.ts.
import type { FactoryJob, JobRecovery } from '../../common/factory/types';
import { FACTORY_SENDER, QueueError } from '../merge-queue/engine';
import type { FactoryQueue, FactoryQueueState, QueueEntry, Submission } from '../merge-queue/engine';
import type { Change, EngineCtx, Run } from './engine-core';
import { apply, commit, currentJob, guard, jobKey, messageOf, tellRunning, treeOf } from './engine-core';
import { alive } from './engine-guard';
import { recovered } from './engine-rounds';

/** How often the queue is looked at for a job that waits in it: the end of a step asks for another tick at once. */
const LOOK_MS = 15_000;

type Sent = NonNullable<JobRecovery['queued']>;

const referenceOf = (job: FactoryJob): string => `axiboard://factory/${job.projectId}/${job.id}`;

/** The queue the job lands through, or null: the engine then merges as it always does. */
async function queueOf(ctx: EngineCtx, job: FactoryJob): Promise<FactoryQueueState | null> {
  return (await ctx.deps.queue?.of(job.projectId, job.folder)) ?? null;
}

/** The queue's engine, for a job that has something to do with it. */
function engineOf(ctx: EngineCtx): FactoryQueue['engine'] {
  const { queue } = ctx.deps;
  if (queue === undefined) throw new Error('The merge queue is not available.');
  return queue.engine;
}

/** The queue's submit refused a commit that merges cleanly here: a person looks. */
const unseenConflict = (job: FactoryJob): string => `The merge queue found a conflict that merging ${job.baseBranch} into the branch does not show.`;

/** Why the queue cannot land this job as a merge of its pull request would, or null. */
function queueRefusal(job: FactoryJob, { target, strategy }: FactoryQueueState): string | null {
  if (target !== job.baseBranch) {
    return `The merge queue of this repository lands on ${target ?? 'another branch'}, not on ${job.baseBranch}, so the engine leaves the merge to you.`;
  }
  if (strategy !== 'merge') {
    return 'The merge queue of this repository copies commits (cherry-pick), which would leave the pull request open, so the engine leaves the merge to you.';
  }
  return null;
}

/** The entry of what the job sent: by its id, or, when the engine never heard it, by the job and the commit. */
function sentEntry(entries: QueueEntry[], job: FactoryJob, sent: Sent): QueueEntry | undefined {
  if (sent.entry !== undefined) return entries.find((entry) => entry.id === sent.entry);
  const reference = referenceOf(job);
  return entries.find((entry) => entry.submittedBy === FACTORY_SENDER && entry.session === reference && entry.commit === sent.commit && entry.reason !== 'cancelled');
}

/** The job as one that waits in the queue for what it sent. */
function waitingFor(ctx: EngineCtx, job: FactoryJob, sent: Sent): Change {
  const { recovery } = recovered(ctx, job, { queued: sent });
  // A later wait for checks counts its own time.
  delete recovery.awaiting;
  return { kind: 'queue', patch: { waitsFor: 'queue', recovery }, data: { commit: sent.commit, ...(sent.entry === undefined ? {} : { entry: sent.entry }) }, silent: true };
}

/** The job no longer has anything in the queue. */
function forgotten(ctx: EngineCtx, job: FactoryJob): Change {
  const recovery = { ...currentJob(ctx, job).recovery };
  delete recovery.queued;
  ctx.awaiting.delete(jobKey(job));
  return { kind: 'queue', patch: { recovery }, drop: ['waitsFor'], data: { waits: false }, silent: true };
}

const lookKey = (key: string): string => `queue\0${key}`;

/** The job was looked at just now and still waits: the computer stays awake for it. */
function keepWaiting(run: Run): { waits: true } {
  const { ctx } = run;
  ctx.reconciled.set(lookKey(run.key), ctx.deps.now().getTime());
  ctx.awaiting.add(run.key);
  tellRunning(ctx);
  return { waits: true };
}

/** Whether a job that waits in the queue was looked at a moment ago. */
function queueLookedAt(ctx: EngineCtx, job: FactoryJob): boolean {
  return job.waitsFor === 'queue' && ctx.deps.now().getTime() - (ctx.reconciled.get(lookKey(jobKey(job))) ?? 0) < LOOK_MS;
}

/** Sends the commit, or null when it conflicts with the target: the branch takes the base in again. */
async function submitted(ctx: EngineCtx, job: FactoryJob): Promise<Submission | null> {
  try {
    return await engineOf(ctx).submit(treeOf(job), { session: referenceOf(job), owner: FACTORY_SENDER });
  } catch (err) {
    if (err instanceof QueueError && err.code === 'preflight-conflict') return null;
    throw err;
  }
}

/** The commit of the job goes to the queue, once: one that is there already is taken up again. Null: it conflicts there. */
async function sendToQueue(run: Run, job: FactoryJob, sent: Omit<Sent, 'entry'>): Promise<{ waits: true } | null> {
  const { ctx } = run;
  await commit(run, job, waitingFor(ctx, job, sent));
  const found = sentEntry((await engineOf(ctx).status(job.folder)).entries, job, sent);
  alive(run);
  const entry = found ?? (await submitted(ctx, job));
  if (entry === null) {
    await commit(run, job, forgotten(ctx, job));
    return null;
  }
  await commit(run, job, waitingFor(ctx, job, { ...sent, entry: entry.id }));
  return keepWaiting(run);
}

/** Cancels an entry; one the queue no longer lists, or one it rejected, cannot land by itself either. */
async function cancelEntry(engine: FactoryQueue['engine'], folder: string, id: string): Promise<'withdrawn' | 'landed'> {
  try {
    await engine.cancel(folder, id);
  } catch (err) {
    const entry = (await engine.status(folder)).entries.find((one) => one.id === id);
    if (entry?.state === 'landed') return 'landed';
    if (entry !== undefined && entry.state !== 'rejected') throw err;
  }
  return 'withdrawn';
}

/** Takes what the job sent out of the queue: `held` when the queue does not let it go now, `landed` when it is too late. */
async function withdraw(ctx: EngineCtx, job: FactoryJob, sent: Sent): Promise<'withdrawn' | 'landed' | 'held'> {
  try {
    const engine = engineOf(ctx);
    const id = sent.entry ?? sentEntry((await engine.status(job.folder)).entries, job, sent)?.id;
    return id === undefined ? 'withdrawn' : await cancelEntry(engine, job.folder, id);
  } catch (err) {
    ctx.deps.log(`factory: ${job.id}: the merge queue did not let its commit go: ${messageOf(err)}`);
    return 'held';
  }
}

/**
 * Takes back the commits of the jobs that no longer wait for them: stopped, rejected or sent elsewhere, or of a project
 * whose factory is off or paused. A commit that cannot be taken back now is tried again at the next tick.
 */
async function sweepQueued(ctx: EngineCtx, projectId: string): Promise<void> {
  const { store } = ctx.deps;
  if (ctx.deps.queue === undefined) return;
  const { enabled, paused } = store.settings(projectId);
  const held = !enabled || paused === true;
  for (const job of store.listJobs(projectId)) {
    const sent = job.recovery?.queued;
    // A step that runs may be sending right now.
    if (sent === undefined || (job.stage === 'merging' && !held) || ctx.inflight.has(jobKey(job))) continue;
    await guard(ctx, `withdraw ${job.id} from the merge queue`, async () => {
      const outcome = await withdraw(ctx, job, sent);
      // One that landed in a job still at the merge ends it at its next step (engine-queued.ts).
      if (outcome === 'withdrawn' || (outcome === 'landed' && job.stage !== 'merging')) apply(ctx, job, forgotten(ctx, job));
    });
  }
}

export type { Sent };
export { engineOf, forgotten, keepWaiting, queueLookedAt, queueOf, queueRefusal, sendToQueue, sentEntry, sweepQueued, unseenConflict, waitingFor, withdraw };
