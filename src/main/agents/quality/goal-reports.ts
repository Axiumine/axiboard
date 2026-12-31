// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The control core with the reports of the sessions that were given a condition (done_when): wait_for_sessions and
// read_session answer them beside their own answer.

import { fieldsOf, isList } from '../../../common/unknown-values';
import type { CallOutcome, SessionControl } from '../../session-control';
import { qualityHooks } from './hooks';

/** The sessions a call is about. */
function askedAbout(name: string, args: unknown, value: unknown): string[] {
  if (name === 'read_session') return [String(fieldsOf(args).sessionId)];
  const { done } = fieldsOf(value);
  return name === 'wait_for_sessions' && isList(done) ? done.map((one) => String(fieldsOf(one).sessionId)) : [];
}

async function withReports(outcome: CallOutcome, name: string, args: unknown): Promise<CallOutcome> {
  if (!outcome.ok || !('value' in outcome)) return outcome;
  const reports = (await Promise.all(askedAbout(name, args, outcome.value).map((id) => qualityHooks.goalReport(id)))).filter((report) => report !== null);
  return reports.length ? { ok: true, value: { ...fieldsOf(outcome.value), reports } } : outcome;
}

export function withGoalReports<Control extends Pick<SessionControl, 'call'>>(control: Control): Control {
  // Over the core itself, not a copy of it: what it has not of its own is read from it when asked.
  return Object.assign(Object.create(control) as Control, {
    async call(callerId: string, name: string, args: unknown, context?: { signal?: AbortSignal }): Promise<CallOutcome> {
      return withReports(await control.call(callerId, name, args, context), name, args);
    },
  });
}
