// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The ground the factory engine stands on: the state it keeps in memory, and the one way a job changes. Every change
// of a job goes through `apply`: it re-reads the job, refuses a stale one, saves the new job, logs an event, tells the
// window and notifies a person when the new stage needs one.
import { baseRefOf, openParent } from '../../common/factory/base-ref';
import { afterHuman, afterOutcome, FINAL_STAGES } from '../../common/factory/transitions';
import { defaultFolderSettings } from '../../common/factory/settings';
import type {
  FactoryJob,
  FactorySettings,
  FactoryStage,
  FolderSettings,
  FolderView,
  HumanReason,
  ProviderPause,
  QuotaView,
  StageProvider,
  StageSpan,
} from '../../common/factory/types';
import { configChanged } from './builder-guard';
import { trackBreaker } from './engine-breaker';
import { addSpend } from './engine-budget';
import { NOTICES } from './engine-notices';
import { publicText } from './engine-text';
import type { EngineDeps, MachineReading, PreflightResult, StageOpts } from './engine-types';

const PREFLIGHT_MS = 10 * 60 * 1000;

/** The fields of a job a transition clears when it does not set them again. */
const CLEARED = ['question', 'humanReason', 'resumeStage', 'error', 'endedAt', 'waitsFor'] as const;

type Moved = Exclude<ReturnType<typeof afterHuman>, { refused: string }>;
type Droppable = 'worktree' | 'branch' | 'parentJobId' | 'builderSessionId' | 'builderBaseline' | 'waitsFor' | 'question';

/** The views of a project's folders, and what they were read from (engine-folders.ts). */
interface FolderViews {
  at: number;
  /** The settings of the folders and the folders themselves when they were read: a change of either reads them again. */
  signature: string;
  loading: boolean;
  views: FolderView[];
}

/** What the engine keeps in memory between ticks. */
interface EngineCtx {
  deps: EngineDeps;
  /** The engine was stopped (the app quits): no step starts, and no result of a running one is kept. */
  closed: boolean;
  /** The keys being queued now (a second request for one is left out). */
  enqueuing: Set<string>;
  /** The labeled issues the autopilot read last, and when. */
  issuePolls: Map<string, { at: number; keys: string[] }>;
  /** The keys the autopilot gave up on (their work item is gone), until the marks change. */
  ignored: Map<string, { marks: string; keys: Set<string> }>;
  /** The step of each job that runs now. */
  inflight: Map<string, Promise<void>>;
  /** Kills the stage that runs for a job. */
  kills: Map<string, () => void>;
  /** Raised when a person stops or rejects a job: the results of an older run are dropped. */
  epochs: Map<string, number>;
  quotas: Map<string, QuotaView>;
  /** What the quota of each provider other than Claude Code read for each project, when its stages need one (engine-provider.ts). */
  providerQuotas: Map<string, Partial<Record<StageProvider, QuotaView>>>;
  /** The providers that take no new stage after a quota or login error, by `pauseKey` (engine-provider.ts: Claude Code's by project); cleared when one of their stages succeeds. */
  providerPauses: Map<string, Required<ProviderPause> & { strikes: number }>;
  /** The pauses an earlier run of the app left were taken up. */
  restored: boolean;
  /** What each project's last tick read of the machine, and whether it held a stage back for it. */
  rooms: Map<string, { waiting: boolean; resources?: MachineReading }>;
  preflights: Map<string, { at: number; result: PreflightResult }>;
  reconciled: Map<string, number>;
  /** The checks of a base branch that run now, by project, folder, branch and commit: a second job waits for them instead of running its own. */
  baseRuns: Map<string, Promise<void>>;
  /** The jobs whose merge waits for the checks on GitHub, by job key: the computer stays awake for them too. */
  awaiting: Set<string>;
  /** The views of each project's folders (engine-folders.ts). */
  folders: Map<string, FolderViews>;
  /** Asks for a tick soon (the engine sets it once its ticker exists). */
  wake: () => void;
  /** Looks at the result of a step before it is saved: a stop may get a second opinion (engine-opinion.ts, set by the engine). */
  settle: (run: Run, job: FactoryJob, change: Change) => Promise<Change>;
}

/** One run of a step of a job. */
interface Run {
  ctx: EngineCtx;
  key: string;
  epoch: number;
}

