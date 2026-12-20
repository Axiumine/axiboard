// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The end of a job: the merge the engine makes itself (level 'merge'), what follows a merge (the worktree goes, the
// plan item is ticked, the jobs stacked on it move to the base branch) and the check of pull requests that people merged.
import { FINAL_STAGES } from '../../common/factory/transitions';
import type { FactoryJob } from '../../common/factory/types';
import { branchOf, offBranch } from './engine-build';
import type { EngineCtx, Run } from './engine-core';
import {
  Abandoned,
  apply,
  baseRefFor,
  commit,
  currentJob,
  guard,
  jobKey,
  killOpts,
  messageOf,
  moveTo,
  needsHuman,
  outcomeMove,
  rejectClosed,
  removeTree,
  stackedParent,
  treeOf,
} from './engine-core';
import { LEVEL_LOWERED, mergeNote } from './engine-cap';
import { alive, pause } from './engine-guard';
import type { MergedAlone } from './engine-notices';
import { mergedAloneText, testsAmong } from './engine-notices';
import { publicText } from './engine-text';
import { dependencyGone } from './engine-wait';

const RECONCILE_MS = 5 * 60 * 1000;
/** Before a merge GitHub is asked up to this many times, this far apart, whether it shows the pushed commit. */
const POLL_TRIES = 5;
const POLL_MS = 2000;
const STACKED_NOTE =
  'This job is stacked on another job that is not merged yet, so the engine does not merge it. Merge it after its parent.';

/** The plan entry or todo of a merged job is ticked; an issue closes with its pull request. */
function tickPlan(ctx: EngineCtx, job: FactoryJob): void {
  if (job.item.source === 'issue') return;
  const result = ctx.deps.planOps(job.projectId, [{ op: 'set_done', id: job.item.id, done: true }]);
  if ('error' in result) ctx.deps.log(`factory: plan ${job.item.id}: ${result.error}`);
}

/** A merge that conflicts: git's words go to a file of the job, and the question is a sentence of the engine. */
function conflictQuestion(ctx: EngineCtx, job: FactoryJob, conflict: string): string {
  ctx.deps.files.write(job.projectId, job.id, 'merge-conflict.log', `${conflict}\n`);
  return `Merging ${job.baseBranch} into the branch has conflicts. The details are in merge-conflict.log.`;
}

/** A stacked job moves onto the base branch: its pull request, its worktree, the push. Nothing goes out for a stopped job. */
async function rebaseChild(run: Run, child: FactoryJob): Promise<void> {
  const { ctx } = run;
  const { deps } = ctx;
  const repo = await deps.repoOf(child.folder);
  if (repo !== null && child.pr !== undefined) {
    alive(run);
    await deps.github.editBase(repo, child.pr.number, child.baseBranch);
  }
  if (repo !== null && child.worktree !== undefined && child.branch !== undefined) {
    await deps.gitOps.fetch(child.folder, [child.baseBranch]);
    const merge = await deps.gitOps.merge(child.worktree, `origin/${child.baseBranch}`);
    if (!merge.ok) {
      const question = conflictQuestion(ctx, child, merge.conflict);
      apply(ctx, child, { kind: 'rebase', t: needsHuman(child, 'merge', question), drop: ['parentJobId'] });
      return;
    }
    alive(run);
    await deps.gitOps.push(child.worktree, child.branch);
  }
  apply(ctx, child, { kind: 'rebase', drop: ['parentJobId'] });
}

