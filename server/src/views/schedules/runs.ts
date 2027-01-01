// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// When a task runs next, ran last, and why its checks did not start it, in the words of the desktop.
import type { Project, Schedule } from '@axiboard/shared/remote/dto';
import { relativeTime } from '@axiboard/shared/session-rows';
import { describeNextRun, nextDueAt, type Timing } from '../../../../src/common/schedule-timing';
import { plainText } from '../../ui/kit';

/** Why a task does not start now, or '' when it does. A done project or track pauses its tasks. */
export function pausedText(schedule: Schedule, project: Project | undefined): string {
  if (!schedule.enabled) return 'off';
  if (project?.status === 'done') return 'paused: project done';
  if (project?.tracks.find((track) => track.id === schedule.trackId)?.status === 'done') return 'paused: track done';
  return schedule.conditionsOff ? 'paused: conditions are off' : '';
}

/** The next run by the timing alone: "tomorrow 9:00 AM", or why there is none: a one-time task ran or was missed. */
export function nextRunLabel(schedule: Timing, now: number): string {
  const due = nextDueAt(schedule, now);
  if (due !== null) return describeNextRun(due, now);
  if (schedule.every !== 'once') return 'never';
  return schedule.lastRunAt ? 'done' : 'missed';
}

export const lastRunLabel = (schedule: Schedule, now: number): string => relativeTime(schedule.lastRunAt, now) || 'never';

/** "10:15", with the date when it was not today. */
export function checkTime(at: string, now: number): string {
  const date = new Date(at);
  const time = date.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
  const day = date.toDateString() === new Date(now).toDateString() ? '' : `${date.toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}, `;
  return `${day}${time}`;
}

/** "Last check 10:15: nothing new", or '' with none, and while conditions are off. */
export function lastCheckLabel({ lastCheck, conditionsOff }: Schedule, now: number): string {
  return lastCheck && !conditionsOff ? `Last check ${checkTime(lastCheck.at, now)}: ${plainText(lastCheck.text)}` : '';
}

/** The starts that were skipped, check by check, the latest first. */
export function skipLines(skips: NonNullable<Schedule['skips']>, now: number): string[] {
  return skips.map(({ at, text, times }) => {
    const many = times > 1 ? ` (${times} checks in a row)` : '';
    return `${checkTime(at, now)}: ${plainText(text)}${many}`;
  });
}
