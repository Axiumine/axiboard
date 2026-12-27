// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The periods the Activity tab and the history dialog count over, and the times they make of them.
export type Period = 'week' | 'month' | 'all';

export const PERIODS: readonly { period: Period; label: string; days: number | null }[] = [
  { period: 'week', label: 'Last 7 days', days: 7 },
  { period: 'month', label: 'Last 30 days', days: 30 },
  { period: 'all', label: 'All', days: null },
];

const DAY_MS = 86_400_000;

/** The ISO time a period starts at, or undefined for all of it. */
export function sinceOf(period: Period, now: Date = new Date()): string | undefined {
  const { days } = PERIODS.find((one) => one.period === period) ?? { days: null };
  return days === null ? undefined : new Date(now.getTime() - days * DAY_MS).toISOString();
}

/** The local midnight of a day typed as YYYY-MM-DD, `plus` days on, as an ISO time; undefined when it is not a day. */
function midnight(day: string, plus: number): string | undefined {
  const date = new Date(`${day}T00:00:00`);
  if (Number.isNaN(date.getTime())) return undefined;
  date.setDate(date.getDate() + plus);
  return date.toISOString();
}

/** The start of a day: the local midnight before it. */
export const dayStart = (day: string): string | undefined => midnight(day, 0);

/** The end of a day: the next local midnight, which a search leaves out. */
export const dayEnd = (day: string): string | undefined => midnight(day, 1);
