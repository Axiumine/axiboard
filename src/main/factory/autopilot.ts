// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The autopilot: with the user's consent, inside the hours they allow, the factory queues by itself the work items they
// marked and the labeled issues of people who may start work. It queues each item once, within the daily cap.
import type { FactorySettings } from '../../common/factory/types';
import type { EngineCtx } from './engine-core';
import { messageOf, startOfDay } from './engine-core';
import { enqueue } from './engine-actions';

/** Whether the local hour is in [from, to); a window that ends before it starts runs through midnight. */
function insideHours(hours: FactorySettings['hours'], now: Date): boolean {
  if (hours === null) return true;
  const hour = now.getHours();
  return hours.from <= hours.to ? hour >= hours.from && hour < hours.to : hour >= hours.from || hour < hours.to;
}

/** The labeled issues the autopilot may start; GitHub being out of reach leaves only the marks. */
async function trustedKeys(ctx: EngineCtx, projectId: string): Promise<string[]> {
  try {
    return (await ctx.deps.sources.trustedIssues(projectId)).map((item) => item.key);
  } catch (err) {
    ctx.deps.log(`factory: issues of ${projectId}: ${messageOf(err)}`);
    return [];
  }
}

/** Queues what is marked or labeled and has no job yet (a rejected or stopped one does not come back by itself). */
async function autopilot(ctx: EngineCtx, projectId: string, settings: FactorySettings): Promise<void> {
  const { store, now, log } = ctx.deps;
  if (!settings.autopilot || settings.autopilotConsentAt === undefined) return;
  if (!insideHours(settings.hours, now())) return;
  const room = settings.dailyJobs - store.startedSince(projectId, startOfDay(now()));
  if (room <= 0) return;
  const known = new Set(store.listJobs(projectId).map((job) => job.item.key));
  const keys = [...new Set([...store.marks(projectId), ...(await trustedKeys(ctx, projectId))])];
  for (const key of keys.filter((candidate) => !known.has(candidate)).slice(0, room)) {
    const result = await enqueue(ctx, projectId, [key]);
    if ('error' in result) log(`factory: autopilot ${key}: ${result.error}`);
  }
}

export { autopilot };
