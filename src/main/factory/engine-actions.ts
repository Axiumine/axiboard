// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What a person does through the tab to jobs: queue work, answer or redirect a job, reject or stop it, stop everything.
// Each returns `{ ok }` or `{ error }` with a reason in plain words; none throws. The consents and the settings are in
// engine-settings.ts.
import { afterHuman, FINAL_STAGES, RUNNING_STAGES } from '../../common/factory/transitions';
import type { FactoryJob, FactoryLevel, FactorySettings, HumanAction, WorkItem } from '../../common/factory/types';
import { withoutBreaker } from './engine-breaker';
import { jobLeft } from './engine-budget';
import { jobId } from '../../common/factory/work-item';
import { rememberDecision } from './decisions';
import type { EngineCtx, Moved } from './engine-core';
import { apply, guard, interruptKey, jobKey, messageOf, removeTree, rounds } from './engine-core';
import { baseBranchFor } from './engine-folders';
import { questionAlone } from './engine-questions';
import { recovered } from './engine-rounds';
import { lessonsKey } from './engine-todos';
import { publicText } from './engine-text';
import type { Done } from './engine-types';
import { holdForOverlap, holdStopped } from './engine-wait';

type Enqueued = { ok: true; jobs: string[] } | { error: string };

interface EnqueueOpts {
  level?: FactoryLevel;
  /** The autopilot's: refuse an issue that is not trusted when it is read again (it was changed after it was labeled). */
  requireTrusted?: boolean;
  /** The folder every job works in: it wins over the folder of the item and the project's default. */
  folder?: string;
}

/** One request to queue work: the keys it took, so that it lets go of them and no others. */
interface Request {
  projectId: string;
  keys: string[];
  opts: EnqueueOpts;
  taken: string[];
}

const NOTHING_BUILT = 'Nothing was built yet: use Retry or Reject.';

function newJob(
  ctx: EngineCtx,
  projectId: string,
  item: WorkItem,
  where: { folder: string; level: FactoryLevel; baseBranch: string },
): FactoryJob {
  const { store, now } = ctx.deps;
  const settings = store.settings(projectId);
  const seq = store.nextSeq(projectId);
  const at = now().toISOString();
  return {
    id: jobId(seq, item.title),
    projectId,
    seq,
    item,
    folder: where.folder,
    stage: 'queued',
    level: where.level,
    round: 0,
    roundLimit: settings.maxRounds,
    surfaces: [],
    reviewers: {},
    reviews: {},
    baseBranch: where.baseBranch,
    dependsOn: [],
    costUsd: 0,
    createdAt: at,
    updatedAt: at,
  };
}

/** How far each level goes, to hold a run to the project's autonomy. */
const LEVEL_RANK: Record<FactoryLevel, number> = { spec: 0, pr: 1, merge: 2 };
const LEVEL_WORDS: Record<FactoryLevel, string> = { spec: 'the spec', pr: 'the pull request', merge: 'the merge' };

/** The error of a key no source knows (the autopilot gives up on a mark that says it). */
function missingItem(key: string): string {
  return `There is no work item ${key}.`;
}

/** The error of an issue sent to a folder other than the one of its repository: its comments and its `Closes #n` would land on another issue. */
function foreignFolder(key: string): string {
  return `${key} belongs to the repository of the project's default folder: it can only be built there.`;
}

/** The error of an issue the autopilot may not start: a person has to. */
function untrustedItem(key: string): string {
  return `${key} is not trusted any more: it was changed after it was labeled. A person has to start it.`;
}

/** Why the level a request names is refused: no merge consent, or above the project's autonomy. */
function levelProblem(settings: FactorySettings, level: FactoryLevel | undefined): string | null {
  if ((level ?? settings.level) === 'merge' && settings.mergeConsentAt === undefined) {
    return 'Merging alone needs your typed consent in the Factory settings.';
  }
  if (level === undefined) return null;
  return LEVEL_RANK[level] > LEVEL_RANK[settings.level] ? `This project's autonomy stops at ${LEVEL_WORDS[settings.level]}: raise it first.` : null;
}