/** What changes in a job. */
interface Change {
  /** The kind of the event it logs. */
  kind: string;
  data?: Record<string, unknown>;
  /** The move to another stage (what a key it does not name clears). */
  t?: Moved;
  patch?: Partial<FactoryJob>;
  /** Dollars the step spent. */
  cost?: number;
  drop?: Droppable[];
  /** A move a person made needs no notice. */
  silent?: boolean;
}

/** A result that is no longer wanted: the job moved on, or a person stopped the run. */
class Abandoned extends Error {
  constructor() {
    super('The job moved on while this step ran.');
  }
}

function createCtx(deps: EngineDeps): EngineCtx {
  return {
    deps,
    closed: false,
    enqueuing: new Set(),
    issuePolls: new Map(),
    ignored: new Map(),
    inflight: new Map(),
    kills: new Map(),
    epochs: new Map(),
    quotas: new Map(),
    providerQuotas: new Map(),
    providerPauses: new Map(),
    restored: false,
    rooms: new Map(),
    preflights: new Map(),
    reconciled: new Map(),
    baseRuns: new Map(),
    awaiting: new Set(),
    folders: new Map(),
    wake: () => undefined,
    settle: async (_run, _job, change) => Promise.resolve(change),
  };
}

function jobKey(job: Pick<FactoryJob, 'projectId' | 'id'>): string {
  return `${job.projectId}\0${job.id}`;
}

