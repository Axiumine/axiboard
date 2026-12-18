// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The first steps of a job: intake, spec (with the worktree it needs) and, after the build, review and approval.
// A step runs one stage, then moves the job on through `commit`; an error it throws becomes needs-human / error.
import fs from 'fs';
import path from 'path';
import { mandatoryEscalations } from '../../common/factory/escalation';
import { routeReviewers } from '../../common/factory/route';
import type { FactoryJob, FactoryLevel } from '../../common/factory/types';
import { FINAL_STAGES } from '../../common/factory/transitions';
import type { EngineCtx, Moved, Run } from './engine-core';
import {
  apply,
  baseRefFor,
  cachedPreflight,
  commit,
  currentJob,
  folderOf,
  guard,
  killOpts,
  moveTo,
  outcomeMove,
  outdated,
  removeTree,
  stackedParent,
  treeOf,
} from './engine-core';
import { diffWasCut } from './diff-cut';
import { alive } from './engine-guard';
import { hasSubmodules } from './folder-detect';
import { dependencyGone, holdForOverlap, stackableOn } from './engine-wait';
import { publicText } from './engine-text';

/** The open jobs of the job's own folder that one of the keys names: what an accepted job builds on (a branch of another repository is not there). */
function parentsOf(ctx: EngineCtx, job: FactoryJob, keys: string[]): FactoryJob[] {
  return ctx.deps.store
    .listJobs(job.projectId)
    .filter((other) => other.id !== job.id && other.folder === job.folder && !FINAL_STAGES.has(other.stage) && keys.includes(other.item.key));
}

/**
 * An accepted job that depends on one open job is linked to it: it waits in queued while that job is built, or while a
 * chain of 3 would be too long, and is stacked on it at pr-ready. With several open parents it waits, linked to none.
 */
function afterParents(ctx: EngineCtx, job: FactoryJob, parents: FactoryJob[], t: Moved): { t: Moved; patch: Partial<FactoryJob> } {
  const linked = parents.length === 1 ? parents.at(0) : undefined;
  const waits = linked === undefined || !stackableOn(ctx, linked);
  return {
    t: waits ? { ...moveTo(job, 'queued'), resumeStage: t.stage } : t,
    patch: linked === undefined ? {} : { parentJobId: linked.id },
  };
}

const ASK_INTRO = 'More information is needed before this can be built:';
const ASK_FALLBACK = 'More information is needed before this can be built. Could you add details?';

/** The questions of an issue, asked on the issue. */
async function askOnIssue(ctx: EngineCtx, job: FactoryJob): Promise<void> {
  if (job.item.source !== 'issue') return;
  const { deps } = ctx;
  await guard(ctx, `comment on issue ${job.item.id}`, async () => {
    const repo = await deps.repoOf(job.folder);
    if (repo === null) return;
    const excerpt = publicText(String(job.question));
    const text = excerpt === '' ? ASK_FALLBACK : `${ASK_INTRO}\n\n${excerpt}`;
    await deps.github.commentIssue(repo, Number(job.item.id), text);
  });
}

async function intakeStep(run: Run, job: FactoryJob): Promise<void> {
  const { ctx } = run;
  const { output, outcome, costUsd } = await ctx.deps.stages.intake(job, killOpts(run));
  let t = outcomeMove(ctx, job, outcome);
  // A rejection keeps the intake's reason on the job, so the card and the drawer can say why.
  if (outcome.stage === 'intake' && outcome.decision === 'REJECT') {
    const why = publicText(output.why);
    if (why !== '') t = { ...t, question: why };
  }
  let patch: Partial<FactoryJob> = {
    risk: output.risk,
    surfaces: output.surfaces,
    reviewers: routeReviewers(output.risk, output.surfaces),
    dependsOn: output.dependsOn,
  };
  const parents = t.stage === 'spec' ? parentsOf(ctx, job, output.dependsOn) : [];
  if (parents.length > 0) {
    const stacked = afterParents(ctx, job, parents, t);
    t = stacked.t;
    patch = { ...patch, ...stacked.patch };
  }
  const next = await commit(run, job, { kind: 'intake', t, patch, cost: costUsd, data: { decision: output.decision } });
  if (next.stage === 'needs-info') await askOnIssue(ctx, next);
}

/** A folder must pass its preflight before a job takes a worktree in it. */
async function requireReady(ctx: EngineCtx, job: FactoryJob): Promise<void> {
  const result = await cachedPreflight(ctx, job.projectId, job.folder);
  if (result.ok) return;
  const failing = result.items.filter((item) => !item.ok).map((item) => item.text);
  throw new Error(`The folder is not ready for the factory: ${failing.join(' ')}`);
}

const SETUP_MARKER = 'setup.json';

