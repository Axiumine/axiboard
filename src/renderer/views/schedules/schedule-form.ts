// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the schedule dialog (ScheduleDialog.tsx) reads from its fields and
// offers in them: the timing a preset and its fields say, the value of a
// date-time field, and the CLIs of its list.
import type { HarnessAnswer } from '../../../common/ipc/p3-answers';
import type { ScheduleTiming } from './schedule-time-globals';
import type { Schedule } from './schedules-model';

export interface CliOption {
  id: string;
  label: string;
}

export const pad2 = (n: number): string => String(n).padStart(2, '0');

/** A date-time field's value ("2026-12-24T09:00", local time) for an instant. */
export const localInput = (ms: number): string => {
  const d = new Date(ms);
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}T${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
};

/** What the timing's fields hold: their own text. */
export interface TimingValues {
  minute: string | undefined;
  time: string | undefined;
  weekday: string | undefined;
  runAt: string | undefined;
}

/** The instant of a date-time field: it holds local time, main keeps the instant. */
const instantOf = (runAt: string | undefined): string | null => {
  const at = Date.parse(String(runAt));
  return Number.isFinite(at) ? new Date(at).toISOString() : null;
};

/** The hour and minute of a time field, 09:00 when it holds none. */
const dayTime = (time: string | undefined): { atHour: number; atMinute: number } => {
  const parts = (time || '09:00').split(':').map(Number);
  const hour = parts.at(0) ?? NaN;
  const minute = parts.at(1) ?? NaN;
  return { atHour: Number.isFinite(hour) ? hour : 9, atMinute: Number.isFinite(minute) ? minute : 0 };
};

/** The timing the form's fields say for a preset (the values are the fields' own text). */
export function readTiming(every: string, cron: string | null, values: TimingValues): ScheduleTiming {
  const t: ScheduleTiming = { every, atHour: null, atMinute: null, weekday: null, cron: null };
  if (every === 'cron') { t.cron = cron; return t; }
  if (every === 'once') {
    t.runAt = instantOf(values.runAt);
    return t;
  }
  if (every === 'hour') t.atMinute = Number(values.minute) || 0;
  if (['day', 'weekdays', 'week'].includes(every)) Object.assign(t, dayTime(values.time));
  if (every === 'week') t.weekday = Number(values.weekday) || 0;
  return t;
}

/** What a new one-shot starts on: the next whole hour that is at least half an hour away. */
export const defaultRunAt = (): string => {
  const hour = 60 * 60 * 1000;
  return localInput(Math.ceil((Date.now() + hour / 2) / hour) * hour);
};

// The CLI list comes from the harness registry, like the track row's does,
// so a CLI added later appears here and one switched off in settings does
// not. A schedule already naming a disabled one keeps it, visibly.
export function cliOptionList(harnesses: HarnessAnswer[], isProject: boolean, schedule: Schedule | null): CliOption[] {
  const options: CliOption[] = [{ id: '', label: isProject ? 'Track default' : 'Default (Claude)' }, ...harnesses.map(h => ({ id: h.id, label: h.label }))];
  if (schedule?.cli && !options.some(o => o.id === schedule.cli)) options.push({ id: schedule.cli, label: `${schedule.cli} (off in settings)` });
  return options;
}
