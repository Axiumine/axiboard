// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Schedule timing: when a scheduled task is due, in words and in minutes.
// Pure functions over a schedule row's timing fields (every, atHour, atMinute,
// weekday, cron). No timers, no I/O. Main ticks once a minute and asks
// `dueThisMinute`; the renderer asks `nextDueAt` and `describeTiming` to show
// "next run" and the preset in words. Shared by main and the renderer the same
// way snooze.js is.
// A classic script for the pages (the page's window gets the API) and a CommonJS
// module for main: these two names are whatever the host has, so only declared here.
declare const window: Record<string, unknown> | undefined;
declare const module: { exports: unknown } | undefined;

/** A schedule row's timing fields, as far as they are read here. */
interface ScheduleTiming {
  every?: string;
  atHour?: unknown;
  atMinute?: unknown;
  weekday?: unknown;
  cron?: string | null;
  catchUp?: boolean;
  lastRunAt?: string | null;
  created?: string | null;
}

/** Whether a cron expression has its five fields: minute, hour, day of the month, month, day of the week. */
function isFiveFields(parts: string[]): parts is [string, string, string, string, string] {
  return parts.length === 5;
}

const MINUTE_MS = 60 * 1000;
// How far `nextDueAt` looks before giving up: a weekly schedule is at most
// seven days out, and a cron with an impossible date never fires.
const LOOKAHEAD_MINUTES = 8 * 24 * 60;

/** The choices the dialog offers. `every = 'cron'` is never offered: it only comes from an imported file. */
const PRESETS = [
  { every: '15m', label: 'Every 15 minutes' },
  { every: '30m', label: 'Every 30 minutes' },
  { every: 'hour', label: 'Every hour' },
  { every: 'day', label: 'Every day' },
  { every: 'weekdays', label: 'Weekdays' },
  { every: 'week', label: 'Every week' },
];
const EVERY_VALUES = new Set([...PRESETS.map((p) => p.every), 'cron']);
const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

// Check if a cron field matches a value. Supports *, ranges (1-5), lists
// (1,3,5) and steps (*/5). Kept from the old schedule-runner so imported
// crons keep firing exactly as they did.
function cronFieldMatches(field: string, value: number): boolean {
  if (field === '*') return true;
  if (field.startsWith('*/')) {
    const step = parseInt(field.slice(2), 10);
    return step > 0 && value % step === 0;
  }
  if (field.includes(',')) return field.split(',').some((f) => cronFieldMatches(f.trim(), value));
  if (field.includes('-')) {
    const [lo, hi] = field.split('-').map(Number);
    return lo !== undefined && hi !== undefined && value >= lo && value <= hi;
  }
  return parseInt(field, 10) === value;
}

/** A cron expression as text, without the space around it; '' for one that is not truthy. */
const cronText = (cron: unknown, text = String(cron)): string => (cron ? text : '').trim();

/** Whether a 5-field cron expression matches the given local time. */
function cronMatches(cronExpr: unknown, date: Date): boolean {
  const parts = cronText(cronExpr).split(/\s+/);
  if (!isFiveFields(parts)) return false;
  const [minute, hour, dom, month, dow] = parts;
  return cronFieldMatches(minute, date.getMinutes()) && cronFieldMatches(hour, date.getHours()) && cronFieldMatches(dom, date.getDate()) && cronFieldMatches(month, date.getMonth() + 1) && cronFieldMatches(dow, date.getDay());
}

function num(v: unknown, fallback: number): number {
  const n = Number(v);
  return Number.isFinite(n) ? n : fallback;
}

/** Whether a schedule of a time of day runs on `day` of the week; no other kind does. */
function runsOn(schedule: ScheduleTiming, day: number): boolean {
  switch (schedule.every) {
    case 'day':
      return true;
    case 'weekdays':
      return day >= 1 && day <= 5;
    case 'week':
      return day === num(schedule.weekday, 1);
    default:
      return false;
  }
}

/** Does this schedule fire in the minute containing `date` (local time)? */
function dueThisMinute(schedule: ScheduleTiming | null | undefined, date: Date): boolean {
  if (!schedule) return false;
  const minute = date.getMinutes();
  const atMinute = num(schedule.atMinute, 0);
  const isItsTime = date.getHours() === num(schedule.atHour, 9) && minute === atMinute;
  switch (schedule.every) {
    case '15m':
      return minute % 15 === 0;
    case '30m':
      return minute % 30 === 0;
    case 'hour':
      return minute === atMinute;
    case 'cron':
      return cronMatches(schedule.cron, date);
    default:
      return runsOn(schedule, date.getDay()) && isItsTime;
  }
}

/** Start of the minute after `ms`. */
function nextMinuteStart(ms: number): number {
  return Math.floor(ms / MINUTE_MS) * MINUTE_MS + MINUTE_MS;
}

/**
 * The first due minute strictly after `fromMs`, as ms, or null when none is
 * found within the lookahead. Walks minute by minute so it can never
 * disagree with `dueThisMinute`.
 */
function nextDueAt(schedule: ScheduleTiming | null | undefined, fromMs: number): number | null {
  if (!schedule || !EVERY_VALUES.has(String(schedule.every))) return null;
  let t = nextMinuteStart(fromMs);
  for (let i = 0; i < LOOKAHEAD_MINUTES; i++, t += MINUTE_MS) {
    if (dueThisMinute(schedule, new Date(t))) return t;
  }
  return null;
}

/**
 * A run that should have happened while the app was closed: there is a due
 * minute after the last run (or the schedule's creation) and before now.
 */
