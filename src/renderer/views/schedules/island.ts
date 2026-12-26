// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The scheduled tasks (legacy schedules.js) and the "New squad" dialog (legacy squad-dialog.js) are the modules of
// this folder, imported by their callers; installing them subscribes to main's 'schedule-due', which starts the
// session. (The page globals they published until R23g are the tests': testing/page-names/views/schedules/island.ts.)
import { followConditionsSwitch, subscribeScheduleDue } from './schedules-model';

/** main's 'schedule-due' starts the session; the Conditions switch reloads the list. */
export function installSchedules(): void {
  subscribeScheduleDue();
  followConditionsSwitch();
}

export function installSchedulesIsland(): void {
  installSchedules();
}
