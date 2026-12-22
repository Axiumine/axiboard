// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The merge step of a job whose commit is in the merge queue (engine-queue.ts). Landed, the job goes on as after a merge of
// its own. Rejected, the builder gets the reason as for a check that fails, while it has a round. Withdrawn, or a queue
// that is off or gave up: the commit is taken back and a person is asked. The job's consent and level still count here.
// What no job waits for any more is taken back by `sweepQueued`, at each tick and as soon as a person acts.
import { FINAL_STAGES } from '../../common/factory/transitions';
import type { FactoryJob } from '../../common/factory/types';
import type { FactoryQueueState, QueueEntry } from '../merge-queue/engine';
import { reasonText } from '../merge-queue/outcome-text';
import { LEVEL_LOWERED, mergeNote } from './engine-cap';
import type { EngineCtx, Run } from './engine-core';
import { apply, commit, currentJob, guard, jobKey, needsHuman, rejectClosed } from './engine-core';
import { finishMerged } from './engine-finish';
import { leaveToPerson, notMerged, syncUntilStable } from './engine-merge';
import { endOf, engineOf, forgotten, keepWaiting, queueOf, sentEntry, setAside, unseenConflict, waitingFor, withdraw } from './engine-queue';
import type { Sent } from './engine-queue';
import { watchMerge } from './engine-watch';

/** What one look at the queue works with. */
interface Look {
  run: Run;
  job: FactoryJob;
  sent: Sent;
}

/** The job goes on as after a merge made alone; the checks of the landed commit are watched like those of a merge. */
async function landed({ run, job, sent }: Look, landedCommit: string | null): Promise<void> {
  // The queue's commit may hold other entries too: the notice names none to revert.
  await finishMerged(run.ctx, job, { commit: null, tests: sent.tests });
  watchMerge(run.ctx, job, landedCommit);
}

/** Takes the commit back and leaves the job to a person; while the queue does not let it go, the job goes on waiting. */
async function takeBack(look: Look, then: () => Promise<void>): Promise<void> {
  const { run, job, sent } = look;
  const outcome = await withdraw(run.ctx, job, sent);
  if (typeof outcome === 'object') return landed(look, outcome.landed);
  if (outcome === 'held') {
    keepWaiting(run);
    return;
  }
  await commit(run, job, forgotten(run.ctx, job));
  await then();
}

const askPerson = ({ run, job }: Look, question: string): Promise<unknown> =>
  // `queue` in the data: no second opinion sends the builder again (engine-opinion.ts).
  commit(run, job, { kind: 'merging', t: needsHuman(job, 'merge', question), data: { queue: true } });

/** Why the job may no longer merge alone, as at the merge; null while it may. */
async function heldBack({ run, job }: Look): Promise<string | null> {
  return currentJob(run.ctx, job).level !== 'merge' ? LEVEL_LOWERED : mergeNote(run.ctx, job, 'cached');
}

/** An entry the queue no longer lists: its events say whether it landed. */
async function gone(look: Look): Promise<void> {
  const { run, job, sent } = look;
  // Never sent (the app closed in between): the merge step starts again, and sends it.
  if (sent.entry === undefined) {
    await commit(run, job, forgotten(run.ctx, job));
    return;
  }
  const last = await endOf(engineOf(run.ctx), job.folder, sent.entry);
  if (last?.kind === 'landed') return landed(look, last.commit);
  await commit(run, job, forgotten(run.ctx, job));
  await askPerson(look, 'The commit of this job was withdrawn from the merge queue.');
}

/** The checks of the queue failed: their output goes to a file of the job, and the builder is asked to put it right. */
async function failedCheck(look: Look, entry: QueueEntry): Promise<void> {
  const { run, job } = look;
  const card = (await engineOf(run.ctx).failures(job.folder, { entryId: entry.id })).at(0);
  const file = `round-${job.round}/queue-checks.log`;
  run.ctx.deps.files.write(job.projectId, job.id, file, `${card?.summary ?? entry.summary ?? ''}\n${card?.log ?? ''}\n`);
  const error = `The merge queue rejected the commit: ${reasonText(entry.reason)}.`;
  const mend = { summary: error, findings: [{ where: `${file} in the job folder`, problem: 'The check of the merge queue fails on this change, on top of the base branch.', fix: 'Read the log and make the branch pass that check.' }] };
  return takeBack(look, () => notMerged(run, job, { error, mend }));
}

