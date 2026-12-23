// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The first steps of a job: intake, spec (with the worktree it needs) and, after the build, review and approval.
// A step runs one stage, then moves the job on through `commit`; an error it throws becomes needs-human / error.
import fs from 'fs';
import path from 'path';
import { mandatoryEscalations } from '../../common/factory/escalation';
import type { ApproveOutput, ReviewFinding } from '../../common/factory/outputs';
import { routeReviewers } from '../../common/factory/route';
import type { FactoryJob, FactoryLevel } from '../../common/factory/types';
import { FINAL_STAGES } from '../../common/factory/transitions';
import { checkBaseAhead } from './engine-base';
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
import { delicateFile } from './engine-notices';
import { writeDecisions } from './decisions';
import { mergeNote } from './engine-cap';
import { stageOpts } from './engine-fallback';
import { alive } from './engine-guard';
import type { StageRunner } from './engine-types';
import { askedUntil } from './engine-questions';
import { withRepeats } from './engine-repeats';
import { writeFindings } from './engine-rounds';
import { addParts } from './engine-split';
import { hasSubmodules } from './folder-detect';
import { killGroup } from './kill-group';
import { dependencyGone, holdForOverlap, stackableOn } from './engine-wait';
import { publicText, questionComment } from './engine-text';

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

/** The questions of an issue, asked on the issue. */
async function askOnIssue(ctx: EngineCtx, job: FactoryJob): Promise<void> {
  if (job.item.source !== 'issue') return;
  const { deps } = ctx;
  await guard(ctx, `comment on issue ${job.item.id}`, async () => {
    const repo = await deps.repoOf(job.folder);
    if (repo === null) return;
    await deps.github.commentIssue(repo, Number(job.item.id), questionComment(String(job.question)));
  });
}

