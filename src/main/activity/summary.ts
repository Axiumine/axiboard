// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the activity of a project comes to, for its Overview: what its sessions cost this week, by CLI, in one question to the
// database; and all that the widgets of the activity show, which the indexing worker counts (counts.ts).
import type { ActivityProgress, ActivityReview, ActivitySettings } from '../../../shared/src/activity-types';
import type { CliModel, CliSession } from './cost-queries';
import { NOTHING_COUNTED, type ActivityCounts } from './counts';
import { rangeOf, type ActivityService } from './service';
import type { CliCost } from './queries';
import { dayOf } from './store';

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

/** What the Activity tab counts over when it opens. */
const SHOWN_DAYS = 30;
const DAY_MS = 86_400_000;
const WEEKS = 8;

export interface ActivitySummary extends Pick<ActivityCounts, 'totals' | 'tools' | 'commands'> {
  progress: ActivityProgress | null;
  /** Null, as `reviews`, when the project has the review of the harness off. */
  signals: ActivityCounts['signals'] | null;
  reviews: ActivityReview[] | null;
  /** Null when the project does not count costs. `weeks` has the last 8, also those without any; the titles are those of now. */
  costs: {
    weeks: { week: string; costs: CliCost[] }[];
    models: CliModel[];
    sessions: (Omit<CliSession, 'title'> & { title: string })[];
    total: number;
  } | null;
}

/** The Mondays of the last weeks, this one the last. */
const mondaysTo = (now: Date): Date[] => {
  const monday = mondayOf(now);
  return Array.from({ length: WEEKS }, (_, index) => new Date(monday.getFullYear(), monday.getMonth(), monday.getDate() - 7 * (WEEKS - 1 - index)));
};

type SummaryService = Pick<ActivityService, 'settings' | 'sessionsOf' | 'titleOf' | 'reviews' | 'progress' | 'count'>;

/** What the widgets of the activity show of a project, counted as its tab counts; null when the project keeps none of it. */
export async function summary(service: SummaryService, projectId: string, now: Date): Promise<ActivitySummary | null> {
  const { index, cost, review, output = false } = service.settings(projectId);
  if (!index) return null;
  const sessionIds = service.sessionsOf(projectId).map(({ sessionId }) => sessionId);
  const mondays = mondaysTo(now).map((monday) => monday.toISOString());
  const since = new Date(now.getTime() - SHOWN_DAYS * DAY_MS).toISOString();
  const [firstWeek = since] = mondays;
  // Without a session there is nothing to count, and the worker may be busy with its first pass over the transcripts.
  const { totals, tools, commands, signals, weeks, models, costly } = sessionIds.length ? await service.count({ sessionIds, since, firstWeek, cost, review, output }) : NOTHING_COUNTED;
  return {
    progress: service.progress(),
    totals,
    tools,
    commands,
    signals: review ? signals : null,
    reviews: review ? service.reviews(projectId) : null,
    costs: cost
      ? {
          weeks: mondays.map(dayOf).map((monday) => ({ week: monday, costs: weeks.filter(({ week }) => week === monday) })),
          models,
          sessions: costly.sessions.map((session) => ({ ...session, title: service.titleOf(session) })),
          total: costly.total,
        }
      : null,
  };
}
