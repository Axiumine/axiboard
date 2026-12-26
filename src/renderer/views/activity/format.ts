// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// How the Activity tab writes times, states and the totals line: what is shared with the phone is in shared/src/activity-text.ts.
import { costText, formatTokens, times, tokenTotal } from '../../../../shared/src/activity-text';
import type { ActionState, ActivityOverview } from '../../../../shared/src/activity-types';

const WHEN = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
const CLOCK = new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' });
const DAY = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric' });

/** Day and hour of an ISO time, in local time: `Dec 18, 14:32`. A time that is not one is written as it is. */
export function formatWhen(iso: string): string {
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? iso : WHEN.format(date);
}

/** The hour of an ISO time: `14:32:07`. */
export function formatClock(iso: string): string {
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? iso : CLOCK.format(date);
}

/** A day typed as YYYY-MM-DD, as `Dec 15`. */
export function formatDay(day: string): string {
  return DAY.format(new Date(`${day}T00:00:00`));
}

/** The mark of how an action ended, and what it says. */
export const STATE_MARKS: Record<ActionState, { mark: string; label: string }> = {
  ok: { mark: '\u2713', label: 'Finished' },
  error: { mark: '\u2717', label: 'Failed' },
  stopped: { mark: '\u2298', label: 'Refused or stopped' },
  open: { mark: '\u2026', label: 'No result yet' },
};

/** The totals of the bar in one line; tokens and cost only for a project that shows them. */
export function totalsText({ totals, usage, settings }: ActivityOverview): string {
  const parts = [times(totals.sessions, 'session'), times(totals.actions, 'action'), times(totals.errors, 'error')];
  if (totals.agents > 0) parts.push(times(totals.agents, 'subagent'));
  if (settings.cost && usage.length > 0) parts.push(`${formatTokens(usage.reduce((sum, one) => sum + tokenTotal(one), 0))} tokens`, costText(usage));
  return parts.join(' \u00b7 ');
}