/** The queue could not put the commit on the target: the branch takes the base branch in, where the builder can solve it. */
async function conflicted(look: Look): Promise<void> {
  const { run, job, sent } = look;
  return takeBack(look, async () => {
    const synced = await syncUntilStable(run, job);
    if ('error' in synced) return notMerged(run, job, synced);
    // The branch changed: the merge step checks it again and sends it. Unchanged, another try would end the same.
    if (synced.head === sent.commit) await askPerson(look, unseenConflict(job));
  });
}

async function rejected(look: Look, entry: QueueEntry): Promise<void> {
  if (entry.reason === 'check-failed' || entry.reason === 'timeout') return failedCheck(look, entry);
  if (entry.reason === 'conflict') return conflicted(look);
  const question = entry.reason === 'cancelled' ? 'The commit of this job was withdrawn from the merge queue.' : `The merge queue rejected the commit: ${reasonText(entry.reason)}.`;
  return takeBack(look, async () => { await askPerson(look, question); });
}

/** Why the job stops waiting although its entry is still to be verified, or null. */
function stuck(job: FactoryJob, queue: FactoryQueueState, target: string): string | null {
  if (queue.gaveUp !== null) return 'The merge queue gave up verifying: look at its Queue tab.';
  return target === job.baseBranch ? null : `The merge queue would now land on ${target}, not on ${job.baseBranch}.`;
}

const OFF = 'The merge queue of this project was turned off while the job waited in it.';

/** The queue is off: a person is asked at once. A commit it does not let go now is set aside: no drain runs to land it. */
async function turnedOff(look: Look): Promise<void> {
  const { run, job, sent } = look;
  const outcome = await withdraw(run.ctx, job, sent);
  if (typeof outcome === 'object') return landed(look, outcome.landed);
  await commit(run, job, outcome === 'withdrawn' ? forgotten(run.ctx, job) : setAside(run.ctx, job, sent));
  await askPerson(look, OFF);
}

/** The commit is not on the base branch yet. */
async function stillOut(look: Look, queue: FactoryQueueState): Promise<void> {
  const { run, job, sent } = look;
  const status = await engineOf(run.ctx).status(job.folder);
  const entry = sentEntry(status.entries, job, sent);
  if (entry?.state === 'landed') return landed(look, entry.landedCommit);
  const held = await heldBack(look);
  if (held !== null) return takeBack(look, () => leaveToPerson(run, job, { allowed: false }, held));
  if (entry === undefined) return gone(look);
  // Sent just before the app closed: its id is kept now, so that a withdrawal is seen for what it is.
  if (sent.entry === undefined) await commit(run, job, waitingFor(run.ctx, job, { ...sent, entry: entry.id }));
  if (entry.state === 'rejected') return rejected(look, entry);
  const why = stuck(job, queue, status.targetBranch);
  if (why !== null) return takeBack(look, async () => { await askPerson(look, why); });
  keepWaiting(run);
}

/** What the queue says of an entry whose pull request GitHub shows merged: it landed it, it may have just pushed it, or neither. */
async function queueSays({ run, job, sent }: Look): Promise<{ landed: string | null } | 'verifying' | 'out'> {
  if (run.ctx.deps.queue === undefined) return 'out';
  const engine = engineOf(run.ctx);
  const entry = sentEntry((await engine.status(job.folder)).entries, job, sent);
  if (entry?.state === 'landed') return { landed: entry.landedCommit };
  if (entry !== undefined) return entry.state === 'verifying' ? 'verifying' : 'out';
  const end = sent.entry === undefined ? undefined : await endOf(engine, job.folder, sent.entry);
  return end?.kind === 'landed' ? { landed: end.commit } : 'out';
}

/**
 * GitHub shows the pull request merged: the queue landed the commit, or a person merged while it still waited. The
 * second is told as any merge of a person. An entry under verification may have just been pushed: the next look says.
 */