function messageOf(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

/** `fn`, and an error it throws is logged: for the work that must not stop the rest. */
async function guard(ctx: EngineCtx, what: string, fn: () => Promise<void>): Promise<void> {
  try {
    await fn();
  } catch (err) {
    if (!(err instanceof Abandoned)) ctx.deps.log(`factory: ${what}: ${messageOf(err)}`);
  }
}

/** The keys of `object` that have a value. */
function defined<T extends object>(object: T): Partial<T> {
  const kept: Partial<T> = { ...object };
  for (const key in kept) if (kept[key] === undefined) Reflect.deleteProperty(kept, key);
  return kept;
}

function moveTo(job: Pick<FactoryJob, 'round' | 'roundLimit'>, stage: FactoryStage): Moved {
  return { stage, round: job.round, roundLimit: job.roundLimit };
}

function needsHuman(
  job: Pick<FactoryJob, 'round' | 'roundLimit'>,
  humanReason: HumanReason,
  question: string,
): Moved {
  return { ...moveTo(job, 'needs-human'), humanReason, question };
}

/** The move of a transition, or an error that says why the move is refused. */
function accepted(t: ReturnType<typeof afterHuman>): Moved {
  if ('refused' in t) throw new Error(t.refused);
  return t;
}

function rounds(ctx: EngineCtx, projectId: string): { maxRounds: number } {
  return { maxRounds: ctx.deps.store.settings(projectId).maxRounds };
}

/** The move after a stage reported `outcome`. */
function outcomeMove(
  ctx: EngineCtx,
  job: FactoryJob,
  outcome: Parameters<typeof afterOutcome>[1],
): Moved {
  return accepted(afterOutcome(job, outcome, rounds(ctx, job.projectId)));
}

function folderSettings(settings: FactorySettings, folder: string): FolderSettings {
  return settings.folders[folder] ?? defaultFolderSettings();
}

/** The folder settings of a job. */
function folderOf(ctx: EngineCtx, job: FactoryJob): FolderSettings {
  return folderSettings(ctx.deps.store.settings(job.projectId), job.folder);
}

/** The job this one is stacked on, while that job is open. */
function stackedParent(ctx: EngineCtx, job: FactoryJob): FactoryJob | undefined {
  return openParent(job.parentJobId === undefined ? null : ctx.deps.store.getJob(job.projectId, job.parentJobId));
}

/** What the job's change is measured from: its parent's branch, or the base, on the remote when there is one. */
async function baseRefFor(deps: { store: Pick<EngineDeps['store'], 'getJob'>; repoOf: EngineDeps['repoOf'] }, job: FactoryJob): Promise<string> {
  const parent = job.parentJobId === undefined ? null : deps.store.getJob(job.projectId, job.parentJobId);
  return baseRefOf(job, parent, (await deps.repoOf(job.folder)) !== null);
}

/** The job as the store has it now (a step works on the job it started with, which a person may have changed meanwhile). */
function currentJob(ctx: EngineCtx, job: FactoryJob): FactoryJob {
  return ctx.deps.store.getJob(job.projectId, job.id) ?? job;
}

/** The worktree of a job that has reached its build. */
function treeOf(job: FactoryJob): string {
  if (job.worktree === undefined) throw new Error('The job has no worktree yet.');
  return job.worktree;
}

function startOfDay(now: Date): string {
  const day = new Date(now);
  day.setHours(0, 0, 0, 0);
  return day.toISOString();
}

/** What a stage is given to say how it can be stopped: a stage that hands over its kill after a person stopped the run is killed at once. */
function killOpts(run: Run): StageOpts {
  return {
    onKill: (kill) => {
      if (outdated(run)) kill();
      else run.ctx.kills.set(run.key, kill);
    },
  };
}

function notice(ctx: EngineCtx, before: FactoryJob, after: FactoryJob): void {
  const make = NOTICES[after.stage];
  if (make === undefined || before.stage === after.stage) return;
  const [kind, text] = make(after);
  ctx.deps.notify(after.projectId, after, kind, text);
}

/** `job` without the given keys. */
function without(job: FactoryJob, keys: readonly string[]): FactoryJob {
  const rest = { ...job };
  for (const key of keys) Reflect.deleteProperty(rest, key);
  return rest;
}

/**
 * The stage spans of a job that moves to `stage` at `now`: the open one is closed, and a new one opens unless the stage is a
 * final one. A job saved before the spans existed starts from its creation.
 */
function spansAfter(current: FactoryJob, stage: FactoryStage, now: string): StageSpan[] {
  const spans = (current.stages ?? [{ stage: current.stage, startedAt: current.createdAt }]).map(
    (span) => (span.endedAt === undefined ? { ...span, endedAt: now } : span),
  );
  return FINAL_STAGES.has(stage) ? spans : [...spans, { stage, startedAt: now }];
}

/** The wait for the checks of a pull request ends with the merge stage: a later merge counts its own time. */
function endWait(job: FactoryJob): void {
  if (job.recovery?.awaiting === undefined) return;
  job.recovery = { ...job.recovery };
  delete job.recovery.awaiting;
}

/** The job after `change`: the fields the move does not set again are cleared. */
function changed(current: FactoryJob, change: Change, now: string): FactoryJob {
  const { t } = change;
  const next = without(current, [...(t === undefined ? [] : CLEARED), ...(change.drop ?? [])]);
  Object.assign(next, change.patch, t === undefined ? {} : defined({ ...t }), {
    costUsd: current.costUsd + (change.cost ?? 0),
    updatedAt: now,
  });
  if (t !== undefined && t.stage !== current.stage) next.stages = spansAfter(current, t.stage, now);
  if (t !== undefined && FINAL_STAGES.has(t.stage)) next.endedAt = now;
  if (next.stage !== 'merging') endWait(next);
  return next;
}

/** Saves a change of `job`, which must still be in the stage the caller read it in; announces it. */
function apply(ctx: EngineCtx, job: FactoryJob, change: Change): FactoryJob {
  const { store, emit, now } = ctx.deps;
  const current = store.getJob(job.projectId, job.id);
  if (current?.stage !== job.stage) throw new Abandoned();
  const next = changed(current, change, now().toISOString());
  store.saveJob(next);
  if (next.stage !== 'merging' && ctx.awaiting.delete(jobKey(next))) tellRunning(ctx);
  store.addEvent(next.projectId, next.id, change.kind, {
    from: current.stage,
    to: next.stage,
    ...change.data,
  });
  emit(next.projectId);
  if (change.silent !== true) notice(ctx, current, next);
  addSpend(ctx.deps, next, change.cost ?? 0);
  trackBreaker(ctx.deps, current, next);
  return next;
}

/** Says how much is under way, over every project: the steps that run and the merges that wait for their checks. */
function tellRunning(ctx: EngineCtx): void {
  ctx.deps.onRunning?.(ctx.inflight.size + ctx.awaiting.size);
}

/** Kills the stage that runs for the job key, and drops what the run still reports. */
function interruptKey(ctx: EngineCtx, key: string): void {
  ctx.epochs.set(key, (ctx.epochs.get(key) ?? 0) + 1);
  ctx.kills.get(key)?.();
  ctx.kills.delete(key);
}

/** Whether a person stopped or rejected the job since this run began. */
function outdated(run: Run): boolean {
  return (run.ctx.epochs.get(run.key) ?? 0) !== run.epoch;
}

/** The result of a step: refused when a person stopped or rejected the job since the step began. */
async function commit(run: Run, job: FactoryJob, change: Change): Promise<FactoryJob> {
  if (outdated(run)) throw new Abandoned();
  const settled = await run.ctx.settle(run, job, change);
  if (outdated(run)) throw new Abandoned();
  const next = apply(run.ctx, job, settled);
  if (settled.t !== undefined) await announce(run, next);
  return next;
}

const NEEDS_A_PERSON = 'This change needs a person to look at it.';

/**
 * On the pull request: the question of a job that needs a person, the readiness of one that is done. A job a person
 * stopped or rejected meanwhile posts nothing. The question goes out as a short excerpt without the paths of this
 * computer (the inbox keeps the full text, so raw git or gh errors never reach the public page), or as a fixed sentence.
 */
async function announce(run: Run, job: FactoryJob): Promise<void> {
  const { ctx } = run;
  const { deps } = ctx;
  if (job.pr === undefined || (job.stage !== 'needs-human' && job.stage !== 'pr-ready')) return;
  const { number } = job.pr;
  await guard(ctx, `pull request ${number}`, async () => {
    if (outdated(run)) return;
    const repo = await deps.repoOf(job.folder);
    if (repo === null || outdated(run)) return;
    if (job.stage === 'pr-ready') return deps.github.markReady(repo, number);
    return deps.github.commentIssue(repo, number, publicText(String(job.question)) || NEEDS_A_PERSON);
  });
}

/** The preflight of a folder, at most 10 minutes old. */
async function cachedPreflight(ctx: EngineCtx, projectId: string, folder: string): Promise<PreflightResult> {
  const key = `${projectId}\0${folder}`;
  const hit = ctx.preflights.get(key);
  if (hit !== undefined && ctx.deps.now().getTime() - hit.at < PREFLIGHT_MS) return hit.result;
  return freshPreflight(ctx, projectId, folder);
}

async function freshPreflight(ctx: EngineCtx, projectId: string, folder: string): Promise<PreflightResult> {
  const result = await ctx.deps.preflight(projectId, folder);
  ctx.preflights.set(`${projectId}\0${folder}`, { at: ctx.deps.now().getTime(), result });
  return result;
}

/** Removes the worktree of a job and its branch; a failure is logged. */
async function removeTree(ctx: EngineCtx, job: FactoryJob): Promise<void> {
  const { worktree, branch } = job;
  // The job ended: the conversation kept for its builder goes, with or without a worktree.
  await guard(ctx, `forget the builder of ${job.id}`, () => {
    ctx.deps.files.forgetSession(job.projectId, job.id);
    return Promise.resolve();
  });
  if (worktree === undefined || branch === undefined) return;
  // Removing a worktree runs git, and git runs what the config names: one a builder changed is left for a person.
  if (configChanged(job)) {
    ctx.deps.log(`factory: ${job.id}: the git config or the hooks changed during a build, so ${worktree} is left in place: check them, then remove it by hand`);
    return;
  }
  await guard(ctx, `remove ${worktree}`, async () => {
    const { branchError } = await ctx.deps.gitOps.removeWorktree(job.folder, worktree, { deleteBranch: branch });
    if (branchError !== null) ctx.deps.log(`factory: branch ${branch}: ${branchError}`);
  });
  // The graphs CBM made of it go too (the ones the factory asked for, and the ones CBM's own auto_index made).
  const { graph } = ctx.deps;
  if (graph !== undefined) await guard(ctx, `forget the code graph of ${worktree}`, async () => { await graph.forget(worktree); });
}

/** A job whose pull request was closed without a merge is rejected: its worktree goes. */
async function rejectClosed(ctx: EngineCtx, job: FactoryJob): Promise<void> {
  apply(ctx, job, {
    kind: 'closed',
    t: { ...moveTo(job, 'rejected'), question: 'The pull request was closed.' },
    drop: ['worktree'],
  });
  await removeTree(ctx, job);
}

export type { Change, Droppable, EngineCtx, FolderViews, Moved, Run };
export {
  Abandoned,
  accepted,
  apply,
  baseRefFor,
  cachedPreflight,
  commit,
  createCtx,
  currentJob,
  folderOf,
  folderSettings,
  freshPreflight,
  guard,
  interruptKey,
  jobKey,
  killOpts,
  messageOf,
  moveTo,
  needsHuman,
  outcomeMove,
  outdated,
  rejectClosed,
  removeTree,
  rounds,
  stackedParent,
  startOfDay,
  tellRunning,
  treeOf,
};
