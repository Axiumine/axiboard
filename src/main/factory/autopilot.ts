// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The autopilot: with the user's consent, inside the hours they allow, the factory queues by itself the work items they
// marked and the labeled issues of people who may start work. It queues each item once, within the daily cap.
import { autopilotConsent } from '../../common/factory/settings';
import { rulesOf } from '../../../shared/src/factory-rules';
import { RUNNING_STAGES } from '../../common/factory/transitions';
import type { FactoryJob, FactorySettings } from '../../common/factory/types';
import { enqueue, missingItem } from './engine-actions';
import type { EngineCtx } from './engine-core';
import { messageOf, startOfDay } from './engine-core';

/** The labeled issues are read at most this often: a newly labeled issue is seen within about this time and a tick. */
const ISSUES_MS = 60 * 1000;

/** Whether the local hour is in [from, to); a window that ends before it starts runs through midnight. */
function insideHours(hours: FactorySettings['hours'], now: Date): boolean {
  if (hours === null) return true;
  const hour = now.getHours();
  return hours.from <= hours.to ? hour >= hours.from && hour < hours.to : hour >= hours.from || hour < hours.to;
}

/**
 * The labeled issues the autopilot may start, read at most every minute; GitHub being out of reach leaves only the marks.
 * A read from before the autopilot was switched on (`consentAt`) is not used: the first look is at once.
 */
async function trustedKeys(ctx: EngineCtx, projectId: string, consentAt: string): Promise<string[]> {
  const last = ctx.issuePolls.get(projectId);
  const asked = ctx.deps.now().getTime();
  if (last !== undefined && asked - last.at < ISSUES_MS && last.at >= Date.parse(consentAt)) return last.keys;
  let keys: string[] = [];
  try {
    keys = (await ctx.deps.sources.trustedIssues(projectId)).map((item) => item.key);
  } catch (err) {
    ctx.deps.log(`factory: issues of ${projectId}: ${messageOf(err)}`);
  }
  // The time of the read is when it ended, so the issue list of the sources, kept from its own end, is always older.
  ctx.issuePolls.set(projectId, { at: ctx.deps.now().getTime(), keys });
  return keys;
}

/** The keys the autopilot gave up on for these marks: a new set of marks gives every key another chance. */
function ignoredFor(ctx: EngineCtx, projectId: string, marks: string[]): Set<string> {
  const signature = marks.join('\n');
  const known = ctx.ignored.get(projectId);
  if (known?.marks === signature) return known.keys;
  const fresh = { marks: signature, keys: new Set<string>() };
  ctx.ignored.set(projectId, fresh);
  return fresh.keys;
}

/** Whether the autopilot may queue work now, by the settings as they are (a person may have paused, lowered the autonomy or taken the consent back). */
function mayQueue(ctx: EngineCtx, projectId: string): boolean {
  const { store, now } = ctx.deps;
  const settings = store.settings(projectId);
  const on = settings.enabled && settings.paused !== true && settings.autopilot && autopilotConsent(settings) !== undefined;
  return on && insideHours(settings.hours, now());
}

/** How many more pull requests may come to wait for a person: the ones that wait now count, and the jobs on their way to one. */
function pullRequestRoom(settings: FactorySettings, jobs: readonly FactoryJob[]): number {
  const { maxOpenPrs } = rulesOf(settings);
  if (maxOpenPrs === 0) return Infinity;
  const coming = (job: FactoryJob): boolean => job.level === 'pr' && (job.stage === 'queued' || RUNNING_STAGES.has(job.stage));
  return maxOpenPrs - jobs.filter((job) => job.stage === 'pr-ready' || coming(job)).length;
}

/** Queues what is marked or labeled and never had a job (a rejected or stopped one does not come back by itself, nor one whose job was deleted since). */
async function autopilot(ctx: EngineCtx, projectId: string, settings: FactorySettings): Promise<void> {
  const { store, now, log } = ctx.deps;
  const consentAt = autopilotConsent(settings);
  if (!settings.autopilot || consentAt === undefined) return;
  if (!insideHours(settings.hours, now())) return;
  const jobs = store.listJobs(projectId);
  const waiting = jobs.filter((job) => job.stage === 'queued' && job.startedAt === undefined).length;
  const room = Math.min(settings.dailyJobs - store.startedSince(projectId, startOfDay(now())) - waiting, pullRequestRoom(settings, jobs));
  if (room <= 0) return;
  const known = new Set([...jobs.map((job) => job.item.key), ...store.knownItems(projectId)]);
  const marks = store.marks(projectId);
  const ignored = ignoredFor(ctx, projectId, marks);
  const keys = [...new Set([...marks, ...(await trustedKeys(ctx, projectId, consentAt))])];
  for (const key of keys.filter((candidate) => !known.has(candidate) && !ignored.has(candidate)).slice(0, room)) {
    // The reads above took time: what the person decided meanwhile counts, before each job.
    if (!mayQueue(ctx, projectId)) return;
    // A mark is a person's own choice; a labeled issue must still be trusted when it is read again to be queued.
    const result = await enqueue(ctx, projectId, [key], marks.includes(key) ? {} : { requireTrusted: true });
    if ('error' in result) {
      log(`factory: autopilot ${key}: ${result.error}`);
      if (result.error === missingItem(key)) ignored.add(key);
    }
  }
}

export { autopilot, mayQueue };
