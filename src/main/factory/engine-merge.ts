// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The merge the engine makes itself (autonomy level merge): the base branch comes into the job branch, the folder's checks run
// again on the result, the branch is pushed, the checks on GitHub are waited for on that very commit, and the level and the
// consent are read once more right before the merge. Where the project's merge queue is on, the commit goes
// to the queue instead of being merged here (engine-queue.ts, engine-queued.ts). What the builder can put right (a conflict, checks that
// fail with the base branch in, checks that fail on GitHub) goes back to it, twice at most for a job; the rest is a person's.
import { rulesOf } from '../../../shared/src/factory-rules';
import type { FactoryJob } from '../../common/factory/types';
import { branchOf, offBranch } from './engine-build';
import { failedChecks } from './engine-checks';
import type { Problem } from './engine-checks';
import { qualityHooks } from '../agents/quality/hooks';
import { heldBack } from './engine-cap';
import type { EngineCtx, Run } from './engine-core';
import { Abandoned, baseRefFor, commit, currentJob, jobKey, killOpts, messageOf, moveTo, outcomeMove, stackedParent, tellRunning, treeOf } from './engine-core';
import { finishMerged } from './engine-finish';
import { alive, pause } from './engine-guard';
import { queueOf, queueRefusal, sendToQueue, unseenConflict } from './engine-queue';
import { testsAmong } from './engine-notices';
import { conflictFindings, conflictQuestion, hasMergeRound, mergeRoundTaken, recovered, writeFindings } from './engine-rounds';
import { publicText } from './engine-text';
import { dependencyGone } from './engine-wait';

/** Before a merge GitHub is asked up to this many times, this far apart, whether it shows the pushed commit. */
const POLL_TRIES = 5;
const POLL_MS = 2000;
/** What GitHub says of a pull request that it would merge now: a check that is not required may fail (UNSTABLE). */
const MERGEABLE_NOW = new Set(['CLEAN', 'HAS_HOOKS', 'UNSTABLE']);
/** How often the checks of a pull request are looked at while the merge waits for them. */
const CHECKS_MS = 60_000;
/** A commit with no check at all is given this long to get one: GitHub takes a while to start them. */
const GRACE_MS = 60_000;
/** GitHub refusing a merge although every check it shows ended well: a check that did not start yet, for this long; then it is something else. */
const POLICY_MS = 10 * 60_000;
const STACKED_NOTE = 'This job is stacked on another job that is not merged yet, so the engine does not merge it. Merge it after its parent.';
/** What GitHub answers to a merge while a check it asks for has not ended (or not even started). */
const CHECKS_MISSING = /required status check|base branch policy prohibits/i;

/** The pull request a merge is about. */
interface Target {
  repo: string;
  number: number;
  draft: boolean;
}

/** What a merge attempt came to: the merge commit, a wait for the checks, a problem, or a reason to leave the merge to a person. */
type MergeResult = { commit: string | null } | { waits: true } | Problem | { held: string };

/** The commit that is ready to be merged, and the head of the base branch it holds. */
interface Synced {
  head: string;
  base: string | null;
}

/** How many files of tests the merged change touched, or null when git cannot say (the notice then says so: it never guesses). */
async function testsTouched(ctx: EngineCtx, job: FactoryJob): Promise<number | null> {
  try {
    const changes = await ctx.deps.gitOps.changes(treeOf(job), await baseRefFor(ctx.deps, job));
    return testsAmong(changes.map((change) => change.path));
  } catch {
    return null;
  }
}

/** The merge commit of a pull request that GitHub shows merged: asked up to 5 times, 2 seconds apart (a merge queue or a delay shows it late); or what it says instead. */
async function mergedOnGithub(ctx: EngineCtx, target: Target): Promise<MergeResult> {
  const sleep = ctx.deps.sleep ?? pause;
  for (let attempt = 0; attempt < POLL_TRIES; attempt += 1) {
    if (attempt > 0) await sleep(POLL_MS);
    const view = await ctx.deps.github.prView(target.repo, target.number);
    if (view.state === 'MERGED') return { commit: view.mergeCommit ?? null };
    if (view.state === 'CLOSED') break;
  }
  return { error: 'GitHub did not merge the pull request.' };
}

