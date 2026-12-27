// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// builder-watch.ts: how the engine looks around a build. Before it, the branches and tags of the remote are read, and for an
// OpenCode builder the git config and the hooks (builder-guard.ts). After it, whatever the builder did that it may not stops the
// job for a person, also one a person stopped meanwhile. What the OpenCode build started from is saved on the job until it has
// been checked, so a build the app did not see end (it closed) is checked before anything else runs.

import type { FactoryJob, StageProvider } from '../../common/factory/types';
import { gitFingerprint, remoteTouched } from './builder-guard';
import type { Watched } from './builder-guard';
import { apply, baseRefFor, commit, currentJob, needsHuman, outdated, treeOf } from './engine-core';
import type { EngineCtx, Run } from './engine-core';

const SAFETY_QUESTION = 'A branch or a tag on the remote changed while the builder ran, and it holds a commit of the job branch. Check what was pushed before anything else runs.';
const CONFIG_QUESTION = 'The git config or the hooks of the repository changed while the builder ran. Check them before anything else runs: git runs what they name.';
const REMOTE_QUESTION = 'On the remote, the job branch changed or a branch or tag was deleted while the builder ran, and the builder does not push. Check the remote before anything else runs.';

/** How the repository looked before a build: its branches and tags on the remote, and for an OpenCode builder its git config and hooks. */
interface Snapshot {
  /** The repository on GitHub and its branches and tags; none for a folder with no remote. */
  remote: { repo: string; refs: Record<string, string> } | null;
  config: string | null;
}

/** The branch of the job: the one it names, or the one its id gives. */
function branchOf(job: FactoryJob): string {
  return job.branch ?? `job/${job.id}`;
}

/** The job stops for a person; a baseline it has is kept and marked, so the worktree of a rejected job is not removed with git. */
function stopFor(job: FactoryJob, question: string, cost: number) {
  const base = job.builderBaseline;
  return {
    kind: 'build',
    t: needsHuman(job, 'safety', question),
    cost,
    data: { status: 'PUSHED' },
    ...(base === undefined ? {} : { patch: { builderBaseline: { ...base, reported: true } } }),
  };
}

/** What changed since a build that was never checked began, as the question to stop with; null when nothing did. */
async function sinceUnchecked(ctx: EngineCtx, job: FactoryJob): Promise<string | null> {
  const base = job.builderBaseline;
  if (base === undefined || base.reported === true) return null;
  // The config by reading files alone, before the remote is asked through git.
  if (job.worktree !== undefined && gitFingerprint(job.worktree) !== base.config) return CONFIG_QUESTION;
  if (base.branch === undefined) return null;
  const refs = await ctx.deps.gitOps.remoteRefs(job.folder);
  return (refs[`refs/heads/${branchOf(job)}`] ?? null) === base.branch ? null : REMOTE_QUESTION;
}

/** True when the job stopped because a build that was never checked left something behind. */
async function leftBroken(run: Run, job: FactoryJob): Promise<boolean> {
  const question = await sinceUnchecked(run.ctx, job);
  if (question === null) return false;
  run.ctx.deps.log(`factory: ${job.id}: ${question}`);
  await commit(run, job, stopFor(job, question, 0));
  return true;
}

/** How the repository is before this build; an OpenCode one also saves it on the job, and another builder drops an old one. */
async function watchBuild(run: Run, job: FactoryJob, provider: StageProvider): Promise<Snapshot> {
  const { deps } = run.ctx;
  const repo = await deps.repoOf(job.folder);
  const remote = repo === null ? null : { repo, refs: await deps.gitOps.remoteRefs(job.folder) };
  const config = provider === 'opencode' ? gitFingerprint(treeOf(job)) : null;
  if (config !== null) {
    const branch = remote === null ? {} : { branch: remote.refs[`refs/heads/${branchOf(job)}`] ?? null };
    await commit(run, job, { kind: 'session', patch: { builderBaseline: { config, ...branch } }, silent: true });
  } else if (job.builderBaseline !== undefined) {
    await commit(run, job, { kind: 'session', drop: ['builderBaseline'], silent: true });
  }
  return { remote, config };
}