/** Why a request to queue work is refused before anything is read, or null. */
function enqueueProblem(ctx: EngineCtx, { projectId, opts }: Request): string | null {
  const settings = ctx.deps.store.settings(projectId);
  if (!settings.enabled) return 'The factory is not enabled for this project.';
  const level = levelProblem(settings, opts.level);
  if (level !== null) return level;
  if (opts.folder !== undefined && !ctx.deps.projectFolders(projectId).includes(opts.folder)) {
    return "That folder is not one of the project's folders.";
  }
  return null;
}

/**
 * The folder a work item is built in: the request's, else the item's own, else the project's default. An issue is the exception:
 * its repository was read from one folder, so it is built there, and a request for another one is refused.
 */
function folderFor(ctx: EngineCtx, projectId: string, item: WorkItem, opts: EnqueueOpts): { folder: string } | { error: string } {
  const own = item.folder ?? ctx.deps.defaultFolder(projectId);
  if (item.source === 'issue' && opts.folder !== undefined && item.folder !== undefined && opts.folder !== item.folder) return { error: foreignFolder(item.key) };
  const folder = item.source === 'issue' ? own : (opts.folder ?? own);
  return folder === null ? { error: `No folder is set for ${item.key}.` } : { folder };
}

/** The work items to queue, each with its folder; a key that has an open job, or that another request is queueing, is left out. */
async function collect(ctx: EngineCtx, request: Request): Promise<{ item: WorkItem; folder: string }[] | { error: string }> {
  const { deps, enqueuing } = ctx;
  const { projectId, opts } = request;
  const open = new Set(
    deps.store
      .listJobs(projectId)
      .filter((job) => !FINAL_STAGES.has(job.stage))
      .map((job) => job.item.key),
  );
  const chosen: { item: WorkItem; folder: string }[] = [];
  for (const key of request.keys) {
    const mine = `${projectId}\0${key}`;
    if (open.has(key) || enqueuing.has(mine)) continue;
    open.add(key);
    enqueuing.add(mine);
    request.taken.push(mine);
    const item = await deps.sources.get(projectId, key);
    if (item === null) return { error: missingItem(key) };
    if (opts.requireTrusted === true && !item.provenance.trusted) return { error: untrustedItem(key) };
    const where = folderFor(ctx, projectId, item, opts);
    if ('error' in where) return where;
    chosen.push({ item, folder: where.folder });
  }
  return chosen;
}

async function enqueueKeys(ctx: EngineCtx, request: Request): Promise<Enqueued> {
  const { deps } = ctx;
  const { projectId } = request;
  const problem = enqueueProblem(ctx, request);
  if (problem !== null) return { error: problem };
  const level = request.opts.level ?? deps.store.settings(projectId).level;
  const chosen = await collect(ctx, request);
  if ('error' in chosen) return chosen;
  const jobs: string[] = [];
  for (const { item, folder } of chosen) {
    // Each job starts from the base branch its folder has now: the one that is set, else the one found in the repository.
    const baseBranch = await baseBranchFor(ctx, deps.store.settings(projectId), folder);
    const job = newJob(ctx, projectId, item, { folder, level, baseBranch });
    deps.store.saveJob(job);
    deps.store.addEvent(projectId, job.id, 'queued', { key: item.key, level });
    jobs.push(job.id);
  }
  deps.emit(projectId);
  ctx.wake();
  return { ok: true, jobs };
}

/** Queues the work items as jobs; one that has an open job already, or that another request is queueing now, is left out. */
async function enqueue(ctx: EngineCtx, projectId: string, keys: string[], opts: EnqueueOpts = {}): Promise<Enqueued> {
  const request: Request = { projectId, keys, opts, taken: [] };
  try {
    return await enqueueKeys(ctx, request);
  } catch (err) {
    return { error: messageOf(err) };
  } finally {
    for (const mine of request.taken) ctx.enqueuing.delete(mine);
  }
}

/**
 * The answer of a person, on the issue the question was asked on: a short excerpt without the paths of this computer, like
 * every text the engine posts. An answer that leaves nothing to post (it names an assistant, or has no text) is not
 * posted, and the job's events and the log say so.
 */