function missedRun(schedule: ScheduleTiming | null | undefined, nowMs: number): boolean {
  if (!schedule || !schedule.catchUp) return false;
  const since = Date.parse(schedule.lastRunAt || schedule.created || '');
  if (!Number.isFinite(since)) return false;
  const due = nextDueAt(schedule, since);
  return due !== null && due <= nowMs;
}

function timeOfDay(hour: number, minute: number): string {
  const d = new Date(2000, 0, 1, hour, minute, 0, 0);
  return d.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
}

const everyHour = (atMinute: number): string => (atMinute ? `every hour at :${String(atMinute).padStart(2, '0')}` : 'every hour');

/** The timing in words: "every 15 minutes", "every day at 9:00 AM", "Mondays at 9:00 AM". */
function describeTiming(schedule: ScheduleTiming | null | undefined): string {
  if (!schedule) return '';
  const atMinute = num(schedule.atMinute, 0);
  const atHour = num(schedule.atHour, 9);
  switch (schedule.every) {
    case '15m':
      return 'every 15 minutes';
    case '30m':
      return 'every 30 minutes';
    case 'hour':
      return everyHour(atMinute);
    case 'day':
      return `every day at ${timeOfDay(atHour, atMinute)}`;
    case 'weekdays':
      return `weekdays at ${timeOfDay(atHour, atMinute)}`;
    case 'week':
      return `${WEEKDAYS[num(schedule.weekday, 1)] || 'Monday'}s at ${timeOfDay(atHour, atMinute)}`;
    case 'cron':
      return describeCron(schedule.cron);
    default:
      return '';
  }
}

/** Plain words for the crons an imported file is likely to have; the raw string otherwise. */
function describeCron(cron: unknown): string {
  const preset = presetFromCron(cron);
  if (preset) return describeTiming(preset) + ' (from file)';
  const [minute = '', ...others] = cronText(cron).split(/\s+/);
  if (others.length === 4 && /^\*\/\d+$/.test(minute) && others.every((p) => p === '*')) {
    return `every ${minute.slice(2)} minutes (from file)`;
  }
  return `cron ${cronText(cron)} (from file)`;
}

/** A cron field that is a number, null for any other. */
const numberIn = (field: string): number | null => (/^\d+$/.test(field) ? Number(field) : null);

const isOutside = (value: number | null, most: number): boolean => value !== null && (value < 0 || value > most);

/** The preset of a cron that runs in every hour: every 15 or 30 minutes, or once at a minute. */
function hourlyPreset(field: string, atMinute: number | null): ScheduleTiming | null {
  if (field === '*/15') return { every: '15m' };
  if (field === '*/30') return { every: '30m' };
  return atMinute === null ? null : { every: 'hour', atMinute };
}

/** The preset of a cron that runs at one time of day, on the days `dow` says. */
function dailyPreset(dow: string, atHour: number, atMinute: number): ScheduleTiming | null {
  if (dow === '*') return { every: 'day', atHour, atMinute };
  if (dow === '1-5') return { every: 'weekdays', atHour, atMinute };
  // nosemgrep: ajinabraham.njsscan.dos.regex_dos.regex_dos -- anchored, one digit, with nothing repeated
  if (/^[0-6]$/.test(dow)) return { every: 'week', atHour, atMinute, weekday: Number(dow) };
  return null;
}

/**
 * The preset a cron expression is exactly equivalent to, as timing fields,
 * or null when no preset fits and the cron has to be kept as is.
 */
function presetFromCron(cron: unknown): ScheduleTiming | null {
  const parts = cronText(cron).split(/\s+/);
  if (!isFiveFields(parts)) return null;
  const [minute, hour, dom, month, dow] = parts;
  if (dom !== '*' || month !== '*') return null;
  const m = numberIn(minute);
  const h = numberIn(hour);
  if (isOutside(m, 59) || isOutside(h, 23)) return null;
  if (hour === '*' && dow === '*') return hourlyPreset(minute, m);
  return m === null || h === null ? null : dailyPreset(dow, h, m);
}

/** "in 12 min", "in 3 h", "tomorrow 9:00 AM", "Mon 9:00 AM", else "Sep 20, 9:00 AM". */
function describeNextRun(dueMs: number, nowMs: number): string {
  if (!Number.isFinite(dueMs)) return '';
  const delta = dueMs - nowMs;
  if (delta < 90 * 1000) return 'in a minute';
  if (delta < 60 * MINUTE_MS) return `in ${Math.round(delta / MINUTE_MS)} min`;
  const due = new Date(dueMs);
  const time = due.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
  const startOfToday = new Date(nowMs);
  startOfToday.setHours(0, 0, 0, 0);
  const dayDelta = Math.floor((dueMs - startOfToday.getTime()) / (24 * 60 * MINUTE_MS));
  if (dayDelta === 0) return `today ${time}`;
  if (dayDelta === 1) return `tomorrow ${time}`;
  if (dayDelta > 1 && dayDelta < 7) return `${due.toLocaleDateString(undefined, { weekday: 'short' })} ${time}`;
  return `${due.toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}, ${time}`;
}

(function (root: Record<string, unknown>) {
  const api = { PRESETS, EVERY_VALUES, WEEKDAYS, cronMatches, dueThisMinute, nextDueAt, missedRun, describeTiming, presetFromCron, describeNextRun, timeOfDay };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else Object.assign(root, api);
})(typeof window !== 'undefined' ? window : globalThis);
