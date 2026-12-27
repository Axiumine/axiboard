// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Reopening a project or a track starts its scheduled tasks again, which run
// commands: the user is shown each one and says yes first.

import type { Caller } from '../session-control-read';
import type { ConfirmationDetail } from '../../common/ipc/confirmations-api';
import type { AskUser } from './ask-user';
import { quoted } from './confirm-text';
import type { ScheduleInfo } from './manage-types';
import { scheduleDetails } from './schedule-words';

const CHANGED = 'The scheduled tasks changed after the user was asked, so it stays closed. Call again.';

export interface Reopening {
  /** The project or the track, as the question names it. */
  what: string;
  /** Read again after the yes: the tasks that would start. */
  starting: () => ScheduleInfo[];
  folderOf: (schedule: ScheduleInfo) => string;
}

const taskDetails = (schedule: ScheduleInfo, folderOf: Reopening['folderOf']): ConfirmationDetail[] =>
  scheduleDetails({
    schedule,
    project: null,
    folder: folderOf(schedule),
    cli: schedule.cli ?? "the track's or claude",
  });

/** Resolves true when the user said yes to starting them, false when there is nothing to ask. */
export async function confirmReopening({ askUser, refuse }: { askUser: AskUser; refuse: (message: string) => never }, caller: Caller, { what, starting, folderOf }: Reopening, signal?: AbortSignal): Promise<boolean> {
  const before = starting();
  if (!before.length) return false;
  const details = before.flatMap((schedule) => taskDetails(schedule, folderOf));
  await askUser(caller, { tool: 'update_project', title: `Reopen ${quoted(what)} and start its scheduled tasks again`, details }, signal);
  const shown = JSON.stringify(details);
  if (JSON.stringify(starting().flatMap((schedule) => taskDetails(schedule, folderOf))) !== shown) refuse(CHANGED);
  return true;
}