/** The branch takes in the base branch and passes the gate again; the base head it took, or what went wrong. A conflict stays in the worktree while the builder has a round for it. */
async function syncBranch(run: Run, job: FactoryJob): Promise<{ base: string | null } | Problem> {
  const { deps } = run.ctx;
  const worktree = treeOf(job);
  await deps.gitOps.fetch(job.folder, [job.baseBranch]);
  const base = await deps.gitOps.resolveRef(job.folder, `refs/remotes/origin/${job.baseBranch}`);
  const merge = await deps.gitOps.merge(worktree, `origin/${job.baseBranch}`, { keep: hasMergeRound(run.ctx, job) });
  if (!merge.ok) {
    const error = conflictQuestion(run.ctx, job, merge.conflict);
    return merge.files === undefined ? { error } : { error, mend: conflictFindings(job, merge.files) };
  }
  const { report, log } = await deps.runGate(job, 'merge', killOpts(run));
  const file = `round-${job.round}/merge-checks.log`;
  deps.files.write(job.projectId, job.id, file, log);
  if (report.pass) return { base };
  const error = `The checks fail after merging ${job.baseBranch} into the branch (exit code ${report.exitCode}).`;
  return { error, mend: { summary: error, findings: [{ where: `${file} in the job folder`, problem: 'The check command fails now that the base branch is in this one.', fix: 'Read the log and make the branch pass with the base branch in it.' }] } };
}

/** The sync, again once when the base branch moved on the remote while the checks ran; the commit that is ready, or what went wrong. */
async function syncUntilStable(run: Run, job: FactoryJob): Promise<Synced | Problem> {
  const { gitOps } = run.ctx.deps;
  for (let attempt = 0; attempt < 2; attempt += 1) {
    const synced = await syncBranch(run, job);
    if ('error' in synced) return synced;
    if ((await gitOps.remoteHead(job.folder, job.baseBranch)) === synced.base) return { head: await gitOps.head(treeOf(job)), base: synced.base };
  }
  return { error: `${job.baseBranch} kept moving while the checks ran.` };
}

/** The commit whose checks the job waits for, when it is still what would be merged: the branch and the base branch have not moved. */
async function stillReady(ctx: EngineCtx, job: FactoryJob): Promise<Synced | null> {
  const awaiting = currentJob(ctx, job).recovery?.awaiting;
  if (awaiting === undefined) return null;
  const { gitOps } = ctx.deps;
  const [head, base] = await Promise.all([gitOps.head(treeOf(job)), gitOps.remoteHead(job.folder, job.baseBranch)]);
  return head === awaiting.commit && base === awaiting.base ? { head, base } : null;
}

/** What must be true of the pull request before it is merged: open, ready, into the base branch, at the pushed commit. */
function prProblem(view: Awaited<ReturnType<EngineCtx['deps']['github']['prView']>>, job: FactoryJob, head: string): string | null {
  if (view.state !== 'OPEN') return 'The pull request is not open.';
  if (view.isDraft) return 'The pull request is still a draft.';
  if (view.baseRefName !== job.baseBranch) return `The pull request is not into ${job.baseBranch}.`;
  if (view.headRefOid !== head) return 'GitHub does not show the commit that was pushed as the head of the pull request.';
  return null;
}

/** Asks GitHub up to 5 times, 2 seconds apart, until the pull request is as it must be; null, or the last problem. */
async function awaitPr(ctx: EngineCtx, target: Target, job: FactoryJob, head: string): Promise<string | null> {
  const sleep = ctx.deps.sleep ?? pause;
  let problem: string | null = null;
  for (let attempt = 0; attempt < POLL_TRIES; attempt += 1) {
    if (attempt > 0) await sleep(POLL_MS);
    problem = prProblem(await ctx.deps.github.prView(target.repo, target.number), job, head);
    if (problem === null) return null;
  }
  return problem;
}

/** Since when the job waits for checks (a base branch that moves meanwhile does not start the time again). */
function waitingSince(ctx: EngineCtx, job: FactoryJob): string {
  return currentJob(ctx, job).recovery?.awaiting?.since ?? ctx.deps.now().toISOString();
}

/** How long the job has waited for checks, in milliseconds. */
const waitedFor = (ctx: EngineCtx, job: FactoryJob): number => ctx.deps.now().getTime() - Date.parse(waitingSince(ctx, job));

/**
 * The job stays at the merge and looks again in a minute; past the longest wait it is a person's. `unmergeable` is given for
 * a wait for GitHub to say the pull request may be merged, which has a time of its own.
 */
