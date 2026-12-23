// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The end of a job: what follows a merge, the engine's own (engine-merge.ts) or a person's (the worktree goes, the
// plan item is ticked, the jobs stacked on it move to the base branch) and the check of pull requests that people merged.
import { extraRound, FINAL_STAGES } from '../../common/factory/transitions';
import type { FactoryJob, FactoryStage } from '../../common/factory/types';
import type { EngineCtx, Run } from './engine-core';
import { apply, guard, jobKey, moveTo, needsHuman, rejectClosed, removeTree } from './engine-core';
import { followPr } from './engine-follow';
import { alive } from './engine-guard';
import type { MergedAlone } from './engine-notices';
import { delicateFile, mergedAloneText } from './engine-notices';
import { conflictFindings, conflictQuestion, hasMergeRound, mergeRoundTaken, writeFindings } from './engine-rounds';
import { watchMerge } from './engine-watch';

const RECONCILE_MS = 5 * 60 * 1000;

/** The plan entry or todo of a merged job is ticked; an issue closes with its pull request. */
function tickPlan(ctx: EngineCtx, job: FactoryJob): void {
  if (job.item.source === 'issue') return;
  const result = ctx.deps.planOps(job.projectId, [{ op: 'set_done', id: job.item.id, done: true }]);
  if ('error' in result) ctx.deps.log(`factory: plan ${job.item.id}: ${result.error}`);
}

/** The stages in which a stacked job may get a round of the builder for a conflict: it has work of its own, and no person has to decide anything about it first. */
const MENDABLE: ReadonlySet<FactoryStage> = new Set<FactoryStage>(['build', 'gate', 'review', 'approve', 'merging', 'pr-ready']);

/** A stacked job whose branch conflicts with the base branch: the builder resolves what was left in the worktree (in the round it is about to run, or a new one), else a person. */
function childConflict(ctx: EngineCtx, child: FactoryJob, merge: { conflict: string; files?: string[] }): void {
  const question = conflictQuestion(ctx, child, merge.conflict);
  if (merge.files === undefined) {
    apply(ctx, child, { kind: 'rebase', t: needsHuman(child, 'merge', question), drop: ['parentJobId'] });
    return;
  }
  writeFindings(ctx, child, 'merge', conflictFindings(child, merge.files));
  const again = child.stage === 'build' ? {} : { t: extraRound(child) };
  apply(ctx, child, { kind: 'rebase', ...again, patch: mergeRoundTaken(ctx, child), drop: ['parentJobId'], data: { files: merge.files } });
}

/** The stages in which the branch may hold commits that never went through the checks. */
const UNCHECKED: ReadonlySet<FactoryStage> = new Set<FactoryStage>(['build', 'gate', 'needs-human', 'stopped']);

/** Ready, and only its parent kept it from merging alone: it goes to the merge, which reads its level and the consent again. */
const mergesNow = (child: FactoryJob): boolean => child.stage === 'pr-ready' && child.level === 'merge' && child.pr !== undefined;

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
    const merge = await deps.gitOps.merge(child.worktree, `origin/${child.baseBranch}`, { keep: hasMergeRound(ctx, child) && MENDABLE.has(child.stage) });
    if (!merge.ok) {
      childConflict(ctx, child, merge);
      return;
    }
    alive(run);
    // What was not checked yet stays here: the branch goes out when its checks pass.
    if (!UNCHECKED.has(child.stage)) await deps.gitOps.push(child.worktree, child.branch);
  }
  apply(ctx, child, { kind: 'rebase', ...(mergesNow(child) ? { t: moveTo(child, 'merging') } : {}), drop: ['parentJobId'] });
}

/** The jobs stacked on a parent that was merged: each moves onto the base branch, once it is not running. */
async function sweepStacked(ctx: EngineCtx, projectId: string): Promise<void> {
  const { store } = ctx.deps;
  const children = store
    .listJobs(projectId)
    .filter((job) => job.parentJobId !== undefined && job.stage !== 'queued' && !FINAL_STAGES.has(job.stage))
    .filter((job) => !ctx.inflight.has(jobKey(job)))
    .filter((job) => store.getJob(projectId, String(job.parentJobId))?.stage === 'merged');
  for (const child of children) {
    const key = jobKey(child);
    const run = { ctx, key, epoch: ctx.epochs.get(key) ?? 0 };
    await guard(ctx, `rebase ${child.id}`, () => rebaseChild(run, child));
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
  if (alone !== undefined) {
    ctx.deps.notify(job.projectId, merged, 'merged-alone', mergedAloneText(job, alone, ctx.deps.files.read(job.projectId, job.id, delicateFile(job))));
    watchMerge(ctx, job, alone.commit);
  }
  await removeTree(ctx, job);
  tickPlan(ctx, job);
  await sweepStacked(ctx, job.projectId);
}

async function reconcileJob(ctx: EngineCtx, job: FactoryJob, pr: { number: number }): Promise<void> {
  const repo = await ctx.deps.repoOf(job.folder);
  if (repo === null) return;
  const { state } = await ctx.deps.github.prView(repo, pr.number);
  if (state === 'MERGED') await finishMerged(ctx, job);
  else if (state === 'CLOSED') await rejectClosed(ctx, job);
  else await followPr(ctx, job, repo, pr.number);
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
    // A job in the merge queue is looked at by its merge step (engine-queued.ts), which tells of a merge made alone.
    if ((pr === undefined && !local) || FINAL_STAGES.has(job.stage) || job.waitsFor === 'queue' || ctx.inflight.has(key) || !due) continue;
    ctx.reconciled.set(key, now);
    await guard(ctx, `pull request of ${job.id}`, () => (pr === undefined ? reconcileLocal(ctx, job) : reconcileJob(ctx, job, pr)));
  }
}

export { finishMerged, reconcile, sweepStacked };
