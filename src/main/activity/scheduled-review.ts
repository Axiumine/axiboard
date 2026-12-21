// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A review of the harness as a scheduled task: its prompt is only
// REVIEW_PROMPT, and what the session is told to read is written each time the
// task starts, as for the button (review.ts). It stands between the schedules
// (projects.ts) and what starts them: the clock, "Run now" and a phone. The
// user makes such a task; schedule_task refuses it to a session, because a
// review may read sessions that the session that asks for it may not.
import { REVIEW_PROMPT } from '../../../shared/src/activity-text';
import { prepareReview, type PreparedReview, type ReviewDeps } from './review';

type Launch = { error: string } | { error?: undefined; schedule: { prompt?: string }; target: { projectPath: string; projectId: string | null } };

/** The two moments of a schedule's start (projects.ts): what is to be started, and that it was. */
export interface ScheduleStarts<L extends Launch = Launch> {
  resolveScheduleLaunch(scheduleId: string): L | { error: string };
  recordScheduleRun(scheduleId: string | null | undefined, sessionId: string): boolean;
}

export const isReviewPrompt = (prompt: string | undefined): boolean => prompt?.trim() === REVIEW_PROMPT;

const withPrompt = <L extends Launch>(launch: L, prompt: string): L => ({ ...launch, schedule: { ...(launch as { schedule: object }).schedule, prompt } });

const NO_PROJECT = 'A review reads the sessions of a project: schedule it in one.';

export function withReviews<L extends Launch>(
  starts: ScheduleStarts<L>, deps: Omit<ReviewDeps, 'launcher' | 'placeOf'>, changed: (projectId: string) => void,
): ScheduleStarts<L> {
  /** The reviews that are about to start, by their schedule: they are kept once their session has an id. */
  const waiting = new Map<string, PreparedReview['review']>();
  return {
    resolveScheduleLaunch(scheduleId) {
      let launch = starts.resolveScheduleLaunch(scheduleId);
      if (launch.error === undefined && isReviewPrompt(launch.schedule.prompt)) {
        const { projectId, projectPath } = launch.target;
        const prepared = projectId ? prepareReview(deps, projectId, projectPath) : { error: NO_PROJECT };
        if ('error' in prepared) {
          launch = prepared;
        } else {
          waiting.set(scheduleId, prepared.review);
          launch = withPrompt(launch, prepared.prompt);
        }
      }
      return launch;
    },
    recordScheduleRun(scheduleId, sessionId) {
      const started = scheduleId ?? '';
      const review = waiting.get(started);
      if (review) {
        waiting.delete(started);
        deps.service.store.addReview({ ...review, sessionId });
        changed(review.projectId);
      }
      return starts.recordScheduleRun(scheduleId, sessionId);
    },
  };
}
