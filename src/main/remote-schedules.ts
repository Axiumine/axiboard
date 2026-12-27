// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the scheduled tasks of a paired device need besides the list and its
// edits (remote-api.ts): "Test check" of a condition, which runs its command on
// the computer as the window's button does (a paired device can run any command
// already, and the app shows it in full and asks first), and the month calendar.

import { buildMonth, type CalendarSchedule } from '../common/schedule-calendar';
import { fieldsOf, isList } from '../common/unknown-values';
import type { ScheduleRow } from './project-schedules';
import { allow } from './remote-api';
import { getHandler } from './ipc-registry';
import { fields, isBool, isInt, isString, optional } from './remote-checks';

const isId = isString(200);
const isCondition = fields({ commits: isBool, checks: isBool, pulls: isBool, command: optional(isString(4000)) });

allow('test-schedule-check', [
  fields(
    {
      projectId: optional(isId),
      trackId: optional(isId),
      cwd: optional(isString(4096)),
      cli: optional(isString(40)),
      scheduleId: optional(isId),
      condition: isCondition,
    },
    ['condition'],
  ),
]);

/** A task as 'list-schedules' gives it: a row of the database. */
const isTask = (value: unknown): value is ScheduleRow & CalendarSchedule => typeof fieldsOf(value)['id'] === 'string';

/** The month of the tasks that are on, of one project or of all of them; `skipped` counts the ones that are off. */
async function calendar(_client: unknown, wanted: { year: number; month: number; firstDay: number; projectId?: string | null }) {
  const listed = await getHandler('list-schedules')?.fn(null);
  const all = (isList(listed) ? listed : []).filter(isTask).filter((task) => !wanted.projectId || task.projectId === wanted.projectId);
  // eslint-disable-next-line @typescript-eslint/no-require-imports -- read when called: project-schedules.ts needs the app's database
  const { schedulePausedReason } = require('./project-schedules') as typeof import('./project-schedules');
  const on = all.filter((task) => !schedulePausedReason(task));
  return { days: buildMonth(on, { year: wanted.year, month: wanted.month }, wanted.firstDay, Date.now()), skipped: all.length - on.length };
}

allow('get-schedule-calendar', [fields({ year: isInt(2000, 2200), month: isInt(0, 11), firstDay: isInt(0, 6), projectId: optional(isId) }, ['year', 'month', 'firstDay'])], { run: calendar });
