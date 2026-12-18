// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What a person does through the tab: queue work, answer or redirect a job, stop everything, give the consents and
// change the settings. Each returns `{ ok }` or `{ error }` with a reason in plain words; none throws.
import { attributionProblems } from '../../common/factory/attribution';
import { normalizeFactorySettings } from '../../common/factory/settings';
import { afterHuman, FINAL_STAGES } from '../../common/factory/transitions';
import type {
  FactoryJob,
  FactoryLevel,
  FactorySettings,
  HumanAction,
  WorkItem,
} from '../../common/factory/types';
import { jobId } from '../../common/factory/work-item';
import type { EngineCtx } from './engine-core';
import { Abandoned, apply, folderSettings, guard, jobKey, messageOf, removeTree, rounds } from './engine-core';
import type { Done } from './engine-types';

/** The consent timestamps are set by `consent` alone, never by a patch of the settings. */
const CONSENT_KEYS = ['enabledAt', 'autopilotConsentAt', 'mergeConsentAt', 'unprotectedConsentAt'];

const CONSENT_PATCH: Partial<Record<string, (at: string) => Partial<FactorySettings>>> = {
  enable: (at) => ({ enabled: true, enabledAt: at }),
  autopilot: (at) => ({ autopilot: true, autopilotConsentAt: at }),
  merge: (at) => ({ mergeConsentAt: at }),
  unprotected: (at) => ({ unprotectedConsentAt: at }),
};

/** The consents that ask the person to type the project's name. */
const TYPED: ReadonlySet<string> = new Set(['merge', 'unprotected']);

function newJob(
  ctx: EngineCtx,
  projectId: string,
  item: WorkItem,
  where: { folder: string; level: FactoryLevel },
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
    baseBranch: folderSettings(settings, where.folder).baseBranch,
    dependsOn: [],
    costUsd: 0,
    createdAt: at,
    updatedAt: at,
  };
}

async function enqueueKeys(
  ctx: EngineCtx,
  projectId: string,
  keys: string[],
  wanted: FactoryLevel | undefined,
): Promise<{ ok: true; jobs: string[] } | { error: string }> {
  const { deps } = ctx;
  const settings = deps.store.settings(projectId);
  if (!settings.enabled) return { error: 'The factory is not enabled for this project.' };
  const level = wanted ?? settings.level;
  if (level === 'merge' && settings.mergeConsentAt === undefined) {
    return { error: 'Merging alone needs your typed consent in the Factory settings.' };
  }
  const open = new Set(
    deps.store
      .listJobs(projectId)
      .filter((job) => !FINAL_STAGES.has(job.stage))
      .map((job) => job.item.key),
  );
  const chosen: { item: WorkItem; folder: string }[] = [];
  for (const key of keys) {
    if (open.has(key)) continue;
    open.add(key);
    const item = await deps.sources.get(projectId, key);
    if (item === null) return { error: `There is no work item ${key}.` };
    const folder = item.folder ?? deps.defaultFolder(projectId);
    if (folder === null) return { error: `No folder is set for ${key}.` };
    chosen.push({ item, folder });
  }
  const jobs = chosen.map(({ item, folder }) => {
    const job = newJob(ctx, projectId, item, { folder, level });
    deps.store.saveJob(job);
    deps.store.addEvent(projectId, job.id, 'queued', { key: item.key, level });
    return job.id;
  });
  deps.emit(projectId);
  ctx.wake();
  return { ok: true, jobs };
}

/** Queues the work items as jobs; one that has an open job already is left out. */
async function enqueue(
  ctx: EngineCtx,
  projectId: string,
  keys: string[],
  opts: { level?: FactoryLevel } = {},
): Promise<{ ok: true; jobs: string[] } | { error: string }> {
  try {
    return await enqueueKeys(ctx, projectId, keys, opts.level);
  } catch (err) {
    return { error: messageOf(err) };
  }
}

/** The answer of a person, on the issue the question was asked on. */
async function answerOnIssue(ctx: EngineCtx, job: FactoryJob, text: string): Promise<void> {
  if (job.item.source !== 'issue' || attributionProblems(text).length > 0) return;
  await guard(ctx, `comment on issue ${job.item.id}`, async () => {
    const repo = await ctx.deps.repoOf(job.folder);
    if (repo !== null) await ctx.deps.github.commentIssue(repo, Number(job.item.id), text);
  });
}