async function waitForChecks(run: Run, job: FactoryJob, synced: Synced, unmergeable?: string): Promise<MergeResult> {
  const { ctx } = run;
  const since = waitingSince(ctx, job);
  const minutes = rulesOf(ctx.deps.store.settings(job.projectId)).checksWaitMinutes;
  if (unmergeable === undefined && waitedFor(ctx, job) >= minutes * 60_000) return { error: `The checks of the pull request did not end within ${minutes} minutes.` };
  const before = currentJob(ctx, job).recovery?.awaiting;
  const same = before?.commit === synced.head && before.base === synced.base;
  if (!same || (before.unmergeable === undefined) !== (unmergeable === undefined)) {
    const from = same ? before.from : ctx.deps.now().toISOString();
    const awaiting = { commit: synced.head, from, base: synced.base, since, ...(unmergeable === undefined ? {} : { unmergeable }) };
    const patch = { waitsFor: 'checks' as const, ...recovered(ctx, job, { awaiting }) };
    await commit(run, job, { kind: 'waits-for-checks', patch, data: { commit: synced.head }, silent: true });
  }
  ctx.reconciled.set(`checks\0${run.key}`, ctx.deps.now().getTime());
  ctx.awaiting.add(run.key);
  tellRunning(ctx);
  return { waits: true };
}

/** Whether this very commit had its minute for a check to start: one that was pushed just now has none yet, however long the job waits. */
function hadGrace(ctx: EngineCtx, job: FactoryJob, head: string): boolean {
  const awaiting = currentJob(ctx, job).recovery?.awaiting;
  return awaiting?.commit === head && ctx.deps.now().getTime() - Date.parse(awaiting.from) >= GRACE_MS;
}

/** What the checks of the pull request say of the commit: null when it may be merged, else a wait or a problem. */
async function checksHold(run: Run, job: FactoryJob, target: Target, synced: Synced): Promise<MergeResult | null> {
  const { ctx } = run;
  const checks = await ctx.deps.github.prChecks(target.repo, target.number);
  if (checks.commit !== synced.head || checks.state === 'pending') return waitForChecks(run, job, synced);
  if (checks.state === 'fail') return failedChecks(ctx, job, target.repo, checks.failed);
  return checks.state === 'none' && !hadGrace(ctx, job, synced.head) ? waitForChecks(run, job, synced) : null;
}

/** The merge itself; GitHub refusing it because a check it asks for is still missing is a wait. */
async function askForMerge(run: Run, job: FactoryJob, target: Target, synced: Synced): Promise<MergeResult> {
  try {
    await run.ctx.deps.github.mergePr(target.repo, target.number, synced.head);
  } catch (err) {
    if (!CHECKS_MISSING.test(messageOf(err)) || waitedFor(run.ctx, job) >= POLICY_MS) throw err;
    return waitForChecks(run, job, synced);
  }
  return mergedOnGithub(run.ctx, target);
}

/** GitHub does not say the pull request may be merged now: it has some minutes from the first time it did not, then a person looks. */
async function notMergeable(run: Run, job: FactoryJob, synced: Synced, state: string): Promise<MergeResult> {
  const now = run.ctx.deps.now();
  const since = currentJob(run.ctx, job).recovery?.awaiting?.unmergeable;
  if (since === undefined || now.getTime() - Date.parse(since) < POLICY_MS) return waitForChecks(run, job, synced, since ?? now.toISOString());
  return { held: `GitHub does not say that this pull request may be merged now (${state || 'no answer'}), and the merge queue pushes to ${job.baseBranch} itself, so the engine leaves the merge to you.` };
}

/**
 * The commit goes to the merge queue, which pushes to the base branch itself: only when GitHub says it would merge the pull
 * request now, so that the push passes over nothing GitHub asks for. It gets some minutes to say so, then a person looks.
 */
async function handOver(run: Run, job: FactoryJob, target: Target, synced: Synced): Promise<MergeResult> {
  const { ctx } = run;
  const state = await ctx.deps.github.mergeState(target.repo, target.number);
  if (!MERGEABLE_NOW.has(state)) return notMergeable(run, job, synced, state);
  const tests = await testsTouched(ctx, job);
  alive(run);
  const sending = await sendToQueue(run, job, { commit: synced.head, tests });
  if (sending !== null) return sending;
  // The base branch moved since the sync: the next step takes it in. Else another try would end the same.
  return (await ctx.deps.gitOps.remoteHead(job.folder, job.baseBranch)) === synced.base ? { error: unseenConflict(job) } : { waits: true };
}

/** The last step: the merge of the pull request, or, where the project's merge queue is on, the commit goes to the queue. */
async function lastStep(run: Run, job: FactoryJob, target: Target, synced: Synced): Promise<MergeResult> {
  const queue = await queueOf(run.ctx, job);
  alive(run);
  if (queue === null) return askForMerge(run, job, target, synced);
  const refusal = queueRefusal(job, queue);
  return refusal === null ? handOver(run, job, target, synced) : { held: refusal };
}

/** A review the project asks before landing holds a merge of the factory too, through the queue or not. */
function unreviewed(job: FactoryJob, synced: Synced): Promise<string | null> {
  return qualityHooks.landingRefusal({ projectId: job.projectId, folder: treeOf(job), commit: synced.head, target: job.baseBranch });
}

