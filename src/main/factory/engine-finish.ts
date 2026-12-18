// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The end of a job: the merge the engine makes itself (level 'merge'), what follows a merge (the worktree goes, the
// plan item is ticked, the jobs stacked on it move to the base branch) and the check of pull requests that people merged.
import { FINAL_STAGES } from '../../common/factory/transitions';
import type { FactoryJob } from '../../common/factory/types';
import type { EngineCtx, Run } from './engine-core';
import { apply, commit, guard, jobKey, moveTo, needsHuman, outcomeMove, rejectClosed, removeTree, treeOf } from './engine-core';

const RECONCILE_MS = 5 * 60 * 1000;
const CONFLICT_CHARS = 400;

/** The plan entry or todo of a merged job is ticked; an issue closes with its pull request. */
function tickPlan(ctx: EngineCtx, job: FactoryJob): void {
  if (job.item.source === 'issue') return;
  const result = ctx.deps.planOps(job.projectId, [{ op: 'set_done', id: job.item.id, done: true }]);
  if ('error' in result) ctx.deps.log(`factory: plan ${job.item.id}: ${result.error}`);
}

/** A stacked job moves onto the base branch: its pull request, its worktree, the push. */
async function rebaseChild(ctx: EngineCtx, child: FactoryJob): Promise<void> {
  const { deps } = ctx;
  const repo = await deps.repoOf(child.folder);
  if (repo !== null && child.pr !== undefined) await deps.github.editBase(repo, child.pr.number, child.baseBranch);
  if (repo !== null && child.worktree !== undefined && child.branch !== undefined) {
    await deps.gitOps.fetch(child.folder, [child.baseBranch]);
    const merge = await deps.gitOps.merge(child.worktree, `origin/${child.baseBranch}`);
    if (!merge.ok) {
      const text = merge.conflict.slice(0, CONFLICT_CHARS);
      const question = `Merging ${child.baseBranch} into the branch has conflicts: ${text}`;
      apply(ctx, child, { kind: 'rebase', t: needsHuman(child, 'merge', question), drop: ['parentJobId'] });
      return;
    }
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
  for (const child of children) await guard(ctx, `rebase ${child.id}`, () => rebaseChild(ctx, child));
}

/** A job whose pull request is merged: it ends, its worktree goes, its plan entry is ticked, its children move on. */
async function finishMerged(ctx: EngineCtx, job: FactoryJob): Promise<void> {
  apply(ctx, job, { kind: 'merged', t: moveTo(job, 'merged'), drop: ['worktree'] });
  await removeTree(ctx, job);
  tickPlan(ctx, job);
  await sweepStacked(ctx, job.projectId);
}

/** What to do about a pull request that GitHub shows merged. */
async function mergedOnGithub(ctx: EngineCtx, repo: string, number: number): Promise<boolean> {
  return (await ctx.deps.github.prView(repo, number)).state === 'MERGED';
}

/** The branch takes in the base branch, passes the gate again and goes to the remote; null, or what went wrong. */
async function syncBranch(ctx: EngineCtx, job: FactoryJob): Promise<string | null> {
  const { deps } = ctx;
  const worktree = treeOf(job);
  await deps.gitOps.fetch(job.folder, [job.baseBranch]);
  const merge = await deps.gitOps.merge(worktree, `origin/${job.baseBranch}`);
  if (!merge.ok) return `Merging ${job.baseBranch} into the branch has conflicts: ${merge.conflict.slice(0, CONFLICT_CHARS)}`;
  const { report, log } = await deps.runGate(job, 'merge');
  deps.files.write(job.projectId, job.id, `round-${job.round}/merge-checks.log`, log);
  if (!report.pass) return `The checks fail after merging ${job.baseBranch} into the branch (exit code ${report.exitCode}).`;
  await deps.gitOps.push(worktree, job.branch ?? `job/${job.id}`);
  return null;
}

/** GitHub merges the commit the engine pushed; null when it is merged, otherwise what went wrong. */
async function mergeOnGithub(ctx: EngineCtx, job: FactoryJob, repo: string, number: number): Promise<string | null> {
  const { github, gitOps } = ctx.deps;
  const head = await gitOps.head(treeOf(job));
  const view = await github.prView(repo, number);
  if (view.headRefOid !== head) return 'GitHub does not show the commit that was pushed as the head of the pull request.';
  await github.mergePr(repo, number, head);
  return (await mergedOnGithub(ctx, repo, number)) ? null : 'GitHub did not merge the pull request.';
}

async function mergingStep(run: Run, job: FactoryJob): Promise<void> {
  const { ctx } = run;
  const repo = await ctx.deps.repoOf(job.folder);
  if (repo === null || job.pr === undefined) throw new Error('There is no pull request to merge.');
  const { number } = job.pr;
  const error =
    (await mergedOnGithub(ctx, repo, number))
      ? null
      : ((await syncBranch(ctx, job)) ?? (await mergeOnGithub(ctx, job, repo, number)));
  if (error === null) {
    await finishMerged(ctx, job);
    return;
  }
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

/** Looks, at most every 5 minutes for a job, whether people merged its pull request. */
async function reconcile(ctx: EngineCtx, projectId: string): Promise<void> {
  const now = ctx.deps.now().getTime();
  for (const job of ctx.deps.store.listJobs(projectId)) {
    const key = jobKey(job);
    const { pr } = job;
    const due = now - (ctx.reconciled.get(key) ?? 0) >= RECONCILE_MS;
    if (pr === undefined || FINAL_STAGES.has(job.stage) || ctx.inflight.has(key) || !due) continue;
    ctx.reconciled.set(key, now);
    await guard(ctx, `pull request of ${job.id}`, () => reconcileJob(ctx, job, pr));
  }
}

export { mergingStep, reconcile, sweepStacked };
