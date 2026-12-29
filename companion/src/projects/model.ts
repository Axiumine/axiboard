// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Projects as the desktop's Projects tab shows them (public/projects-view.js
// in axiboard): grouped by state, rolled up from their sessions, with the
// same prompts for starting a session on part of the plan.

import type { Phase, PlanItem, Project, ProjectFolder, ProjectPlan, Schedule, Track } from '@axiboard/shared/remote/dto';

// The desktop's answers, in the remote contract (@axiboard/shared/remote/dto).
export type { Phase, PlanItem, Project, ProjectFolder, ProjectPlan, Schedule, Track };

// Shared with Axiboard Server: shared/src/project-groups.ts and shared/src/plan-prompts.ts.
export * from '@axiboard/shared/project-groups';
export * from '@axiboard/shared/plan-prompts';

const WEEKDAYS = ['Sundays', 'Mondays', 'Tuesdays', 'Wednesdays', 'Thursdays', 'Fridays', 'Saturdays'];
const pad = (n: number | null | undefined) => String(n ?? 0).padStart(2, '0');

/** An instant as "2026-12-24 09:30" in the phone's time. */
function localMinute(iso: string): string {
  const at = new Date(iso);
  if (Number.isNaN(at.getTime())) return iso;
  return `${at.getFullYear()}-${pad(at.getMonth() + 1)}-${pad(at.getDate())} ${pad(at.getHours())}:${pad(at.getMinutes())}`;
}

/** "Every day at 09:30", "Mondays at 09:00"… */
export function scheduleSummary(schedule: Schedule): string {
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

export type ScheduleForm = {
  name: string;
  prompt: string;
  every: Exclude<Schedule['every'], 'cron'>;
  /** A one-time task's date and time, in the phone's time ("2026-12-24 09:30"). */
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

/** "9:30" → [9, 30]; null when it is not a time. */
function parseTime(text: string): [number, number] | null {
  const match = /^(\d{1,2})(?::(\d{2}))?$/.exec(text.trim());
  if (!match) return null;
  const hour = Number(match[1]);
  const minute = Number(match[2] || 0);
  return hour <= 23 && minute <= 59 ? [hour, minute] : null;
}

/** "2026-12-24 9:30", in the phone's time → the instant as ISO text; null when it is not a date. */
function parseDate(text: string): string | null {
  const match = /^(\d{4})-(\d{1,2})-(\d{1,2})[ T](\d{1,2}:\d{2})$/.exec(text.trim());
  const time = match ? parseTime(match[4]) : null;
  if (!match || !time) return null;
  const at = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]), time[0], time[1]);
  return at.getMonth() === Number(match[2]) - 1 ? at.toISOString() : null;
}

/** What a new one-time task starts on: the next whole hour at least half an hour away. */
export function defaultDate(now = Date.now()): string {
  const hour = 3_600_000;
  return localMinute(new Date(Math.ceil((now + hour / 2) / hour) * hour).toISOString());
}

/** A schedule's date as the field shows it. */
export function dateText(iso: string | null | undefined): string {
  return iso ? localMinute(iso) : defaultDate();
}

/** What create-schedule or update-schedule gets from the form, or what is wrong with it. */
export function scheduleFields(existing: Schedule | undefined, form: ScheduleForm): { fields: Record<string, unknown>; error?: undefined } | { error: string; fields?: undefined } {
  if (!form.name.trim() || !form.prompt.trim()) return { error: 'A schedule needs a name and a prompt' };
  const fields: Record<string, unknown> = { name: form.name.trim(), prompt: form.prompt.trim(), trackId: form.trackId, cli: form.cli, enabled: form.enabled };
  if (form.catchUp !== undefined) fields.catchUp = form.catchUp;
  if (existing && !form.timingChanged) return { fields };
  fields.every = form.every;
  if (form.every === 'once') {
    const at = parseDate(form.date || '');
    if (!at) return { error: 'Write the date as 2026-12-24 09:30' };
    fields.runAt = at;
  } else if (form.every === 'hour') {
    const minute = Number(form.minute);
    if (!/^\d{1,2}$/.test(form.minute.trim()) || minute > 59) return { error: 'The minute goes from 0 to 59' };
    fields.atMinute = minute;
  } else if (form.every === 'day' || form.every === 'weekdays' || form.every === 'week') {
    const at = parseTime(form.time);
    if (!at) return { error: 'Write the time as 9:30' };
    [fields.atHour, fields.atMinute] = at;
    if (form.every === 'week') fields.weekday = form.weekday;
  }
  return { fields };
}