/** The commit goes to the remote, the pull request is made ready and, once GitHub shows it, its checks ended well and it is still allowed, merged or sent to the queue; the merge commit, a wait, or what went wrong. */
async function mergeOnGithub(run: Run, job: FactoryJob, target: Target, synced: Synced): Promise<MergeResult> {
  const { ctx } = run;
  const { github, gitOps } = ctx.deps;
  const off = await offBranch(ctx, job);
  if (off !== null) return { error: off };
  alive(run);
  await gitOps.push(treeOf(job), branchOf(job));
  alive(run);
  if (target.draft) await github.markReady(target.repo, target.number);
  const problem = await awaitPr(ctx, target, job, synced.head);
  if (problem !== null) return { error: problem };
  const checks = await checksHold(run, job, target, synced);
  if (checks !== null) return checks;
  // The checks and the polling took minutes: the level and the consent are read again, right before the merge.
  const held = (await heldBack(ctx, job)) ?? (await unreviewed(job, synced));
  if (held !== null) return { held };
  alive(run);
  return lastStep(run, job, target, synced);
}

/** The sync and the merge; a failure of git or GitHub is a problem for the person, with the words of the engine and no path of this computer. */
async function attemptMerge(run: Run, job: FactoryJob, target: Target): Promise<MergeResult> {
  try {
    const synced = (await stillReady(run.ctx, job)) ?? (await syncUntilStable(run, job));
    return 'error' in synced ? synced : await mergeOnGithub(run, job, target, synced);
  } catch (err) {
    if (err instanceof Abandoned) throw err;
    return { error: publicText(messageOf(err)) || 'Git or GitHub refused the merge.' };
  }
}

/** The job goes back to a ready pull request, with the reason the engine leaves the merge to the person. */
async function leaveToPerson(run: Run, job: FactoryJob, data: Record<string, unknown>, question: string): Promise<void> {
  await commit(run, job, { kind: 'merging', t: { ...moveTo(job, 'pr-ready'), question }, data });
}

/** A merge that did not happen: another round of the builder when it can put it right and has one left, else a person. */
async function notMerged(run: Run, job: FactoryJob, { error, mend }: Problem): Promise<void> {
  const { ctx } = run;
  const again = mend !== undefined && hasMergeRound(ctx, job);
  if (again) writeFindings(ctx, job, 'merge', mend);
  const t = outcomeMove(ctx, job, { stage: 'merging', ok: false, error, again });
  await commit(run, job, { kind: 'merging', t, ...(again ? { patch: mergeRoundTaken(ctx, job) } : {}), data: { error, again } });
}

/** Why the pull request is left to the person before any check runs, or null: the job is stacked, or the queue it would land through cannot take it. */
async function leftAside(ctx: EngineCtx, job: FactoryJob): Promise<{ data: Record<string, unknown>; question: string } | null> {
  if (stackedParent(ctx, job) !== undefined) return { data: { stacked: true }, question: STACKED_NOTE };
  const queue = await queueOf(ctx, job);
  const refusal = queue === null ? null : queueRefusal(job, queue);
  return refusal === null ? null : { data: { queue: false }, question: refusal };
}

async function mergingStep(run: Run, job: FactoryJob): Promise<void> {
  const { ctx } = run;
  if (await dependencyGone(run, job)) return;
  const repo = await ctx.deps.repoOf(job.folder);
  if (repo === null || job.pr === undefined) throw new Error('There is no pull request to merge.');
  const { number } = job.pr;
  const view = await ctx.deps.github.prView(repo, number);
  if (view.state === 'MERGED') return finishMerged(ctx, job);
  const held = await heldBack(ctx, job);
  if (held !== null) return leaveToPerson(run, job, { allowed: false }, held);
  const aside = await leftAside(ctx, job);
  if (aside !== null) return leaveToPerson(run, job, aside.data, aside.question);
  const merged = await attemptMerge(run, job, { repo, number, draft: view.isDraft });
  if ('waits' in merged) return;
  if ('held' in merged) return leaveToPerson(run, job, { allowed: false }, merged.held);
  if ('error' in merged) return notMerged(run, job, merged);
  return finishMerged(ctx, job, { commit: merged.commit, tests: await testsTouched(ctx, job) });
}

/** Whether the merge of a job waits for checks that were looked at less than a minute ago. */
function checksLookedAt(ctx: EngineCtx, job: FactoryJob): boolean {
  return job.waitsFor === 'checks' && ctx.deps.now().getTime() - (ctx.reconciled.get(`checks\0${jobKey(job)}`) ?? 0) < CHECKS_MS;
}

export { checksLookedAt, leaveToPerson, mergingStep, notMerged, syncUntilStable };
