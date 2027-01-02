// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The form of a scheduled task, as the phone app and Axiboard Server fill it: how a task's timing reads, and what
// create-schedule or update-schedule gets from the form. Times are those of the device that shows the form.

import type { Schedule } from './remote/dto';

const WEEKDAYS = ['Sundays', 'Mondays', 'Tuesdays', 'Wednesdays', 'Thursdays', 'Fridays', 'Saturdays'];
const pad = (n: number | null | undefined): string => String(n ?? 0).padStart(2, '0');

/** An instant as "2026-12-24 09:30" in the device's time. */
function localMinute(iso: string): string {
  const at = new Date(iso);
  if (Number.isNaN(at.getTime())) return iso;
  return `${at.getFullYear()}-${pad(at.getMonth() + 1)}-${pad(at.getDate())} ${pad(at.getHours())}:${pad(at.getMinutes())}`;
}

/** "Every day at 09:30", "Mondays at 09:00"… */
function scheduleSummary(schedule: Schedule): string {
  const at = `${pad(schedule.atHour ?? 9)}:${pad(schedule.atMinute)}`;
  const when =
    {
      '15m': 'Every 15 minutes',
      '30m': 'Every 30 minutes',
      hour: `Every hour at :${pad(schedule.atMinute)}`,
      day: `Every day at ${at}`,
      weekdays: `Weekdays at ${at}`,
      week: `${WEEKDAYS[schedule.weekday ?? 1]} at ${at}`,
      cron: `Cron ${schedule.cron || ''}`.trim(),
      once: schedule.runAt ? `Once on ${localMinute(schedule.runAt)}` : 'Once',
    }[schedule.every] || schedule.every;
  const waits = schedule.condition ? `${when}, only when something changed` : when;
  return schedule.enabled ? waits : `${waits} (paused)`;
}

/** Why it did not start, a line for each reason, the latest first: "2026-12-24 09:30: nothing new (3 times in a row)". */
function skippedStarts({ skips = [] }: Pick<Schedule, 'skips'>): string[] {
  return skips.map(({ at, text, times }) => {
    const many = times > 1 ? ` (${times} times in a row)` : '';
    return `${localMinute(at)}: ${text}${many}`;
  });
}

type ScheduleForm = {
  name: string;
  prompt: string;
  every: Exclude<Schedule['every'], 'cron'>;
  /** A one-time task's date and time, in the device's time ("2026-12-24 09:30"). */
  date?: string;
  catchUp?: boolean;
  time: string;
  minute: string;
  weekday: number;
  trackId: string | null;
  cli: string | null;
  enabled: boolean;
  /** Whether the timing was touched: a schedule's own timing (a cron or a date, say) is kept otherwise. */
  timingChanged: boolean;
};

type ScheduleTiming = {
  every: ScheduleForm['every'];
  atHour?: number;
  atMinute?: number;
  weekday?: number;
  runAt?: string;
};

/** What create-schedule or update-schedule takes of the form. */
type ScheduleInput = Partial<ScheduleTiming> & {
  name: string;
  prompt: string;
  trackId: string | null;
  cli: string | null;
  enabled: boolean;
  catchUp?: boolean;
};

type ScheduleFields = { fields: ScheduleInput; error?: undefined } | { error: string; fields?: undefined };
type Timing = { fields: ScheduleTiming; error?: undefined } | { error: string; fields?: undefined };

/** "9:30" → [9, 30]; null when it is not a time. */
function parseTime(text: string): [number, number] | null {
  const [hours = '', minutes = '00', ...rest] = text.trim().split(':');
  if (rest.length || !/^\d{1,2}$/.test(hours) || !/^\d\d$/.test(minutes)) return null;
  const hour = Number(hours);
  const minute = Number(minutes);
  return hour <= 23 && minute <= 59 ? [hour, minute] : null;
}

/** "2026-12-24 9:30", in the device's time → the instant as ISO text; null when it is not a date. */
function parseDate(text: string): string | null {
  const match = /^(\d{4})-(\d{1,2})-(\d{1,2})[ T](\d{1,2}:\d{2})$/.exec(text.trim());
  if (!match) return null;
  const [, year, month, day, clock = ''] = match;
  const time = parseTime(clock);
  if (!time) return null;
  const at = new Date(Number(year), Number(month) - 1, Number(day), time[0], time[1]);
  return at.getMonth() === Number(month) - 1 ? at.toISOString() : null;
}

/** What a new one-time task starts on: the next whole hour at least half an hour away. */
function defaultDate(now = Date.now()): string {
  const hour = 3_600_000;
  return localMinute(new Date(Math.ceil((now + hour / 2) / hour) * hour).toISOString());
}

/** A schedule's date as the field shows it. */
function dateText(iso: string | null | undefined): string {
  return iso ? localMinute(iso) : defaultDate();
}

function onceFields(form: ScheduleForm): Timing {
  const at = parseDate(form.date || '');
  return at ? { fields: { every: form.every, runAt: at } } : { error: 'Write the date as 2026-12-24 09:30' };
}

function hourlyFields(form: ScheduleForm): Timing {
  const minute = Number(form.minute);
  if (!/^\d{1,2}$/.test(form.minute.trim()) || minute > 59) return { error: 'The minute goes from 0 to 59' };
  return { fields: { every: form.every, atMinute: minute } };
}

/** Daily, weekdays and weekly: they start at a time of day. */
function clockFields(form: ScheduleForm): Timing {
  const at = parseTime(form.time);
  if (!at) return { error: 'Write the time as 9:30' };
  const [atHour, atMinute] = at;
  return { fields: { every: form.every, atHour, atMinute, ...(form.every === 'week' ? { weekday: form.weekday } : {}) } };
}

/** The fields of the timing the form holds, or what is wrong with it. */
function timingFields(form: ScheduleForm): Timing {
  if (form.every === 'once') return onceFields(form);
  if (form.every === 'hour') return hourlyFields(form);
  if (form.every === '15m' || form.every === '30m') return { fields: { every: form.every } };
  return clockFields(form);
}

/** What create-schedule or update-schedule gets from the form, or what is wrong with it. */
function scheduleFields(existing: Schedule | undefined, form: ScheduleForm): ScheduleFields {
  if (!form.name.trim() || !form.prompt.trim()) return { error: 'A schedule needs a name and a prompt' };
  const fields: ScheduleInput = { name: form.name.trim(), prompt: form.prompt.trim(), trackId: form.trackId, cli: form.cli, enabled: form.enabled };
  if (form.catchUp !== undefined) fields.catchUp = form.catchUp;
  if (existing && !form.timingChanged) return { fields };
  const timing = timingFields(form);
  return timing.fields ? { fields: { ...fields, ...timing.fields } } : timing;
}

export type { ScheduleForm, ScheduleFields, ScheduleInput };
export { scheduleSummary, skippedStarts, defaultDate, dateText, scheduleFields };
