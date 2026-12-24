// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the activity of a project comes to, for its Overview: what its sessions cost this week, by CLI. It is one question to
// the database, about what the indexing worker already read from the transcripts.
import type { ActivitySettings } from '../../../shared/src/activity-types';
import { rangeOf, type ActivityService } from './service';
import type { CliCost } from './queries';

export interface WeekCost {
  costs: CliCost[];
  /** The transcripts of before are still being read: there may be more. */
  isPartial: boolean;
}

export type WeekCostAnswer = WeekCost | { off: keyof Pick<ActivitySettings, 'index' | 'cost'> };

/** The midnight Monday began at, where the computer is: counted on the calendar, as a day may have 23 or 25 hours. */
export function mondayOf(now: Date): Date {
  const daysSince = (now.getDay() + 6) % 7;
  return new Date(now.getFullYear(), now.getMonth(), now.getDate() - daysSince);
}

/** What a project cost from Monday on; or which of its settings, turned off, keeps nothing to count. */
export function weekCost(service: Pick<ActivityService, 'settings' | 'sessionsOf' | 'queries' | 'isReadingPast'>, projectId: string, now: Date): WeekCostAnswer {
  const { index, cost } = service.settings(projectId);
  if (!index) return { off: 'index' };
  if (!cost) return { off: 'cost' };
  const sessionIds = service.sessionsOf(projectId).map(({ sessionId }) => sessionId);
  return { costs: service.queries.costs(rangeOf(sessionIds, { since: mondayOf(now).toISOString() })), isPartial: service.isReadingPast() };
}