async function mergedOutside(look: Look, queue: FactoryQueueState | null, mergeCommit: string | null): Promise<void> {
  const { run, job, sent } = look;
  const says = await queueSays(look);
  if (typeof says === 'object') return landed(look, says.landed ?? mergeCommit);
  if (says === 'verifying' && queue !== null) {
    keepWaiting(run);
    return;
  }
  // The entry goes, when the queue lets it: what it holds is on the base branch already.
  if (run.ctx.deps.queue !== undefined) await withdraw(run.ctx, job, sent);
  await commit(run, job, forgotten(run.ctx, job));
  await finishMerged(run.ctx, job);
}

async function queuedStep(run: Run, job: FactoryJob): Promise<void> {
  const { ctx } = run;
  const sent = currentJob(ctx, job).recovery?.queued;
  const repo = await ctx.deps.repoOf(job.folder);
  if (sent === undefined || repo === null || job.pr === undefined) throw new Error('There is no pull request to merge.');
  const look: Look = { run, job, sent };
  // A job that was stopped and goes on waits again: without this it would be looked at without a pause.
  if (job.waitsFor !== 'queue') await commit(run, job, waitingFor(ctx, job, sent));
  const view = await ctx.deps.github.prView(repo, job.pr.number);
  if (view.state === 'CLOSED') return takeBack(look, () => rejectClosed(ctx, job));
  const queue = await queueOf(ctx, job);
  if (view.state === 'MERGED') return mergedOutside(look, queue, view.mergeCommit ?? null);
  return queue === null ? turnedOff(look) : stillOut(look, queue);
}

/** Whether the commit a job sent may still land: the job waits for it and may still merge alone, in a project that goes on. */
function wanted(ctx: EngineCtx, job: FactoryJob, sent: Sent): boolean {
  const { enabled, paused, mergeConsentAt } = ctx.deps.store.settings(job.projectId);
  return job.stage === 'merging' && job.level === 'merge' && sent.left !== true && mergeConsentAt !== undefined && enabled && paused !== true;
}

/** A commit that landed after its job had left the merge: the person is told, it is watched, and the job ends as merged. */
async function landedAnyway(ctx: EngineCtx, job: FactoryJob, sent: Sent, landedCommit: string | null): Promise<void> {
  const ended = apply(ctx, job, forgotten(ctx, job));
  await finishMerged(ctx, ended, { commit: null, tests: sent.tests, despite: job.stage });
  watchMerge(ctx, ended, landedCommit);
}

/** Takes back one commit nobody waits for. One the queue does not let go is tried again at the next tick. */
async function takeOut(ctx: EngineCtx, job: FactoryJob, sent: Sent): Promise<void> {
  const outcome = await withdraw(ctx, job, sent);
  // Another look took care of it while the queue answered.
  if (currentJob(ctx, job).recovery?.queued?.commit !== sent.commit) return;
  if (outcome === 'withdrawn' || job.stage === 'merged') {
    apply(ctx, job, forgotten(ctx, job));
  } else if (outcome === 'held') {
    // The card of a job that ended says its commit may still land.
    if (FINAL_STAGES.has(job.stage) && job.waitsFor !== 'queue') apply(ctx, job, { kind: 'queue', patch: { waitsFor: 'queue' }, data: { held: true }, silent: true });
  } else if (job.stage !== 'merging') {
    // One that landed in a job still at the merge ends it at its next step.
    await landedAnyway(ctx, job, sent, outcome.landed);
  }
}

/**
 * Takes back the commits no job waits for: stopped, rejected or sent elsewhere, no longer allowed to merge alone, or of a
 * project whose factory is off or paused. It takes no slot: a commit must not land because the slots are full.
 */
async function sweepQueued(ctx: EngineCtx, projectId: string): Promise<void> {
  if (ctx.deps.queue === undefined) return;
  for (const job of ctx.deps.store.listJobs(projectId)) {
    const sent = job.recovery?.queued;
    // A step that runs may be sending right now.
    if (sent === undefined || wanted(ctx, job, sent) || ctx.inflight.has(jobKey(job))) continue;
    await guard(ctx, `withdraw ${job.id} from the merge queue`, () => takeOut(ctx, job, sent));
  }
}

export { queuedStep, sweepQueued };
