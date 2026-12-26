// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What makes a job wait for other jobs: the jobs it depends on (stacked pull requests, at most 3 deep, one open parent at a
// time) and the jobs that expect to change the same paths. Also the checks a stacked job makes at each step: its parent is
// still there, and the parent's branch is in its own.
import { FINAL_STAGES } from '../../common/factory/transitions';
import type { FactoryJob, FactoryStage } from '../../common/factory/types';
import type { EngineCtx, Moved, Run } from './engine-core';
import { commit, needsHuman, stackedParent, treeOf } from './engine-core';
import { hasMergeRound, mergeRoundTaken } from './engine-rounds';

/** A chain of stacked jobs is at most this long. */
const MAX_STACK = 3;

/** The stages in which a job changes files its neighbours may be changing too. */
const BUILDING: ReadonlySet<FactoryStage> = new Set<FactoryStage>(['build', 'gate', 'review', 'approve', 'merging']);

/** What a queued job that waits may do now. */
type Wait = { kind: 'wait' } | { kind: 'dependency'; parent: FactoryJob } | { kind: 'go'; patch: Partial<FactoryJob> };

const WAIT: Wait = { kind: 'wait' };

/** A path as the spec writes it, as a list of segments (no `./`, no trailing slash or glob). */
function segments(path: string): string[] {
  const parts = path
    .trim()
    .replace(/\\/g, '/')
    .split('/')
    .filter((part) => part !== '' && part !== '.');
  while (parts.at(-1) === '*' || parts.at(-1) === '**') parts.pop();
  return parts;
}

/** Two paths overlap when they are the same or one is a folder of the other. */
function pathsOverlap(a: string, b: string): boolean {
  const left = segments(a);
  const right = segments(b);
  if (left.length === 0 || right.length === 0) return false;
  const shared = Math.min(left.length, right.length);
  return left.slice(0, shared).join('/') === right.slice(0, shared).join('/');
}

/** Whether two lists of paths have a pair that overlaps; a job that named none overlaps with nobody. */
function touchesOverlap(a: readonly string[] | undefined, b: readonly string[] | undefined): boolean {
  return (a ?? []).some((left) => (b ?? []).some((right) => pathsOverlap(left, right)));
}

/** A job of the same folder, building now, that expects to change the paths `job` does (another repository cannot conflict). */
function overlapping(ctx: EngineCtx, job: FactoryJob): FactoryJob | undefined {
  return ctx.deps.store
    .listJobs(job.projectId)
    .find((other) => other.id !== job.id && other.folder === job.folder && BUILDING.has(other.stage) && touchesOverlap(job.touches, other.touches));
}

/** The move after the spec: a job that goes to its build waits instead while another job changes the same paths. */
function holdForOverlap(ctx: EngineCtx, job: FactoryJob, t: Moved): Moved {
  if (t.stage !== 'build' || overlapping(ctx, job) === undefined) return t;
  return { ...t, stage: 'queued', resumeStage: 'build' };
}

/** A stopped job that is brought back to its spec or its build waits again when what it was held for is still there. */
function holdStopped(ctx: EngineCtx, job: FactoryJob, t: Moved): Moved {
  if (job.stage !== 'stopped' || (t.stage !== 'spec' && t.stage !== 'build')) return t;
  if (waitVerdict(ctx, { ...job, resumeStage: t.stage }).kind !== 'wait') return t;
  return { ...t, stage: 'queued', resumeStage: t.stage };
}

/** How many jobs the chain that ends in `job` has: the job and its open parents. */
function chainLength(ctx: EngineCtx, job: FactoryJob): number {
  const seen = new Set<string>();
  for (let current: FactoryJob | undefined = job; current !== undefined && !seen.has(current.id); current = stackedParent(ctx, current)) {
    seen.add(current.id);
  }
  return seen.size;
}

/** The open jobs of the job's folder that one of `keys` names, other than `job`. */
function openParents(ctx: EngineCtx, job: FactoryJob, keys: readonly string[]): FactoryJob[] {
  return ctx.deps.store
    .listJobs(job.projectId)
    .filter((other) => other.id !== job.id && other.folder === job.folder && !FINAL_STAGES.has(other.stage) && keys.includes(other.item.key));
}

