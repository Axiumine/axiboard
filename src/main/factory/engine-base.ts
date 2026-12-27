// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The base branch must pass its own checks before a job builds on it: on a branch that is red already, every job would spend its
// rounds on a fault that is not its own. The check command runs once for each commit of the branch, in the new worktree of the
// first job that starts from it (beside the spec, which only reads), and the answer is kept. When it fails twice in a row the jobs
// that have built nothing yet wait in the queue, with one notice, until the branch moves or a person starts one anyway.
import { rulesOf } from '../../../shared/src/factory-rules';
import type { FactoryJob } from '../../common/factory/types';
import { fieldsOf } from '../../common/unknown-values';
import type { EngineCtx, Run } from './engine-core';
import { apply, baseRefFor, commit, currentJob, folderOf, guard, jobKey, moveTo, outdated, stackedParent, treeOf } from './engine-core';
import { recovered } from './engine-rounds';
import { repairsBase } from './engine-todos';
import type { StageOpts } from './engine-types';
import { effectiveCheck } from './folder-detect';

/** How often the engine looks whether a red base branch moved. */
const MOVED_MS = 60_000;

/** What the checks said of a commit of the base branch, and the command that said it. */
interface BaseResult {
  commit: string;
  command: string;
  pass: boolean;
  /** The person was told that jobs wait for it. */
  told?: boolean;
}

const noteKey = (job: FactoryJob): string => `base\0${job.folder}\0${job.baseBranch}`;
const commandOf = (ctx: EngineCtx, job: FactoryJob): string => effectiveCheck(folderOf(ctx, job).checkCommand, job.folder).command;

/** What is known of the base branch of the job, when it was the same command that said it. */
function knownBase(ctx: EngineCtx, job: FactoryJob): BaseResult | null {
  const { commit: at, command, pass, told } = fieldsOf(ctx.deps.store.note(job.projectId, noteKey(job)));
  if (typeof at !== 'string' || typeof pass !== 'boolean' || command !== commandOf(ctx, job)) return null;
  return { commit: at, command, pass, told: told === true };
}

/** The commit of the base branch the worktree of a job is at; null when there is nothing to check: the project does not ask for it, the job builds on another job, or has commits of its own, or its folder has no command. */
async function baseCommit(ctx: EngineCtx, job: FactoryJob): Promise<string | null> {
  if (!rulesOf(ctx.deps.store.settings(job.projectId)).checkBase || stackedParent(ctx, job) !== undefined || commandOf(ctx, job) === '') return null;
  const { gitOps } = ctx.deps;
  const own = await gitOps.commitMessages(treeOf(job), await baseRefFor(ctx.deps, job));
  // A builder that was cut short may have left changes: the checks would judge those.
  return own.length > 0 || !(await gitOps.isClean(treeOf(job))) ? null : gitOps.head(treeOf(job));
}

/** The checks on the base commit, twice when the first run fails (a test may be unstable); null when the run was stopped. */
async function gateBase(ctx: EngineCtx, job: FactoryJob, opts: StageOpts, stopped: () => boolean): Promise<boolean | null> {
  for (let attempt = 0; attempt < 2; attempt += 1) {
    const { report, log } = await ctx.deps.runGate(job, 'base', opts);
    if (stopped()) return null;
    ctx.deps.files.write(job.projectId, job.id, 'base-checks.log', log);
    if (report.pass) return true;
  }
  return false;
}

/** The answer for one commit: the one that is known, the one another job is waiting for now, or a new run. */
async function checkCommit(ctx: EngineCtx, job: FactoryJob, at: string, how: { opts: StageOpts; stopped: () => boolean }): Promise<BaseResult | null> {
  const known = knownBase(ctx, job);
  if (known?.commit === at) return known;
  const key = `${job.projectId}\0${noteKey(job)}\0${at}`;
  // The run of another job that was stopped says nothing: this one then runs its own.
  if (ctx.baseRuns.has(key)) {
    await ctx.baseRuns.get(key);
    return how.stopped() ? null : checkCommit(ctx, job, at, how);
  }
  const run = (async () => {
    const pass = await gateBase(ctx, job, how.opts, how.stopped);
    return pass === null ? null : { commit: at, command: commandOf(ctx, job), pass };
  })();
  ctx.baseRuns.set(
    key,
    run.then(
      () => undefined,
      () => undefined,
    ),
  );
  try {
    const result = await run;
    if (result !== null) ctx.deps.store.saveNote(job.projectId, noteKey(job), result);
    return result;
  } finally {
    ctx.baseRuns.delete(key);
  }
}

