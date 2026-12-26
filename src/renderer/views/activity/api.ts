// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import type { ActivityApi } from '../../../common/ipc/activity-api';

/** The part of window.api that is there: a page of an old test has none of it. */
export const activityApi = (): Partial<ActivityApi> | undefined => window.api;

/** The text of whatever a call threw. */
export const errorText = (cause: unknown): string => (cause instanceof Error ? cause.message : String(cause));

/** An answer that is the engine's error, as its text; null for a good one. */
export function answerError(answer: unknown): string | null {
  if (answer === null || answer === undefined) return 'The activity did not answer.';
  return typeof answer === 'object' && 'error' in answer ? String(answer.error) : null;
}

/** Whether an answer is a good one: there is one, and it is not the engine's error. */
export function isAnswer<T>(answer: T): answer is Exclude<T, { error: string } | null | undefined> {
  return answerError(answer) === null;
}

export const NOT_HERE = 'The activity is not available here.';