/** The branches and tags of the remote that point elsewhere than before (ref and commit), the job branch itself left out. */
function movedRefs(before: Record<string, string>, after: Record<string, string>, own: string): [string, string][] {
  return Object.entries(after).filter(([ref, oid]) => ref !== own && before[ref] !== oid);
}

/** A branch or a tag of the remote (the job branch apart) moved while the builder ran, to a commit the job branch holds: the builder pushed. */
async function pushedOffBranch(ctx: EngineCtx, job: FactoryJob, before: Record<string, string>): Promise<boolean> {
  const { gitOps } = ctx.deps;
  const after = await gitOps.remoteRefs(job.folder);
  const moved = movedRefs(before, after, `refs/heads/${branchOf(job)}`);
  if (moved.length === 0) return false;
  await gitOps.fetch(
    job.folder,
    moved.map(([ref]) => ref),
  );
  const held = await Promise.all(moved.map(([, oid]) => gitOps.isAncestor(treeOf(job), oid, 'HEAD')));
  return held.some(Boolean);
}

async function watchedOf(ctx: EngineCtx, job: FactoryJob, repo: string): Promise<Watched> {
  const { deps } = ctx;
  return {
    repoDir: job.folder,
    worktree: treeOf(job),
    branch: branchOf(job),
    baseBranch: job.baseBranch,
    baseRef: await baseRefFor(deps, job),
    others: deps.store
      .listJobs(job.projectId)
      .filter((other) => other.id !== job.id)
      .map(branchOf),
    mergedPr: (branch: string, oid: string) => deps.github.mergedPr(repo, branch, oid),
  };
}

/** What the builder did that it may not, as the question the job stops with; null when it did none of it. */
async function brokenBy(ctx: EngineCtx, job: FactoryJob, before: Snapshot): Promise<string | null> {
  // First, and by reading files alone: a changed config or hook must not meet a git command.
  if (before.config !== null && gitFingerprint(treeOf(job)) !== before.config) return CONFIG_QUESTION;
  if (before.remote === null) return null;
  const { repo, refs } = before.remote;
  if (await pushedOffBranch(ctx, job, refs)) return SAFETY_QUESTION;
  if (before.config === null) return null;
  return (await remoteTouched(ctx.deps.gitOps, await watchedOf(ctx, job, repo), refs)) ? REMOTE_QUESTION : null;
}

/** The build was checked and broke nothing: what it started from is no longer needed. */
function checkedBuild(run: Run, job: FactoryJob): void {
  const now = currentJob(run.ctx, job);
  if (now.builderBaseline !== undefined) apply(run.ctx, now, { kind: 'session', drop: ['builderBaseline'], silent: true });
}

/**
 * The builder did what it may not (whatever its answer was): the job waits for a person. Also when a person wrote to it
 * meanwhile, which starts the next build by itself (that one would take what was pushed for the state of the remote, and nobody
 * would hear of it), and, for an OpenCode builder, when a person stopped it, which a retry would go on from.
 */
async function reportBroken(run: Run, job: FactoryJob, question: string, cost: number): Promise<void> {
  run.ctx.deps.log(`factory: ${job.id}: ${question === SAFETY_QUESTION ? 'the remote received a commit of the job branch outside its branch' : question}`);
  const now = currentJob(run.ctx, job);
  const change = stopFor(now, question, cost);
  if (!outdated(run)) await commit(run, job, change);
  // A stop is overruled for the OpenCode builder only, the one with a baseline on the job.
  else if (now.stage === 'build' || (now.stage === 'stopped' && now.builderBaseline !== undefined)) apply(run.ctx, now, change);
}

export { branchOf, brokenBy, checkedBuild, leftBroken, reportBroken, watchBuild };
