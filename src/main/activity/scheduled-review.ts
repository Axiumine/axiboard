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
interface ScheduleStarts {
  resolveScheduleLaunch(scheduleId: string): Launch;
  recordScheduleRun(scheduleId: string | null | undefined, sessionId: string): boolean;
}

export const isReviewPrompt = (prompt: string | undefined): boolean => prompt?.trim() === REVIEW_PROMPT;

const NO_PROJECT = 'A review reads the sessions of a project: schedule it in one.';

/** The projects, with their schedules' start as it is here: everything else is theirs, as it is when it is asked for. */
export function withReviews<P extends object>(projects: P, deps: Omit<ReviewDeps, 'launcher' | 'placeOf'>, changed: (projectId: string) => void): P {
  const starts = projects as unknown as ScheduleStarts;
  /** The reviews that are about to start, by their schedule: they are kept once their session has an id. */
  const waiting = new Map<string, PreparedReview['review']>();
  const own: ScheduleStarts = {
    resolveScheduleLaunch(scheduleId) {
      let launch = starts.resolveScheduleLaunch(scheduleId);
      if (launch.error === undefined && isReviewPrompt(launch.schedule.prompt)) {
        const { projectId, projectPath } = launch.target;
        const prepared = projectId ? prepareReview(deps, projectId, projectPath) : { error: NO_PROJECT };
        if ('error' in prepared) {
          launch = prepared;
        } else {
          waiting.set(scheduleId, prepared.review);
          launch = { ...launch, schedule: { ...launch.schedule, prompt: prepared.prompt } };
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
  return Object.create(projects, Object.getOwnPropertyDescriptors(own)) as P;
}