async function answerOnIssue(ctx: EngineCtx, job: FactoryJob, text: string): Promise<void> {
  if (job.item.source !== 'issue') return;
  const excerpt = publicText(text);
  if (excerpt === '') {
    ctx.deps.store.addEvent(job.projectId, job.id, 'answer-not-posted', { issue: job.item.id });
    ctx.deps.log(`factory: the answer for ${job.id} was not posted on issue ${job.item.id}: it is empty or says who wrote it`);
    return;
  }
  await guard(ctx, `comment on issue ${job.item.id}`, async () => {
    const repo = await ctx.deps.repoOf(job.folder);
    if (repo !== null) await ctx.deps.github.commentIssue(repo, Number(job.item.id), excerpt);
  });
}

/** The words of a person go to a file the next stage reads (answer-1.md, feedback-2.md); a rejection's reason is kept in reject-1.md. */
function recordText(ctx: EngineCtx, job: FactoryJob, action: HumanAction): void {
  if (action.op !== 'answer' && action.op !== 'feedback' && action.op !== 'reject') return;
  const text = (action.op === 'reject' ? action.reason : action.text).trim();
  if (action.op === 'reject' && text === '') return;
  const { files } = ctx.deps;
  const earlier = files.list(job.projectId, job.id).filter((name) => name.startsWith(`${action.op}-`));
  files.write(job.projectId, job.id, `${action.op}-${earlier.length + 1}.md`, `${text}\n`);
  if (action.op !== 'feedback') rememberDecision(ctx.deps, { ...job, question: questionAlone(job.question ?? '') }, action.op, text);
}

const interrupt = (ctx: EngineCtx, job: FactoryJob): void => interruptKey(ctx, jobKey(job));

/** Kills every stage that runs, whatever the job: the engine stops (the app quits) and the jobs keep their stage. */
function haltAll(ctx: EngineCtx): void {
  for (const key of new Set([...ctx.inflight.keys(), ...ctx.kills.keys()])) interruptKey(ctx, key);
}

/** The move a person's action makes, or why it cannot be made on this job now. */
function humanMove(ctx: EngineCtx, job: FactoryJob, action: HumanAction): { t: Moved } | { error: string } {
  const moved = afterHuman(job, action, rounds(ctx, job.projectId));
  if ('refused' in moved) return { error: moved.refused };
  // The reason a person gives for a rejection stays on the job, where the card and the drawer show it.
  const reason = action.op === 'reject' ? action.reason.trim() : '';
  const t = reason === '' ? moved : { ...moved, question: reason };
  if (action.op === 'feedback' && !canGiveFeedback(job)) return { error: NOTHING_BUILT };
  // The first build round reached through the person's approval of the spec waits like one reached straight from the spec.
  const held = action.op === 'approve-spec' ? holdForOverlap(ctx, job, t) : t;
  // A stopped job that was waiting for other jobs waits again when what it waited for is still there.
  return { t: holdStopped(ctx, job, held) };
}

/** Feedback is about a build (or, at the review of the spec, about the spec): a job that never got there has none. */
function canGiveFeedback(job: FactoryJob): boolean {
  return job.worktree !== undefined && (job.round >= 1 || job.humanReason === 'spec-review');
}

/** What follows a rejection: the pull request is closed, the worktree and the branch go. */
async function afterReject(ctx: EngineCtx, job: FactoryJob): Promise<void> {
  const { pr } = job;
  const { deps } = ctx;
  if (pr !== undefined) {
    await guard(ctx, `close pull request ${pr.number}`, async () => {
      const repo = await deps.repoOf(job.folder);
      if (repo !== null) await deps.github.closePr(repo, pr.number);
    });
  }
  await removeTree(ctx, job);
}

/** What a person does to a job that means: go on. */
const PAST_CAP: ReadonlySet<HumanAction['op']> = new Set(['retry', 'feedback', 'approve-spec', 'answer']);

