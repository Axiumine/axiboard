// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// "Pick a time…" of Snooze: the day and the hour are written.
import type { Dialogs } from '../../ui/contract';
import { inField, timeOf } from '../sessions/set-aside';

const HOUR_MS = 3_600_000;

/** Asks when a project wakes, suggesting the next round hour; null when left, or for what is no time ahead. */
export async function pickWakeTime(dialogs: Dialogs, name: string, now: Date): Promise<string | null> {
  const suggested = new Date(now.getTime() + HOUR_MS);
  suggested.setMinutes(0, 0, 0);
  const label = 'Wake up at (YYYY-MM-DD HH:MM). The project moves to the Snoozed shelf until then. Its sessions keep running.';
  const written = await dialogs.prompt({ title: `Snooze ${name}`, label, verb: 'snooze', initial: inField(suggested) });
  if (written === null) return null;
  const wake = timeOf(written);
  if (wake && wake.getTime() > now.getTime()) return wake.toISOString();
  dialogs.notice(wake ? 'Pick a time in the future.' : 'Write the time as YYYY-MM-DD HH:MM.', 'error');
  return null;
}