/** The words of a person go to a file the next stage reads (answer-1.md, feedback-2.md). */
async function recordText(ctx: EngineCtx, job: FactoryJob, action: HumanAction): Promise<void> {
  if (action.op !== 'answer' && action.op !== 'feedback') return;
  const { files } = ctx.deps;
  const earlier = files.list(job.projectId, job.id).filter((name) => name.startsWith(`${action.op}-`));
  files.write(job.projectId, job.id, `${action.op}-${earlier.length + 1}.md`, `${action.text.trim()}\n`);
  if (action.op === 'answer') await answerOnIssue(ctx, job, action.text);
}

/** Kills the stage that runs for the job, and drops what the run still reports. */
function interrupt(ctx: EngineCtx, job: FactoryJob): void {
  const key = jobKey(job);
  ctx.epochs.set(key, (ctx.epochs.get(key) ?? 0) + 1);
  ctx.kills.get(key)?.();
  ctx.kills.delete(key);
}

/** A person's action on a job. */
async function act(ctx: EngineCtx, projectId: string, id: string, action: HumanAction): Promise<Done> {
  const job = ctx.deps.store.getJob(projectId, id);
  if (job === null) return { error: 'There is no such job.' };
  const t = afterHuman(job, action, rounds(ctx, projectId));
  if ('refused' in t) return { error: t.refused };
  const rejected = action.op === 'reject';
  try {
    await recordText(ctx, job, action);
    apply(ctx, job, {
      kind: 'human',
      t,
      data: { op: action.op },
      drop: rejected ? ['worktree'] : [],
      silent: rejected,
    });
    interrupt(ctx, job);
    if (rejected) await removeTree(ctx, job);
  } catch (err) {
    return { error: err instanceof Abandoned ? 'The job changed in the meantime.' : messageOf(err) };
  }
  ctx.wake();
  return { ok: true };
}

/** Stops every open job of the project. */
function stopAll(ctx: EngineCtx, projectId: string): void {
  for (const job of ctx.deps.store.listJobs(projectId)) {
    const t = afterHuman(job, { op: 'stop' }, rounds(ctx, projectId));
    if ('refused' in t) continue;
    apply(ctx, job, { kind: 'human', t, data: { op: 'stop' } });
    interrupt(ctx, job);
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function consent(ctx: EngineCtx, projectId: string, what: string, typed?: string): Done {
  const { store, now, projectName, emit } = ctx.deps;
  const make = CONSENT_PATCH[what];
  if (make === undefined) return { error: `There is no consent called ${what}.` };
  const name = projectName(projectId);
  if (TYPED.has(what) && (name === null || typed !== name)) {
    return { error: 'Type the name of the project to confirm.' };
  }
  store.saveSettings(projectId, { ...store.settings(projectId), ...make(now().toISOString()) });
  emit(projectId);
  ctx.wake();
  return { ok: true };
}

/** What a set of settings may not be without the user's consent. */
function settingsProblem(settings: FactorySettings): string | null {
  if (settings.level === 'merge' && settings.mergeConsentAt === undefined) {
    return 'Merging alone needs your typed consent.';
  }
  if (settings.autopilot && settings.autopilotConsentAt === undefined) {
    return 'The autopilot needs your consent.';
  }
  if (settings.enabled && settings.enabledAt === undefined) return 'The factory needs your consent to be enabled.';
  return null;
}

function saveSettings(
  ctx: EngineCtx,
  projectId: string,
  patch: unknown,
): { ok: true; settings: FactorySettings } | { error: string } {
  const { store, emit } = ctx.deps;
  const given = isRecord(patch) ? Object.entries(patch).filter(([key]) => !CONSENT_KEYS.includes(key)) : [];
  const settings = normalizeFactorySettings({ ...store.settings(projectId), ...Object.fromEntries(given) });
  const problem = settingsProblem(settings);
  if (problem !== null) return { error: problem };
  store.saveSettings(projectId, settings);
  emit(projectId);
  ctx.wake();
  return { ok: true, settings };
}

async function openSession(ctx: EngineCtx, projectId: string, id: string): Promise<Done> {
  const job = ctx.deps.store.getJob(projectId, id);
  if (job === null) return { error: 'There is no such job.' };
  if (job.builderSessionId === undefined) return { error: 'The builder has not started a session for this job.' };
  if (job.stage === 'build' && ctx.inflight.has(jobKey(job))) return { error: 'The build is running.' };
  return ctx.deps.openSession(job);
}

export { act, consent, enqueue, openSession, saveSettings, stopAll };
