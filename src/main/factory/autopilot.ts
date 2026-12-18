// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The autopilot: with the user's consent, inside the hours they allow, the factory queues by itself the work items they
// marked and the labeled issues of people who may start work. It queues each item once, within the daily cap.
import type { FactorySettings } from '../../common/factory/types';
import { enqueue, missingItem } from './engine-actions';
import type { EngineCtx } from './engine-core';
import { messageOf, startOfDay } from './engine-core';

/** The labeled issues are read at most this often: each read costs GitHub calls for every issue. */
const ISSUES_MS = 2 * 60 * 1000;

/** Whether the local hour is in [from, to); a window that ends before it starts runs through midnight. */
function insideHours(hours: FactorySettings['hours'], now: Date): boolean {
  if (hours === null) return true;
  const hour = now.getHours();
  return hours.from <= hours.to ? hour >= hours.from && hour < hours.to : hour >= hours.from || hour < hours.to;
}

/** The labeled issues the autopilot may start, read at most every 2 minutes; GitHub being out of reach leaves only the marks. */
async function trustedKeys(ctx: EngineCtx, projectId: string): Promise<string[]> {
  const at = ctx.deps.now().getTime();
  const last = ctx.issuePolls.get(projectId);
  if (last !== undefined && at - last.at < ISSUES_MS) return last.keys;
  let keys: string[] = [];
  try {
    keys = (await ctx.deps.sources.trustedIssues(projectId)).map((item) => item.key);
  } catch (err) {
    ctx.deps.log(`factory: issues of ${projectId}: ${messageOf(err)}`);
  }
  ctx.issuePolls.set(projectId, { at, keys });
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

/** Queues what is marked or labeled and has no job yet (a rejected or stopped one does not come back by itself). */
async function autopilot(ctx: EngineCtx, projectId: string, settings: FactorySettings): Promise<void> {
  const { store, now, log } = ctx.deps;
  if (!settings.autopilot || settings.autopilotConsentAt === undefined) return;
  if (!insideHours(settings.hours, now())) return;
  const jobs = store.listJobs(projectId);
  const waiting = jobs.filter((job) => job.stage === 'queued' && job.startedAt === undefined).length;
  const room = settings.dailyJobs - store.startedSince(projectId, startOfDay(now())) - waiting;
  if (room <= 0) return;
  const known = new Set(jobs.map((job) => job.item.key));
  const marks = store.marks(projectId);
  const ignored = ignoredFor(ctx, projectId, marks);
  const keys = [...new Set([...marks, ...(await trustedKeys(ctx, projectId))])];
  for (const key of keys.filter((candidate) => !known.has(candidate) && !ignored.has(candidate)).slice(0, room)) {
    const result = await enqueue(ctx, projectId, [key]);
    if ('error' in result) {
      log(`factory: autopilot ${key}: ${result.error}`);
      if (result.error === missingItem(key)) ignored.add(key);
    }
  }
}

export { autopilot };
