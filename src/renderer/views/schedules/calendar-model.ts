// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The month calendar of scheduled tasks, as data: the days of a month grid and, in each, the runs that are planned
// (or, for a one-time task, were: it stays on its day as done or missed). Pure functions over the schedule rows, with
// the clock given in. Repeating tasks are read forward from now with the same timing the app fires them with
// (common/schedule-timing.ts); the ones that run every few minutes or every hour are one entry for a day.
import * as Timing from '../../../common/schedule-timing';

/** A schedule row, as far as the calendar reads it: its timing, and what to call it. */
export type CalendarSchedule = Timing.Timing & { id: string; name: string };

/** One entry of a day. `at` is the minute of the run, or the start of the day when `allDay`: it runs many times, or all day. */
export interface CalendarRun {
  scheduleId: string;
  name: string;
  at: number;
  allDay: boolean;
  state: 'planned' | 'done' | 'missed';
  /** For an all-day entry: how it runs ("every 15 minutes", "4 runs"). */
  text: string;
}

/** A month: the year and the month from 0. */
export interface Month {
  year: number;
  month: number;
}

export interface CalendarDay {
  /** 2026-12-24 */
  key: string;
  start: number;
  /** The day of the month. */
  day: number;
  inMonth: boolean;
  today: boolean;
  runs: CalendarRun[];
}

/** The runs of one repeating task that are read for a month, and the most of one task in a day that are listed one by one. */
const MAX_RUNS = 400;
const MAX_LISTED = 3;
const FREQUENT = new Set(['15m', '30m', 'hour']);
const pad = (n: number): string => String(n).padStart(2, '0');

export function startOfDay(ms: number): number {
  const d = new Date(ms);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
}

export function dayKey(ms: number): string {
  const d = new Date(ms);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/** The first day of the week for a locale: 0 is Sunday, 1 Monday; Monday when the browser does not say. */
export function firstWeekday(locale: string = navigator.language): number {
  const place: Intl.Locale & { getWeekInfo?: () => { firstDay: number }; weekInfo?: { firstDay: number } } = new Intl.Locale(locale);
  const info = place.getWeekInfo?.() ?? place.weekInfo;
  return info ? info.firstDay % 7 : 1;
}

/** The days a month grid shows: whole weeks, from the first day of the week on or before the 1st. `to` is the day after the last. */
function grid({ year, month }: Month, firstDay: number): { starts: number[]; from: number; to: number } {
  const offset = (new Date(year, month, 1).getDay() - firstDay + 7) % 7;
  const total = Math.ceil((offset + new Date(year, month + 1, 0).getDate()) / 7) * 7;
  const day = (i: number): number => new Date(year, month, 1 - offset + i).getTime();
  return { starts: Array.from({ length: total }, (_, i) => day(i)), from: day(0), to: day(total) };
}

const dayAfter = (start: number): number => {
  const d = new Date(start);
  d.setDate(d.getDate() + 1);
  return d.getTime();
};

function run(schedule: CalendarSchedule, at: number, extra: Partial<CalendarRun> = {}): CalendarRun {
  return { scheduleId: schedule.id, name: schedule.name, at, allDay: false, state: 'planned', text: '', ...extra };
}

/** The run of a one-time task, if it is in [from, to). */
function onceRuns(schedule: CalendarSchedule, from: number, to: number, nowMs: number): CalendarRun[] {
  const at = Date.parse(schedule.runAt || '');
  if (!(at >= from && at < to)) return [];
  return [run(schedule, Math.floor(at / 60000) * 60000, { state: Timing.onceStatus(schedule, nowMs) })];
}

/** A task that runs every few minutes or every hour: one entry for each day that still has a run. */
function frequentRuns(schedule: CalendarSchedule, from: number, to: number, nowMs: number): CalendarRun[] {
  const out: CalendarRun[] = [];
  const text = Timing.describeTiming(schedule);
  for (let start = startOfDay(Math.max(from, nowMs)); start < to; start = dayAfter(start)) {
    const next = Timing.nextDueAt(schedule, Math.max(start, nowMs) - 1);
    if (next !== null && next < dayAfter(start)) out.push(run(schedule, start, { allDay: true, text }));
  }
  return out;
}

/** The runs of the other repeating tasks, one by one from now. */
function repeatingRuns(schedule: CalendarSchedule, from: number, to: number, nowMs: number): CalendarRun[] {
  const out: CalendarRun[] = [];
  let at = Timing.nextDueAt(schedule, Math.max(from, nowMs) - 1);
  while (at !== null && at < to && out.length < MAX_RUNS) {
    out.push(run(schedule, at));
    at = Timing.nextDueAt(schedule, at);
  }
  return out;
}

/** The runs of a task in [from, to). */
export function runsOf(schedule: CalendarSchedule, from: number, to: number, nowMs: number): CalendarRun[] {
  if (schedule.every === 'once') return onceRuns(schedule, from, to, nowMs);
  if (FREQUENT.has(schedule.every ?? '')) return frequentRuns(schedule, from, to, nowMs);
  return repeatingRuns(schedule, from, to, nowMs);
}

/** A task that runs more than MAX_LISTED times in a day is one entry for the day. */
function collapse(runs: CalendarRun[]): CalendarRun[] {
  const groups = new Map<string, CalendarRun[]>();
  for (const r of runs) {
    const group = groups.get(r.scheduleId);
    if (group) group.push(r); else groups.set(r.scheduleId, [r]);
  }
  return [...groups.values()].flatMap(group => (group.length <= MAX_LISTED ? group
    : group.slice(0, 1).map(first => ({ ...first, allDay: true, text: `${group.length} runs` }))));
}

/** The days of the month grid with the runs of every task on each. A day's runs go by time, the all-day ones first. */
export function buildMonth(schedules: CalendarSchedule[], shown: Month, firstDay: number, nowMs: number): CalendarDay[] {
  const { starts, from, to } = grid(shown, firstDay);
  const byDay = new Map<string, CalendarRun[]>();
  for (const schedule of schedules) {
    for (const r of runsOf(schedule, from, to, nowMs)) {
      const key = dayKey(r.at);
      byDay.set(key, [...(byDay.get(key) ?? []), r]);
    }
  }
  const today = dayKey(nowMs);
  return starts.map((start) => {
    const key = dayKey(start);
    const runs = collapse(byDay.get(key) ?? []).sort((a, b) => Number(b.allDay) - Number(a.allDay) || a.at - b.at || a.name.localeCompare(b.name));
    return { key, start, day: new Date(start).getDate(), inMonth: new Date(start).getMonth() === shown.month, today: key === today, runs };
  });
}