/** Runs the checks of the base branch for a job that is about to have its spec, so that its build does not wait for them; a failure to run them is only logged. */
async function checkBaseAhead(run: Run, job: FactoryJob, how: { opts: StageOpts; stopped: () => boolean }): Promise<void> {
  if (job.level === 'spec') return;
  await guard(run.ctx, `the checks of the base branch for ${job.id}`, async () => {
    const at = await baseCommit(run.ctx, job);
    if (at !== null) await checkCommit(run.ctx, job, at, how);
  });
}

/** One notice for all the jobs that wait for a base branch. */
function tellOnce(ctx: EngineCtx, job: FactoryJob, result: BaseResult): void {
  if (result.told === true) return;
  ctx.deps.store.saveNote(job.projectId, noteKey(job), { ...result, told: true });
  ctx.deps.notifyProject(job.projectId, `The checks fail on ${job.baseBranch} itself (${result.commit.slice(0, 7)}): new jobs wait until it moves. The job that repairs it can be started anyway.`);
}

/** The branch moved since the job last waited for it: the worktree, which holds nothing of the job yet, follows. */
async function followBase(ctx: EngineCtx, job: FactoryJob): Promise<void> {
  if (currentJob(ctx, job).recovery?.redBase === undefined) return;
  const { gitOps, repoOf } = ctx.deps;
  if ((await repoOf(job.folder)) !== null) await gitOps.fetch(job.folder, [job.baseBranch]);
  await gitOps.merge(treeOf(job), await baseRefFor(ctx.deps, job));
}

/** Whether the first build of a job has to wait because the base branch fails its own checks: the job goes back to the queue. */
async function heldByRedBase(run: Run, job: FactoryJob, opts: StageOpts): Promise<boolean> {
  const { ctx } = run;
  if (job.round > 1 || currentJob(ctx, job).recovery?.anyway === true || repairsBase(ctx, job)) return false;
  await followBase(ctx, job);
  const at = await baseCommit(ctx, job);
  if (at === null) return false;
  const result = await checkCommit(ctx, job, at, { opts, stopped: () => outdated(run) });
  if (result === null || result.pass) return false;
  const question = `The checks fail on ${job.baseBranch} itself (${at.slice(0, 7)}). This job waits until the branch moves; start it anyway if it is the one that repairs it.`;
  await commit(run, job, {
    kind: 'red-base',
    t: { ...moveTo(job, 'queued'), resumeStage: 'build', question },
    patch: { waitsFor: 'base', ...recovered(ctx, job, { redBase: at }) },
    data: { commit: at },
  });
  tellOnce(ctx, job, result);
  return true;
}

type Known = string | null | undefined;
/** Whether two commits are one, when either may not be known. */
const sameCommit = (a: Known, b: Known): boolean => a === b;

/** Whether the base branch is elsewhere than when the job started to wait for it, its checks are another command now, or nobody asks for them any more. */
async function baseMoved(ctx: EngineCtx, job: FactoryJob): Promise<boolean> {
  if (!rulesOf(ctx.deps.store.settings(job.projectId)).checkBase || knownBase(ctx, job) === null) return true;
  const { gitOps, repoOf } = ctx.deps;
  const head = (await repoOf(job.folder)) === null ? await gitOps.resolveRef(job.folder, `refs/heads/${job.baseBranch}`) : await gitOps.remoteHead(job.folder, job.baseBranch);
  return !sameCommit(head, job.recovery?.redBase);
}

/** Once a minute: the jobs whose base branch moved stop waiting for it, and go on when a slot is free. */
async function releaseBases(ctx: EngineCtx, projectId: string): Promise<void> {
  const now = ctx.deps.now().getTime();
  for (const job of ctx.deps.store.listJobs(projectId)) {
    const key = `base\0${jobKey(job)}`;
    if (job.stage !== 'queued' || job.waitsFor !== 'base' || now - (ctx.reconciled.get(key) ?? 0) < MOVED_MS) continue;
    ctx.reconciled.set(key, now);
    await guard(ctx, `base branch of ${job.id}`, async () => {
      if (await baseMoved(ctx, job)) apply(ctx, job, { kind: 'base-moved', drop: ['waitsFor', 'question'], silent: true });
    });
  }
}

export { checkBaseAhead, heldByRedBase, releaseBases };