/** Whether a job may be stacked on `parent` now: the parent has its pull request and the chain stays within the limit. */
function stackableOn(ctx: EngineCtx, parent: FactoryJob): boolean {
  return parent.stage === 'merged' || (parent.stage === 'pr-ready' && chainLength(ctx, parent) < MAX_STACK);
}

/** The parent a job is linked to: null when it has none, undefined when the link points to a job that is not there. */
function linkedParent(ctx: EngineCtx, job: FactoryJob): FactoryJob | null | undefined {
  if (job.parentJobId === undefined) return null;
  return ctx.deps.store.getJob(job.projectId, job.parentJobId) ?? undefined;
}

/** Whether the job still waits: several open parents, a parent it may not be stacked on yet, or a job on the same paths. */
function stillWaits(ctx: EngineCtx, job: FactoryJob, parent: FactoryJob | undefined, open: FactoryJob[]): boolean {
  if (open.length > 1 || (parent !== undefined && !stackableOn(ctx, parent))) return true;
  return job.resumeStage === 'build' && overlapping(ctx, job) !== undefined;
}

/** What a queued job that waits for other jobs does now: wait, go on (in its stage, linked to its one parent) or go to a person. */
function waitVerdict(ctx: EngineCtx, job: FactoryJob): Wait {
  const linked = linkedParent(ctx, job);
  if (linked === undefined) return WAIT;
  if (linked !== null && (linked.stage === 'rejected' || linked.stage === 'stopped')) return { kind: 'dependency', parent: linked };
  const open = linked === null ? openParents(ctx, job, job.dependsOn) : [];
  const parent = linked ?? open.at(0);
  if (stillWaits(ctx, job, parent, open)) return WAIT;
  return { kind: 'go', patch: linked === null && parent !== undefined ? { parentJobId: parent.id } : {} };
}

/** A job past the queue whose parent was rejected or stopped goes to a person, and no longer counts as stacked. */
async function dependencyGone(run: Run, job: FactoryJob): Promise<boolean> {
  const parent = job.parentJobId === undefined ? null : run.ctx.deps.store.getJob(job.projectId, job.parentJobId);
  if (parent?.stage !== 'rejected' && parent?.stage !== 'stopped') return false;
  const question = `The job this one is stacked on was ${parent.stage}: ${parent.item.title}.`;
  await commit(run, job, { kind: 'dependency', t: needsHuman(job, 'dependency', question), drop: ['parentJobId'] });
  return true;
}

/**
 * Before a build round of a stacked job: the branch of its parent comes into its own. A conflict stays in the worktree for the
 * builder, twice at most for a job; then, or when the merge fails for another reason, the move to a person comes back.
 */
async function mergeParent(run: Run, job: FactoryJob): Promise<Moved | null> {
  const { ctx } = run;
  const { gitOps, repoOf } = ctx.deps;
  const parent = stackedParent(ctx, job);
  // A merge that is open already is an earlier conflict the builder has not finished.
  if (parent?.branch === undefined || (await gitOps.openMerge(treeOf(job))) !== null) return null;
  const remote = (await repoOf(job.folder)) !== null;
  if (remote) await gitOps.fetch(job.folder, [parent.branch]);
  const keep = hasMergeRound(ctx, job);
  const merged = await gitOps.merge(treeOf(job), `${remote ? 'origin/' : ''}${parent.branch}`, { keep });
  if (merged.ok) return null;
  ctx.deps.files.write(job.projectId, job.id, 'merge-conflict.log', `${merged.conflict}\n`);
  if (merged.files !== undefined) {
    await commit(run, job, { kind: 'merge', patch: mergeRoundTaken(ctx, job), data: { parent: true, files: merged.files } });
    return null;
  }
  return needsHuman(job, 'merge', 'The branch of the job this one is stacked on has changes that conflict with this branch. The details are in merge-conflict.log.');
}

export { dependencyGone, holdForOverlap, holdStopped, mergeParent, stackableOn, waitVerdict };