/** The worktree directory of a job. */
function treeDir(ctx: EngineCtx, job: FactoryJob): string {
  return path.join(ctx.deps.worktreesRoot, job.projectId, job.id);
}

/** What the marker of a finished setup says: the worktree it ran in. */
function markerText(dir: string): string {
  return `${JSON.stringify({ worktree: dir })}\n`;
}

/** Whether the setup command ran to its end in this job's worktree: a setup that a stop interrupted runs again on retry. */
function setupDone(ctx: EngineCtx, job: FactoryJob): boolean {
  return ctx.deps.files.read(job.projectId, job.id, SETUP_MARKER) === markerText(treeDir(ctx, job));
}

/** The setup command in the new worktree, then its marker; when it fails the worktree is removed again and the job no longer names it. */
async function setUpTree(run: Run, job: FactoryJob): Promise<void> {
  const { ctx } = run;
  try {
    const result = await ctx.deps.setupWorktree(job, killOpts(run));
    if ('error' in result) throw new Error(result.error);
    ctx.deps.files.write(job.projectId, job.id, SETUP_MARKER, markerText(treeDir(ctx, job)));
  } catch (err) {
    // A stopped or rejected job keeps its worktree: a person who rejects it has it removed.
    alive(run);
    await removeTree(ctx, job);
    apply(ctx, job, { kind: 'worktree-removed', drop: ['worktree', 'branch'], silent: true });
    throw err;
  }
}

/** The code graph of a new worktree, when its folder asks for one and there is room: a failure is logged and the job goes on without it. */
async function indexTree(run: Run, job: FactoryJob): Promise<void> {
  const { ctx } = run;
  const { graph } = ctx.deps;
  if (graph === undefined || !folderOf(ctx, job).worktreeGraph) return;
  const maxLive = ctx.deps.store.settings(job.projectId).concurrency;
  await guard(ctx, `code graph of ${job.id}`, async () => {
    const result = await graph.indexWorktree(job, { maxLive, cancelled: () => outdated(run) });
    if (!result.indexed) ctx.deps.log(`factory: no code graph for the worktree of ${job.id}: ${result.reason}`);
  });
  // A job stopped or rejected meanwhile: the graph CBM went on to make has no worktree to belong to (a rejection removed the
  // worktree and forgot the graph before it existed), so it is forgotten again, and the step ends.
  if (outdated(run)) {
    if (job.worktree !== undefined) await guard(ctx, `forget the code graph of ${job.worktree}`, async () => { await graph.forget(job.worktree as string); });
    alive(run);
  }
}

/** The worktree of the job on its branch: the one that is there, the branch's own worktree again, or a new branch. */
async function ensureTree(ctx: EngineCtx, job: FactoryJob, tree: { dir: string; branch: string; from: string }): Promise<void> {
  const { deps } = ctx;
  const { dir, branch, from } = tree;
  if ((await deps.gitOps.worktreeBranch(dir)) === branch) return;
  if ((await deps.gitOps.resolveRef(job.folder, `refs/heads/${branch}`)) !== null) {
    await deps.gitOps.attachWorktree({ repoDir: job.folder, path: dir, branch });
    return;
  }
  const startPoint = (await deps.repoOf(job.folder)) === null ? from : `origin/${from}`;
  await deps.gitOps.addWorktree({ repoDir: job.folder, path: dir, branch, startPoint });
}

/**
 * The submodules of a new worktree are checked out: a worktree of a repository with submodules starts with their folders empty.
 * The job does not name the worktree yet, so a failure removes it (and its branch) here: nobody else would find it.
 */
async function initSubmodules(run: Run, job: FactoryJob, tree: { dir: string; branch: string }): Promise<void> {
  const { ctx } = run;
  if (!hasSubmodules(tree.dir)) return;
  try {
    await ctx.deps.gitOps.initSubmodules(tree.dir);
  } catch (err) {
    await removeTree(ctx, { ...job, worktree: tree.dir, branch: tree.branch });
    throw err;
  }
}

/**
 * A worktree on the branch of the job, from the parent's branch or the base (on the remote when there is one). It can be
 * run again after a crash: what is there is used, and the job names it before the setup command runs.
 */
async function createWorktree(run: Run, job: FactoryJob): Promise<FactoryJob> {
  const { ctx } = run;
  const { deps } = ctx;
  await requireReady(ctx, job);
  const repo = await deps.repoOf(job.folder);
  const from = stackedParent(ctx, job)?.branch ?? job.baseBranch;
  const dir = treeDir(ctx, job);
  const branch = `job/${job.id}`;
  fs.mkdirSync(path.dirname(dir), { recursive: true });
  if (repo !== null) await deps.gitOps.fetch(job.folder, [...new Set([job.baseBranch, from])]);
  await ensureTree(ctx, job, { dir, branch, from });
  await initSubmodules(run, job, { dir, branch });
  const saved = await commit(run, job, { kind: 'worktree', patch: { worktree: dir, branch }, data: { branch } });
  if (!setupDone(ctx, saved)) {
    await setUpTree(run, saved);
    await indexTree(run, saved);
  }
  return saved;
}

