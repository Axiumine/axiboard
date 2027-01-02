// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Usage limits (get-usage, get-codex-usage) and Claude's activity
// (get-stats, from ~/.claude/stats-cache.json), as the desktop shows them.
import { isList } from './is-record';
import { fieldsOf, readTime } from './quota-bars';

type LimitRow = { label: string; percent: number; reset: string | null; warning: boolean };
type Fields = Record<string, unknown>;

const UNUSED = 'Not used on this computer.';

const textOf = (value: unknown): string | null => (typeof value === 'string' && value !== '' ? value : null);
const countOf = (value: unknown): number => Number(value) || 0;

function limitRow(label: string, percent: number, { reset, severity }: { reset: unknown; severity?: unknown }): LimitRow {
  return { label, percent, reset: textOf(reset), warning: severity === 'warning' || severity === 'critical' || percent >= 90 };
}

/** Why the usage could not be had, or null when it was. */
function failureOf({ _error, message, _rateLimited, retryAfterSeconds }: Fields): string | null {
  if (_error) return textOf(message) ?? 'Could not read the usage.';
  if (!_rateLimited) return null;
  return `Asked too often; try again in ${Math.max(1, Math.ceil((countOf(retryAfterSeconds) || 60) / 60))} minutes.`;
}

/** The limits as an answer lists them; else the session's and the week's, as older ones had them. */
function rowsOf({ limits, session, sessionReset, weekAll, weekAllReset }: Fields): LimitRow[] {
  if (isList(limits) && limits.length) {
    return limits.map(fieldsOf).map(({ label, percent, reset, severity }) => limitRow(textOf(label) ?? '', Math.floor(countOf(percent)), { reset, severity }));
  }
  const rows: LimitRow[] = [];
  if (typeof session === 'number') rows.push(limitRow('Current session', session, { reset: sessionReset }));
  if (typeof weekAll === 'number') rows.push(limitRow('Week (all models)', weekAll, { reset: weekAllReset }));
  return rows;
}

/** The limits of one CLI with when they were read, if it is known, or a note on why there are none. */
function limitRows(usage: unknown): { rows: LimitRow[]; readAt?: string; note?: string } {
  const fields = fieldsOf(usage);
  const failure = failureOf(fields);
  if (failure !== null) return { rows: [], note: failure };
  const rows = rowsOf(fields);
  const readAt = readTime(fields);
  return rows.length ? { rows, ...(readAt !== null && { readAt }) } : { rows: [], note: UNUSED };
}

type DayActivity = { date: string; messages: number; sessions: number };

/** The last `days` days up to `today` (YYYY-MM-DD), each with its messages and sessions. */
function recentActivity(stats: unknown, days: number, today: string): DayActivity[] {
  const { dailyActivity } = fieldsOf(stats);
  const listed = isList(dailyActivity) ? dailyActivity.map(fieldsOf) : [];
  const byDate = new Map(listed.map((day) => [day['date'], day]));
  const end = new Date(`${today}T12:00:00Z`);
  const out: DayActivity[] = [];
  for (let i = days - 1; i >= 0; i--) {
    const date = new Date(end.getTime() - i * 86_400_000).toISOString().slice(0, 10);
    const day = byDate.get(date);
    out.push({ date, messages: countOf(day?.['messageCount']), sessions: countOf(day?.['sessionCount']) });
  }
  return out;
}

export type { LimitRow, DayActivity };
export { limitRows, recentActivity };