/** The move of a person's action is made, then its words are recorded; when they cannot be, the job is as it was. */
function actOn(ctx: EngineCtx, job: FactoryJob, action: HumanAction, t: Moved): void {
  const rejected = action.op === 'reject';
  // Started by a person although the checks of its base branch fail: it does not wait for them again.
  const anyway = job.waitsFor === 'base' && action.op === 'retry' ? { anyway: true } : {};
  // A person lets a job that spent its cap go on: the cap counts from here.
  const capFrom = PAST_CAP.has(action.op) && jobLeft(ctx.deps, job) <= 0 ? { capFrom: job.costUsd } : {};
  const kept = { ...anyway, ...capFrom };
  apply(ctx, job, { kind: 'human', t, ...(Object.keys(kept).length === 0 ? {} : { patch: recovered(ctx, job, kept) }), data: { op: action.op }, drop: rejected ? ['worktree'] : [], silent: rejected });
  try {
    recordText(ctx, job, action);
  } catch (err) {
    ctx.deps.store.saveJob(job);
    ctx.deps.emit(job.projectId);
    throw err;
  }
  interrupt(ctx, job);
}

/** The move of a person's action, made and recorded: `{ ok }`, or why it cannot be made (the job is as it was). */
function perform(ctx: EngineCtx, job: FactoryJob, action: HumanAction): Done {
  const move = humanMove(ctx, job, action);
  if ('error' in move) return move;
  try {
    actOn(ctx, job, action, move.t);
  } catch (err) {
    return { error: messageOf(err) };
  }
  return { ok: true };
}

/** A person's action on a job: the move is made first, so an action that is stale writes and posts nothing. */
async function act(ctx: EngineCtx, projectId: string, id: string, action: HumanAction): Promise<Done> {
  const job = ctx.deps.store.getJob(projectId, id);
  if (job === null) return { error: 'There is no such job.' };
  const done = perform(ctx, job, action);
  if ('error' in done) return done;
  if (action.op === 'answer') await answerOnIssue(ctx, job, action.text);
  if (action.op === 'reject') await afterReject(ctx, job);
  ctx.wake();
  return done;
}

/** What a person wrote as a comment on the issue: an answer, or feedback when the job went on without one. It moves the job like one typed in the tab, and is not posted back. */
function answerFromIssue(ctx: EngineCtx, job: FactoryJob, text: string): Done {
  const done = perform(ctx, job, { op: job.stage === 'needs-info' ? 'answer' : 'feedback', text });
  if ('ok' in done) ctx.wake();
  return done;
}

/**
 * The kill switch: every job in a running stage stops and its stage is killed, and the project is paused. A job that only
 * waits (queued, for the person's answer, review or merge) keeps its stage: the pause already holds back what is queued, and
 * a finished branch waiting for review is not lost by the switch.
 */
function stopAll(ctx: EngineCtx, projectId: string): void {
  const { store, emit } = ctx.deps;
  for (const job of store.listJobs(projectId).filter((one) => RUNNING_STAGES.has(one.stage))) {
    // A job in a running stage is never final, so stopping it is never refused.
    const move = humanMove(ctx, job, { op: 'stop' });
    if ('t' in move) {
      apply(ctx, job, { kind: 'human', t: move.t, data: { op: 'stop' } });
      interrupt(ctx, job);
    }
  }
  interruptKey(ctx, lessonsKey(projectId));
  store.saveSettings(projectId, { ...withoutBreaker(store.settings(projectId)), paused: true, pausedWhy: 'Paused by Stop all.' });
  emit(projectId);
}

/** Pauses the project (no new stage starts), or lets it go on; kept across restarts. */
function setPaused(ctx: EngineCtx, projectId: string, on: boolean): void {
  const { store, emit } = ctx.deps;
  store.saveSettings(projectId, { ...withoutBreaker(store.settings(projectId)), paused: on });
  emit(projectId);
  ctx.wake();
}

async function openSession(ctx: EngineCtx, projectId: string, id: string): Promise<Done> {
  const job = ctx.deps.store.getJob(projectId, id);
  if (job === null) return { error: 'There is no such job.' };
  if (job.builderSessionId === undefined) return { error: 'The builder has not started a session for this job.' };
  if (job.stage === 'build' && ctx.inflight.has(jobKey(job))) return { error: 'The build is running.' };
  return ctx.deps.openSession(job);
}

export { act, answerFromIssue, enqueue, haltAll, humanMove, missingItem, openSession, setPaused, stopAll };