async function specStep(run: Run, job: FactoryJob): Promise<void> {
  if (await dependencyGone(run, job)) return;
  const ready = job.worktree === undefined || !setupDone(run.ctx, job) ? await createWorktree(run, job) : job;
  const { outcome, output, costUsd } = await run.ctx.deps.stages.spec(ready, killOpts(run));
  const { touches } = output;
  // Where the spec leads depends on the level the job has now: a person may have lowered it while the spec was written.
  const level = currentJob(run.ctx, ready).level;
  const t = holdForOverlap(run.ctx, { ...ready, touches }, outcomeMove(run.ctx, { ...ready, level }, outcome));
  await commit(run, ready, { kind: 'spec', t, patch: { touches }, cost: costUsd });
}

async function reviewStep(run: Run, job: FactoryJob): Promise<void> {
  if (await dependencyGone(run, job)) return;
  const { outcome, outputs, costUsd } = await run.ctx.deps.stages.review(job, killOpts(run));
  const reviews = Object.fromEntries(Object.entries(outputs).map(([role, review]) => [role, review.verdict]));
  await commit(run, job, {
    kind: 'review',
    t: outcomeMove(run.ctx, job, outcome),
    patch: { reviews },
    cost: costUsd,
    data: { reviews },
  });
}

/**
 * The level a job is approved at: merging alone needs GitHub, a preflight that allows it, and the consent as it is now (the
 * job and the settings are read again: the consent may have been taken back while the approver ran).
 */
async function levelFor(ctx: EngineCtx, job: FactoryJob): Promise<FactoryLevel> {
  const { level } = currentJob(ctx, job);
  if (level !== 'merge') return level;
  if (ctx.deps.store.settings(job.projectId).mergeConsentAt === undefined) return 'pr';
  if ((await ctx.deps.repoOf(job.folder)) === null) return 'pr';
  const preflight = await cachedPreflight(ctx, job.projectId, job.folder);
  return preflight.maxLevel === 'merge' ? 'merge' : 'pr';
}

/** The rules of the engine that send a change to a person whatever the approver said. */
async function mandatoryReasons(ctx: EngineCtx, job: FactoryJob): Promise<string[]> {
  const worktree = treeOf(job);
  const base = await baseRefFor(ctx.deps, job);
  const { gitOps } = ctx.deps;
  const [changes, pkg, moved] = await Promise.all([
    gitOps.changes(worktree, base),
    gitOps.packageChanges(worktree, base),
    gitOps.submoduleChanges(worktree, base),
  ]);
  return mandatoryEscalations(changes, { ...pkg, submodules: moved.length > 0 });
}

const CUT_NOTE =
  'The diff the reviewers read was cut, so the engine does not merge this job on its own. Look at the whole change before you merge.';

/** The level the approval takes effect at, and the note when a cut diff held the job back from merging alone. */
async function approvedAt(ctx: EngineCtx, job: FactoryJob): Promise<{ level: FactoryLevel; note?: string }> {
  const level = await levelFor(ctx, job);
  const cut = diffWasCut(ctx.deps.files.read(job.projectId, job.id, `round-${job.round}/diff.patch`));
  return level === 'merge' && cut ? { level: 'pr', note: CUT_NOTE } : { level };
}

async function approveStep(run: Run, job: FactoryJob): Promise<void> {
  if (await dependencyGone(run, job)) return;
  const { ctx } = run;
  const { output, outcome, costUsd } = await ctx.deps.stages.approve(job, killOpts(run));
  const reasons = output.decision === 'APPROVE' ? await mandatoryReasons(ctx, job) : [];
  const verdict =
    reasons.length === 0
      ? outcome
      : {
          stage: 'approve' as const,
          decision: 'ESCALATE' as const,
          question: `This change needs a person: ${reasons.map((reason) => reason.replace(/\.$/, '')).join('; ')}.`,
        };
  const { level, note } = await approvedAt(ctx, job);
  const moved = outcomeMove(ctx, { ...job, level }, verdict);
  const t = note !== undefined && moved.stage === 'pr-ready' ? { ...moved, question: note } : moved;
  await commit(run, job, { kind: 'approve', t, cost: costUsd, data: { decision: reasons.length === 0 ? output.decision : 'ESCALATE' } });
}

export { approveStep, intakeStep, reviewStep, specStep };