async function intakeStep(run: Run, job: FactoryJob): Promise<void> {
  const { ctx } = run;
  writeDecisions(ctx.deps, job);
  const { output, outcome, costUsd } = await ctx.deps.stages.intake(job, stageOpts(run, job));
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
  let silent = false;
  if (t.stage === 'needs-info') {
    const asked = askedUntil(ctx, job, t, output);
    ({ t, silent } = asked);
    patch = { ...patch, ...asked.patch };
  }
  const parents = t.stage === 'spec' ? parentsOf(ctx, job, output.dependsOn) : [];
  if (parents.length > 0) {
    const stacked = afterParents(ctx, job, parents, t);
    t = stacked.t;
    patch = { ...patch, ...stacked.patch };
  }
  const next = await commit(run, job, { kind: 'intake', t, patch, cost: costUsd, data: { decision: output.decision }, silent });
  if (next.stage === 'needs-info' && !silent) await askOnIssue(ctx, next);
  if (output.decision === 'ACCEPT') await addParts(ctx, next, output.rest);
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
  let failure: { error: unknown } | null = null;
  try {
    const result = await ctx.deps.setupWorktree(job, killOpts(run));
    if ('error' in result) failure = { error: new Error(result.error) };
    else ctx.deps.files.write(job.projectId, job.id, SETUP_MARKER, markerText(treeDir(ctx, job)));
  } catch (err) {
    failure = { error: err };
  }
  if (failure === null) return;
  // A stopped or rejected job keeps its worktree: a person who rejects it has it removed.
  alive(run);
  await removeTree(ctx, job);
  apply(ctx, job, { kind: 'worktree-removed', drop: ['worktree', 'branch'], silent: true });
  throw failure.error;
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
    if (job.worktree !== undefined) await guard(ctx, `forget the code graph of ${job.worktree}`, async () => { await graph.forget(String(job.worktree)); });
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

/** The spec, and beside it (it only reads) the checks of the base branch, so the build does not wait for them later. */
async function specBesideBase(run: Run, job: FactoryJob): Promise<Awaited<ReturnType<StageRunner['spec']>>> {
  const group = killGroup();
  killOpts(run).onKill?.(group.killAll);
  const opts = { onKill: group.add };
  const base = checkBaseAhead(run, job, { opts, stopped: group.killed });
  try {
    return await run.ctx.deps.stages.spec(job, { ...stageOpts(run, job), ...opts });
  } catch (err) {
    // A spec that failed leaves the job to a person: the checks have nobody to run for.
    group.killAll();
    throw err;
  } finally {
    await base;
  }
}

async function specStep(run: Run, job: FactoryJob): Promise<void> {
  if (await dependencyGone(run, job)) return;
  const ready = job.worktree === undefined || !setupDone(run.ctx, job) ? await createWorktree(run, job) : job;
  const { outcome, output, costUsd } = await specBesideBase(run, ready);
  const { touches } = output;
  // Where the spec leads depends on the level the job has now: a person may have lowered it while the spec was written.
  const level = currentJob(run.ctx, ready).level;
  const t = holdForOverlap(run.ctx, { ...ready, touches }, outcomeMove(run.ctx, { ...ready, level }, outcome));
  await commit(run, ready, { kind: 'spec', t, patch: { touches }, cost: costUsd });
}

async function reviewStep(run: Run, job: FactoryJob): Promise<void> {
  if (await dependencyGone(run, job)) return;
  const looked = job.reviewers.ux !== undefined || job.reviewers.ui !== undefined;
  const shots = looked ? await run.ctx.deps.takeShots(job, killOpts(run)) : null;
  if (outdated(run)) return;
  const { outcome, outputs, costUsd } = await run.ctx.deps.stages.review(job, { ...stageOpts(run, job), ...(shots === null ? {} : { shots }) });
  const reviews = Object.fromEntries(Object.entries(outputs).map(([role, review]) => [role, review.verdict]));
  await commit(run, job, {
    kind: 'review',
    t: outcomeMove(run.ctx, job, withRepeats(run.ctx, job, outcome, outputs)),
    patch: { reviews },
    cost: costUsd,
    data: { reviews },
  });
}

/**
 * The level a job is approved at, and why it is lower than the one it asked for: merging alone needs a GitHub remote and
 * the consent as it is now (the job and the settings are read again: the consent may have been taken back
 * while the approver ran).
 */
async function levelFor(ctx: EngineCtx, job: FactoryJob): Promise<{ level: FactoryLevel; note?: string }> {
  const { level } = currentJob(ctx, job);
  if (level !== 'merge') return { level };
  const note = await mergeNote(ctx, job);
  return note === null ? { level } : { level: 'pr', note };
}

/** What the change touches that is worth a person's eyes: it sends the change to one whatever the approver said, but at the level that merges alone, where the notice of the merge names it. */
async function mandatoryReasons(ctx: EngineCtx, job: FactoryJob): Promise<string[]> {
  const worktree = treeOf(job);
  const base = await baseRefFor(ctx.deps, job);
  const { gitOps } = ctx.deps;
  const [changes, pkg, moved] = await Promise.all([
    gitOps.changes(worktree, base),
    gitOps.packageChanges(worktree, base),
    gitOps.submoduleChanges(worktree, base),
  ]);
  return mandatoryEscalations(changes, { ...pkg, submodules: moved.length > 0 }, folderOf(ctx, job));
}

/** What the approver sends back to the builder. */
interface SentBack {
  decision: 'UNMET' | 'SENT-BACK';
  summary: string;
  findings: ReviewFinding[];
  outcome: Parameters<typeof outcomeMove>[2];
}

const unmetFindings = (unmet: ApproveOutput['acceptance']): ReviewFinding[] =>
  unmet.map(({ criterion, how }) => ({ where: criterion, problem: `Not met: ${how}`, fix: 'Meet the criterion, and give the evidence that shows it.' }));

/** An approval that says a criterion is not met is no approval. */
const notMet = (unmet: ApproveOutput['acceptance']): SentBack => ({
  decision: 'UNMET',
  summary: 'The approver found acceptance criteria that are not met.',
  findings: unmetFindings(unmet),
  outcome: { stage: 'approve', decision: 'APPROVE', unmet: unmet.map(({ criterion }) => criterion) },
});

/** What the approver of a job that merges alone does not let through: nobody is asked, so it is work for the builder. */
function refused(output: ApproveOutput, unmet: ApproveOutput['acceptance'], outcome: SentBack['outcome']): SentBack {
  const problem = output.forHuman.trim() || output.why.trim() || 'The approver gave no reason.';
  return {
    decision: 'SENT-BACK',
    summary: 'The approver did not let the change through, and nobody is asked at this level.',
    findings: [...unmetFindings(unmet), { where: 'The whole change', problem, fix: 'Put it right. Where it is a choice, take the one that fits the spec and is the easiest to undo, and say in the summary which one you took.' }],
    outcome,
  };
}

/** Another round of the builder with what the approver found, or a person when no round is left. */
async function sendBack(run: Run, job: FactoryJob, { decision, summary, findings, outcome }: SentBack, costUsd: number): Promise<void> {
  const { ctx } = run;
  writeFindings(ctx, job, 'approver', { summary, findings });
  await commit(run, job, { kind: 'approve', t: outcomeMove(ctx, job, outcome), cost: costUsd, data: { decision } });
}

/** What a change that merges alone touches is kept with its round, for the notice of the merge. */
function keepDelicate(ctx: EngineCtx, job: FactoryJob, reasons: string[]): void {
  if (reasons.length > 0) ctx.deps.files.write(job.projectId, job.id, delicateFile(job), `${reasons.join('\n')}\n`);
}

/** What the approver of a job at `level` sends back to the builder, or null: criteria that are not met, and any no where nobody is asked. */
function sentBack(output: ApproveOutput, outcome: SentBack['outcome'], level: FactoryLevel): SentBack | null {
  const unmet = output.acceptance.filter(({ met }) => !met);
  if (output.decision === 'ESCALATE') return level === 'merge' ? refused(output, unmet, outcome) : null;
  return unmet.length > 0 ? notMet(unmet) : null;
}

/** The question of an approved change that needs a person, or null; a job that merges alone asks nobody, and keeps what it touches for the notice of the merge. */
async function personNeeded(ctx: EngineCtx, job: FactoryJob, level: FactoryLevel): Promise<string | null> {
  const reasons = await mandatoryReasons(ctx, job);
  if (level === 'merge') keepDelicate(ctx, job, reasons);
  if (level === 'merge' || reasons.length === 0) return null;
  return `This change needs a person: ${reasons.map((reason) => reason.replace(/\.$/, '')).join('; ')}.`;
}

async function approveStep(run: Run, job: FactoryJob): Promise<void> {
  if (await dependencyGone(run, job)) return;
  const { ctx } = run;
  const { output, outcome, costUsd } = await ctx.deps.stages.approve(job, stageOpts(run, job));
  const { level, note } = await levelFor(ctx, job);
  const back = sentBack(output, outcome, level);
  if (back !== null) return sendBack(run, { ...job, level }, back, costUsd);
  const question = output.decision === 'APPROVE' ? await personNeeded(ctx, job, level) : null;
  const verdict = question === null ? outcome : { stage: 'approve' as const, decision: 'ESCALATE' as const, question };
  const moved = outcomeMove(ctx, { ...job, level }, verdict);
  const t = note !== undefined && moved.stage === 'pr-ready' ? { ...moved, question: note } : moved;
  await commit(run, job, { kind: 'approve', t, cost: costUsd, data: { decision: question === null ? output.decision : 'ESCALATE' } });
}

export { approveStep, intakeStep, reviewStep, specStep };
