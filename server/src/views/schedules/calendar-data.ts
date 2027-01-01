// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The month of the scheduled tasks that are on: which days have runs, and what a run says.
import type { ScheduleCalendarDay } from '@axiboard/shared/remote/dto';
import { firstWeekdayOf } from '@axiboard/shared/first-weekday';
import { plainText } from '../../ui/plain-text';

/** As the desktop takes it from its locale, here the computer's; Monday in the C locale, which says nothing of a week. */
export const firstDayOf = (locale: string): number => (locale.endsWith('-posix') ? 1 : firstWeekdayOf(locale));

export interface Month {
  readonly year: number;
  /** 0 for January. */
  readonly month: number;
}

export function stepMonth({ year, month }: Month, by: number): Month {
  const at = new Date(year, month + by, 1);
  return { year: at.getFullYear(), month: at.getMonth() };
}

export const monthTitle = ({ year, month }: Month): string => new Date(year, month, 1).toLocaleDateString(undefined, { month: 'long', year: 'numeric' });

export const weeksOf = (days: readonly ScheduleCalendarDay[]): ScheduleCalendarDay[][] => Array.from({ length: Math.ceil(days.length / 7) }, (_, week) => days.slice(week * 7, week * 7 + 7));

export const dayNames = (days: readonly ScheduleCalendarDay[]): string[] => days.slice(0, 7).map((day) => new Date(day.start).toLocaleDateString(undefined, { weekday: 'short' }));

/** "12 •2": the day, and how many runs it has. */
export const dayText = ({ day, runs }: ScheduleCalendarDay): string => (runs.length ? `${day} •${runs.length}` : String(day));

/** "Tuesday, December 15": the day whose runs are listed. */
export const dayTitle = (day: ScheduleCalendarDay): string => new Date(day.start).toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' });

/** The day chosen, else today, else the first of the month. */
export function chosenDay(days: readonly ScheduleCalendarDay[], chosen: string | null): ScheduleCalendarDay | undefined {
  return days.find((day) => day.key === chosen) ?? days.find((day) => day.today) ?? days.find((day) => day.inMonth);
}

/** The day `by` places from the chosen one, inside the grid. */
export function moveDay(days: readonly ScheduleCalendarDay[], chosen: string | null, by: number): string | null {
  const from = chosenDay(days, chosen);
  const at = days.findIndex((day) => day === from);
  return days[Math.max(0, Math.min(days.length - 1, at + by))]?.key ?? chosen;
}

export function runText(run: ScheduleCalendarDay['runs'][number]): string {
  const time = run.allDay ? run.text : new Date(run.at).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
  // A session may have written the name.
  return `${time} · ${plainText(run.name)} · ${run.state}`;
}

export function skippedText(skipped: number): string {
  if (!skipped) return '';
  const tasks = skipped === 1 ? '1 task is' : `${skipped} tasks are`;
  return `${tasks} off or paused, and not shown.`;
}
