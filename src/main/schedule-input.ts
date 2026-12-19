// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The timing of a scheduled task, as a window, a phone or an agent gives it:
// checked, and made into the fields a row stores. projects.ts keeps the rest of
// a schedule (where it runs, what it starts, who it belongs to).
import { EVERY_VALUES } from '../common/schedule-timing';

/** The timing fields of what a caller sent: anything, until it is checked. */
export interface TimingSpec {
  every?: unknown;
  atHour?: unknown;
  atMinute?: unknown;
  weekday?: unknown;
  cron?: unknown;
  runAt?: unknown;
}

/** The timing a row has. */
export interface ScheduleTiming {
  every: string;
  atHour: number | null;
  atMinute: number | null;
  weekday: number | null;
  cron: string | null;
  runAt: string | null;
}

export type TimingResult = { error: string; timing?: undefined } | { error?: undefined; timing: ScheduleTiming };

const MINUTE_MS = 60 * 1000;
const minuteOf = (text: unknown): number => Math.floor(Date.parse(typeof text === 'string' ? text : '') / MINUTE_MS) * MINUTE_MS;

/**
 * The minute of a one-shot run, as ISO text (UTC), or { error }. A date given
 * without an offset is the computer's local time. A date that is not the one
 * the task has (`current`) has to be a minute that has not started yet, or the
 * tick of that minute is gone and the task would never run.
 */
function normalizeRunAt(value: unknown, current: string | null | undefined): { error: string; runAt?: undefined } | { error?: undefined; runAt: string } {
  const minute = minuteOf(value);
  if (!Number.isFinite(minute)) return { error: 'Pick the date and time of the run' };
  if (minute !== minuteOf(current) && minute <= Math.floor(Date.now() / MINUTE_MS) * MINUTE_MS) return { error: 'Pick a time that is still to come' };
  return { runAt: new Date(minute).toISOString() };
}

type Field = 'atHour' | 'atMinute' | 'weekday';
type Picked = { error: string; value?: undefined } | { error?: undefined; value: number };

// The clock fields each repeating timing takes, in the order they are checked, and the range and default of each.
const RANGES: Record<Field, [lo: number, hi: number, fallback: number]> = { atMinute: [0, 59, 0], atHour: [0, 23, 9], weekday: [0, 6, 1] };
const FIELDS_OF: Record<string, Field[]> = { hour: ['atMinute'], day: ['atMinute', 'atHour'], weekdays: ['atMinute', 'atHour'], week: ['atMinute', 'atHour', 'weekday'] };

const blank = (every: string): ScheduleTiming => ({ every, atHour: null, atMinute: null, weekday: null, cron: null, runAt: null });

/** One clock field, from the spec or else from the row, or its default. */
function pick(spec: TimingSpec, existing: ScheduleTiming | null, key: Field): Picked {
  const raw = spec[key] === undefined ? existing?.[key] : spec[key];
  const [lo, hi, fallback] = RANGES[key];
  if (raw === null || raw === undefined || raw === '') return { value: fallback };
  const n = Number(raw);
  return Number.isInteger(n) && n >= lo && n <= hi ? { value: n } : { error: `${key} must be between ${lo} and ${hi}` };
}

/** Every 15 or 30 minutes, every hour, day, weekday or week: the clock fields it uses. */
function clockTiming(every: string, spec: TimingSpec, existing: ScheduleTiming | null): TimingResult {
  const timing = blank(every);
  for (const key of FIELDS_OF[every] ?? []) {
    const picked = pick(spec, existing, key);
    if (picked.error !== undefined) return { error: picked.error };
    timing[key] = picked.value;
  }
  return { timing };
}

/** Only an imported file gets here, and the dialog never edits the cron: picking a preset replaces it. Keep whatever the row already has. */
function cronTiming(spec: TimingSpec, existing: ScheduleTiming | null): TimingResult {
  const cron = spec.cron === undefined ? existing?.cron : spec.cron;
  if (typeof cron !== 'string' || cron.trim().split(/\s+/).length !== 5) return { error: 'A cron schedule needs five fields' };
  return { timing: { ...blank('cron'), cron: cron.trim() } };
}

function onceTiming(spec: TimingSpec, existing: ScheduleTiming | null): TimingResult {
  const runAt = normalizeRunAt(spec.runAt === undefined ? existing?.runAt : spec.runAt, existing?.every === 'once' ? existing.runAt : null);
  if (runAt.error !== undefined) return { error: runAt.error };
  return { timing: { ...blank('once'), runAt: runAt.runAt } };
}

/** Validate the timing fields of a spec, over the timing the row has (if any). Returns { timing } or { error }. */
export function normalizeScheduleTiming(spec: TimingSpec, existing: ScheduleTiming | null = null): TimingResult {
  const every = spec.every === undefined ? existing?.every : spec.every;
  if (typeof every !== 'string' || !EVERY_VALUES.has(every)) return { error: 'Pick when the task runs' };
  if (every === 'once') return onceTiming(spec, existing);
  if (every === 'cron') return cronTiming(spec, existing);
  return clockTiming(every, spec, existing);
}
