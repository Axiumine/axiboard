// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The timing of a scheduled task, one-shots included: schedule-time.ts answers
// for the repeating presets and imported crons, and this module adds `every =
// 'once'`, a task that runs at the minute of its `runAt` and never again.
// Main and the renderer ask here, and get schedule-time's own answer for any
// other timing. Pure functions, no timers, no I/O.
import { narrowed } from './narrow';
import * as ScheduleTimeModule from './schedule-time';

/** A schedule row's timing fields, as far as they are read here. */
export interface Timing {
  every?: string;
  atHour?: unknown;
  atMinute?: unknown;
  weekday?: unknown;
  cron?: string | null;
  /** `every = 'once'`: the instant of its one run, ISO text. */
  runAt?: string | null;
  /** A row keeps it as 0 or 1. */
  catchUp?: boolean | number;
  lastRunAt?: string | null;
  created?: string | null;
}

export interface Preset {
  every: string;
  label: string;
}

type Schedule = Timing | null | undefined;

interface RepeatingTimes {
  PRESETS: Preset[];
  EVERY_VALUES: Set<string>;
  dueThisMinute(schedule: Schedule, date: Date): boolean;
  nextDueAt(schedule: Schedule, fromMs: number): number | null;
  missedRun(schedule: Schedule, nowMs: number): boolean;
  describeTiming(schedule: Schedule): string;
  presetFromCron(cron: unknown): { every: string; atHour?: number | null; atMinute?: number | null; weekday?: number | null } | null | undefined;
  describeNextRun(dueMs: number, nowMs: number): string;
}

const MINUTE_MS = 60 * 1000;

const hasDefault = (value: object): value is { default: unknown } => 'default' in value;
const isRepeatingTimes = (value: unknown): value is RepeatingTimes => typeof value === 'object' && value !== null && 'EVERY_VALUES' in value;

/** schedule-time's API: a classic script for the pages, a CommonJS module for main. */
function repeating(): RepeatingTimes {
  const module: object = ScheduleTimeModule;
  return narrowed((hasDefault(module) && module.default) || module, isRepeatingTimes, 'the repeating times of schedule-time');
}

/** The choices of the dialog: the repeating ones, then the one-shot. */
export const PRESETS: Preset[] = [...repeating().PRESETS, { every: 'once', label: 'Once' }];
export const EVERY_VALUES: Set<string> = new Set([...repeating().EVERY_VALUES, 'once']);

/** The minute (ms) a one-shot runs in; NaN when `runAt` is not a date, and every comparison with it is false. */
const minuteOf = (iso: string | null | undefined): number => Math.floor(Date.parse(iso || '') / MINUTE_MS) * MINUTE_MS;

/**
 * A one-shot has run when its last run is at or after its minute. A run made
 * by hand before that minute does not use it up, and moving `runAt` to a later
 * time makes it due again.
 */
const ran = (schedule: Timing, at: number): boolean => Date.parse(schedule.lastRunAt || '') >= at;

const isOnce = (schedule: Schedule): schedule is Timing => schedule?.every === 'once';

/** When a run is due, in words: "in 12 min", "tomorrow 9:00 AM", "Sep 20, 9:00 AM". */
export const describeNextRun: RepeatingTimes['describeNextRun'] = (dueMs, nowMs) => repeating().describeNextRun(dueMs, nowMs);

/** The preset an imported cron expression is, when it is one. */
export const presetFromCron: RepeatingTimes['presetFromCron'] = (cron) => repeating().presetFromCron(cron);

/** Does this schedule fire in the minute containing `date`? */
export function dueThisMinute(schedule: Schedule, date: Date): boolean {
  if (!isOnce(schedule)) return repeating().dueThisMinute(schedule, date);
  const at = minuteOf(schedule.runAt);
  return at === Math.floor(date.getTime() / MINUTE_MS) * MINUTE_MS && !ran(schedule, at);
}

/** The first due minute strictly after `fromMs`, or null when there is none. */
export function nextDueAt(schedule: Schedule, fromMs: number): number | null {
  if (!isOnce(schedule)) return repeating().nextDueAt(schedule, fromMs);
  const at = minuteOf(schedule.runAt);
  return at > Math.floor(fromMs / MINUTE_MS) * MINUTE_MS && !ran(schedule, at) ? at : null;
}

/** A run that should have happened while the app was closed, for a schedule that asked to catch up. */
export function missedRun(schedule: Schedule, nowMs: number): boolean {
  if (!isOnce(schedule)) return repeating().missedRun(schedule, nowMs);
  const since = Date.parse(schedule.lastRunAt || schedule.created || '');
  if (!schedule.catchUp || !Number.isFinite(since)) return false;
  const due = nextDueAt(schedule, since);
  return due !== null && due <= nowMs;
}

/** The timing in words: "once on Dec 24, 2026 at 9:00 AM", or "once" while no date is set. */
export function describeTiming(schedule: Schedule): string {
  if (!isOnce(schedule)) return repeating().describeTiming(schedule);
  const at = minuteOf(schedule.runAt);
  if (!Number.isFinite(at)) return 'once';
  const day = new Date(at).toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' });
  return `once on ${day} at ${new Date(at).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })}`;
}

/** Where a one-shot is: not yet ("planned"), run ("done"), or its minute went by with no run ("missed"). */
export function onceStatus(schedule: Timing, nowMs: number): 'planned' | 'done' | 'missed' {
  const at = minuteOf(schedule.runAt);
  if (ran(schedule, at)) return 'done';
  return at > nowMs ? 'planned' : 'missed';
}

/** "10:15", with the date when it was not today. */
export function checkTime(at: string, now: number): string {
  const date = new Date(at);
  const time = date.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
  const day = date.toDateString() === new Date(now).toDateString() ? '' : `${date.toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}, `;
  return `${day}${time}`;
}