/** The jobs stacked on a parent that was merged: each moves onto the base branch, once it is not running. */
async function sweepStacked(ctx: EngineCtx, projectId: string): Promise<void> {
  const { store } = ctx.deps;
  const children = store
    .listJobs(projectId)
    .filter((job) => job.parentJobId !== undefined && job.stage !== 'queued' && !FINAL_STAGES.has(job.stage))
    .filter((job) => !ctx.inflight.has(jobKey(job)))
    .filter((job) => store.getJob(projectId, job.parentJobId as string)?.stage === 'merged');
  for (const child of children) {
    const key = jobKey(child);
    const run = { ctx, key, epoch: ctx.epochs.get(key) ?? 0 };
    await guard(ctx, `rebase ${child.id}`, () => rebaseChild(run, child));
  }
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

/**
 * A job whose pull request is merged: it ends, its worktree goes, its plan entry is ticked, its children move on. A merge the
 * engine made itself (`alone`) is told with a notice of its own, once, instead of the plain one a person's merge gets.
 */
async function finishMerged(ctx: EngineCtx, job: FactoryJob, alone?: MergedAlone): Promise<void> {
  const merged = apply(ctx, job, {
    kind: 'merged',
    t: moveTo(job, 'merged'),
    drop: ['worktree'],
    ...(alone === undefined ? {} : { silent: true, data: { alone: true, ...(alone.commit === null ? {} : { commit: alone.commit }) } }),
  });
  if (alone !== undefined) ctx.deps.notify(job.projectId, merged, 'merged-alone', mergedAloneText(job, alone));
  await removeTree(ctx, job);
  tickPlan(ctx, job);
  await sweepStacked(ctx, job.projectId);
}

/** What a merge attempt came to: the merge commit, a problem, or a reason to leave the merge to a person. */
type MergeResult = { commit: string | null } | { error: string } | { held: string };

/** The merge commit of a pull request that GitHub shows merged: asked up to 5 times, 2 seconds apart (a merge queue or a delay shows it late); or what it says instead. */
async function mergedOnGithub(ctx: EngineCtx, target: { repo: string; number: number }): Promise<MergeResult> {
  const sleep = ctx.deps.sleep ?? pause;
  for (let attempt = 0; attempt < POLL_TRIES; attempt += 1) {
    if (attempt > 0) await sleep(POLL_MS);
    const view = await ctx.deps.github.prView(target.repo, target.number);
    if (view.state === 'MERGED') return { commit: view.mergeCommit ?? null };
    if (view.state === 'CLOSED') break;
  }
  return { error: 'GitHub did not merge the pull request.' };
}

/** The branch takes in the base branch and passes the gate again; the base head it took, or what went wrong. */
async function syncBranch(run: Run, job: FactoryJob): Promise<{ base: string | null } | { error: string }> {
  const { deps } = run.ctx;
  const worktree = treeOf(job);
  await deps.gitOps.fetch(job.folder, [job.baseBranch]);
  const base = await deps.gitOps.resolveRef(job.folder, `refs/remotes/origin/${job.baseBranch}`);
  const merge = await deps.gitOps.merge(worktree, `origin/${job.baseBranch}`);
  if (!merge.ok) return { error: conflictQuestion(run.ctx, job, merge.conflict) };
  const { report, log } = await deps.runGate(job, 'merge', killOpts(run));
  deps.files.write(job.projectId, job.id, `round-${job.round}/merge-checks.log`, log);
  if (!report.pass) return { error: `The checks fail after merging ${job.baseBranch} into the branch (exit code ${report.exitCode}).` };
  return { base };
}

/** The sync, again once when the base branch moved on the remote while the checks ran; null, or what went wrong. */
async function syncUntilStable(run: Run, job: FactoryJob): Promise<string | null> {
  for (let attempt = 0; attempt < 2; attempt += 1) {
    const synced = await syncBranch(run, job);
    if ('error' in synced) return synced.error;
    if ((await run.ctx.deps.gitOps.remoteHead(job.folder, job.baseBranch)) === synced.base) return null;
  }
  return `${job.baseBranch} kept moving while the checks ran.`;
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
async function awaitPr(ctx: EngineCtx, target: { repo: string; number: number }, job: FactoryJob, head: string): Promise<string | null> {
  const sleep = ctx.deps.sleep ?? pause;
  let problem: string | null = null;
  for (let attempt = 0; attempt < POLL_TRIES; attempt += 1) {
    if (attempt > 0) await sleep(POLL_MS);
    problem = prProblem(await ctx.deps.github.prView(target.repo, target.number), job, head);
    if (problem === null) return null;
  }
  return problem;
}

/** Why the job may no longer merge alone: its level and the consent it stands on are as they were, and GitHub still allows it (read again); null when it may. */
async function heldBack(ctx: EngineCtx, job: FactoryJob): Promise<string | null> {
  if (currentJob(ctx, job).level !== 'merge') return LEVEL_LOWERED;
  return mergeNote(ctx, job, 'fresh');
}

/** The commit goes to the remote, the pull request is made ready and, once GitHub shows it and still allows it, merged; the merge commit, or what went wrong. */
async function mergeOnGithub(run: Run, job: FactoryJob, target: { repo: string; number: number; draft: boolean }): Promise<MergeResult> {
  const { ctx } = run;
  const { github, gitOps } = ctx.deps;
  const off = await offBranch(ctx, job);
  if (off !== null) return { error: off };
  const head = await gitOps.head(treeOf(job));
  alive(run);
  await gitOps.push(treeOf(job), branchOf(job));
  alive(run);
  if (target.draft) await github.markReady(target.repo, target.number);
  const problem = await awaitPr(ctx, target, job, head);
  if (problem !== null) return { error: problem };
  // The checks and the polling took minutes: the protection of the base branch is read again, right before the merge.
  const held = await heldBack(ctx, job);
  if (held !== null) return { held };
  alive(run);
  await github.mergePr(target.repo, target.number, head);
  return mergedOnGithub(ctx, target);
}

/** The sync and the merge; a failure of git or GitHub is a problem for the person, with the words of the engine and no path of this computer. */
async function attemptMerge(run: Run, job: FactoryJob, target: { repo: string; number: number; draft: boolean }): Promise<MergeResult> {
  try {
    const unstable = await syncUntilStable(run, job);
    return unstable === null ? await mergeOnGithub(run, job, target) : { error: unstable };
  } catch (err) {
    if (err instanceof Abandoned) throw err;
    return { error: publicText(messageOf(err)) || 'Git or GitHub refused the merge.' };
  }
}

/** The job goes back to a ready pull request, with the reason the engine leaves the merge to the person. */
async function leaveToPerson(run: Run, job: FactoryJob, data: Record<string, unknown>, question: string): Promise<void> {
  await commit(run, job, { kind: 'merging', t: { ...moveTo(job, 'pr-ready'), question }, data });
}

async function mergingStep(run: Run, job: FactoryJob): Promise<void> {
  const { ctx } = run;
  if (await dependencyGone(run, job)) return;
  const repo = await ctx.deps.repoOf(job.folder);
  if (repo === null || job.pr === undefined) throw new Error('There is no pull request to merge.');
  const { number } = job.pr;
  const view = await ctx.deps.github.prView(repo, number);
  if (view.state === 'MERGED') {
    await finishMerged(ctx, job);
    return;
  }
  const held = await heldBack(ctx, job);
  if (held !== null) return leaveToPerson(run, job, { allowed: false }, held);
  if (stackedParent(ctx, job) !== undefined) return leaveToPerson(run, job, { stacked: true }, STACKED_NOTE);
  const merged = await attemptMerge(run, job, { repo, number, draft: view.isDraft });
  if ('held' in merged) return leaveToPerson(run, job, { allowed: false }, merged.held);
  if ('commit' in merged) {
    await finishMerged(ctx, job, { commit: merged.commit, tests: await testsTouched(ctx, job) });
    return;
  }
  const { error } = merged;
  const t = outcomeMove(ctx, job, { stage: 'merging', ok: false, error });
  await commit(run, job, { kind: 'merging', t, data: { error } });
}

async function reconcileJob(ctx: EngineCtx, job: FactoryJob, pr: { number: number }): Promise<void> {
  const repo = await ctx.deps.repoOf(job.folder);
  if (repo === null) return;
  const { state } = await ctx.deps.github.prView(repo, pr.number);
  if (state === 'MERGED') await finishMerged(ctx, job);
  else if (state === 'CLOSED') await rejectClosed(ctx, job);
}

/** A job of a folder with no GitHub remote ends when the person merged its branch into the base branch. */
async function reconcileLocal(ctx: EngineCtx, job: FactoryJob): Promise<void> {
  if (job.branch === undefined || (await ctx.deps.repoOf(job.folder)) !== null) return;
  if (await ctx.deps.gitOps.isAncestor(job.folder, `refs/heads/${job.branch}`, `refs/heads/${job.baseBranch}`)) await finishMerged(ctx, job);
}

/** Looks, at most every 5 minutes for a job, whether people merged its pull request, or its branch when there is no pull request. */
async function reconcile(ctx: EngineCtx, projectId: string): Promise<void> {
  const now = ctx.deps.now().getTime();
  for (const job of ctx.deps.store.listJobs(projectId)) {
    const key = jobKey(job);
    const { pr } = job;
    const due = now - (ctx.reconciled.get(key) ?? 0) >= RECONCILE_MS;
    const local = pr === undefined && job.stage === 'pr-ready';
    if ((pr === undefined && !local) || FINAL_STAGES.has(job.stage) || ctx.inflight.has(key) || !due) continue;
    ctx.reconciled.set(key, now);
    await guard(ctx, `pull request of ${job.id}`, () => (pr === undefined ? reconcileLocal(ctx, job) : reconcileJob(ctx, job, pr)));
  }
}

export { mergingStep, reconcile, sweepStacked };
