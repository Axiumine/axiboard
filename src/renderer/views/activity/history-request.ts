// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the history dialog asks of the main process: which of its sections can be had, and the request the choices make.
import { ACTIVITY_USES, HISTORY_SECTIONS } from '../../../../shared/src/activity-text';
import type { ActivitySettings, HistoryRequest, HistorySection } from '../../../../shared/src/activity-types';
import { dayEnd, dayStart, sinceOf } from './period';

/** The sections that need nothing read from the transcripts: the brief and the legend. */
const WITHOUT_INDEX: readonly HistorySection[] = ['prd', 'legend'];

export type HistoryPeriod = 'all' | 'week' | 'month' | 'range';

export const HISTORY_PERIODS: readonly { period: HistoryPeriod; label: string }[] = [
  { period: 'all', label: 'Everything' },
  { period: 'week', label: 'Last 7 days' },
  { period: 'month', label: 'Last 30 days' },
  { period: 'range', label: 'From … to' },
];

/** Why a section cannot be had, or null when it can. Without the settings read yet, everything is on. */
export function unavailable(id: HistorySection, settings: ActivitySettings | null): string | null {
  const section = HISTORY_SECTIONS.find(one => one.id === id);
  if (!settings || WITHOUT_INDEX.includes(id)) return null;
  if (!settings.index) return 'Needs the index of the actions, which is off.';
  if (section?.use && !settings[section.use]) return `Needs "${ACTIVITY_USES.find(one => one.use === section.use)?.label}", which is off.`;
  return null;
}

/** Whether a range of days is the wrong way round (a day typed as YYYY-MM-DD sorts as it reads). */
export const rangeReversed = (from: string, to: string): boolean => from !== '' && to !== '' && from > to;

export interface HistoryChoice {
  /** The sections ticked, whatever they are available. */
  ticked: ReadonlySet<HistorySection>;
  period: HistoryPeriod;
  from: string;
  to: string;
}

/** The sections that will be written: the ticked ones that can be had, in the order of the history. */
export function sectionsOf({ ticked }: HistoryChoice, settings: ActivitySettings | null): HistorySection[] {
  return HISTORY_SECTIONS.filter(one => ticked.has(one.id) && unavailable(one.id, settings) === null).map(one => one.id);
}

/** The request the choices make; the end of the last day is the next midnight, which the engine leaves out. */
export function requestOf(choice: HistoryChoice, settings: ActivitySettings | null): HistoryRequest {
  const { period, from, to } = choice;
  const range = period === 'range';
  const since = range ? dayStart(from) : sinceOf(period);
  const until = range ? dayEnd(to) : undefined;
  return { sections: sectionsOf(choice, settings), ...(since === undefined ? {} : { since }), ...(until === undefined ? {} : { until }) };
}
