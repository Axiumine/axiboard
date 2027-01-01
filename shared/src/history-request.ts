// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What "Download the history" asks of the computer: the parts ticked and the period chosen, as the desktop's dialog and
// Axiboard Server make them.
//
// Shared with Axiboard Server (@axiboard/shared): no DOM, no Node.

import { HISTORY_SECTIONS, historyUnavailable } from './activity-text';
import type { ActivitySettings, HistoryRequest, HistorySection } from './activity-types';

type HistoryPeriod = 'all' | 'week' | 'month' | 'range';

const HISTORY_PERIODS: readonly { period: HistoryPeriod; label: string }[] = [
  { period: 'all', label: 'Everything' },
  { period: 'week', label: 'Last 7 days' },
  { period: 'month', label: 'Last 30 days' },
  { period: 'range', label: 'From … to' },
];

const DAY_MS = 86_400_000;

/** Whether a range of days is the wrong way round (a day typed as YYYY-MM-DD sorts as it reads). */
const rangeReversed = (from: string, to: string): boolean => from !== '' && to !== '' && from > to;

/** The local midnight of a day typed as YYYY-MM-DD, `plus` days on, as an ISO time; undefined when it is not a day. */
function midnight(day: string, plus: number): string | undefined {
  const date = new Date(`${day}T00:00:00`);
  if (Number.isNaN(date.getTime())) return undefined;
  date.setDate(date.getDate() + plus);
  return date.toISOString();
}

/** The start of a day: the local midnight before it. */
const dayStart = (day: string): string | undefined => midnight(day, 0);

/** The end of a day: the next local midnight, which a search leaves out. */
const dayEnd = (day: string): string | undefined => midnight(day, 1);

interface HistoryChoice {
  /** The sections ticked, whatever they are available. */
  ticked: ReadonlySet<HistorySection>;
  period: HistoryPeriod;
  from: string;
  to: string;
}

/** The sections that will be written: the ticked ones that can be had, in the order of the history. */
function sectionsOf({ ticked }: HistoryChoice, settings: ActivitySettings | null): HistorySection[] {
  return HISTORY_SECTIONS.filter((one) => ticked.has(one.id) && historyUnavailable(one.id, settings) === null).map((one) => one.id);
}

function startOf({ period, from }: HistoryChoice): string | undefined {
  if (period === 'range') return dayStart(from);
  if (period === 'all') return undefined;
  return new Date(Date.now() - (period === 'week' ? 7 : 30) * DAY_MS).toISOString();
}

/** The request the choices make; the end of the last day is the next midnight, which the engine leaves out. */
function requestOf(choice: HistoryChoice, settings: ActivitySettings | null): HistoryRequest {
  const since = startOf(choice);
  const until = choice.period === 'range' ? dayEnd(choice.to) : undefined;
  return { sections: sectionsOf(choice, settings), ...(since === undefined ? {} : { since }), ...(until === undefined ? {} : { until }) };
}

export type { HistoryChoice };
export { HISTORY_PERIODS, dayEnd, dayStart, rangeReversed, requestOf, sectionsOf };
