// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// "Later…": until when a session is set aside, why, and whether it is stopped too, with the words and the first choices
// of the desktop's window.
import type { Session } from '@axiboard/shared/remote/dto';
import type { SetAsideDto } from '@axiboard/shared/remote/dto-session-extras';
import { sessionTitle } from '@axiboard/shared/session-rows';
import { resolveSnoozePresets, toLocalInputValue } from '@axiboard/shared/snooze';
import type { Dialogs } from '../../ui/contract';
import { change, type Deps } from './session-actions';

const MAX_NOTE = 200;
const OTHER = 'other';
const ABOUT = 'The session leaves the lists and waits under “Later”. It comes back sooner if it asks you something.';

/** The date field's text: local time, to the minute. */
export const inField = (time: string | Date): string => toLocalInputValue(new Date(time)).replace('T', ' ');

/** The time the field says, or null for text that is none: also the 30th of February, which Date takes for a day of March. */
export function timeOf(text: string): Date | null {
  const parts = /^(\d{4})-(\d{1,2})-(\d{1,2})[ T](\d{1,2}):(\d{2})$/.exec(text.trim());
  if (!parts) return null;
  const [year = 0, month = 1, day = 1, hour = 0, minute = 0] = parts.slice(1).map(Number);
  const real = new Date(Date.UTC(year, month - 1, day, hour, minute));
  if (real.getUTCMonth() !== month - 1 || real.getUTCDate() !== day || real.getUTCHours() !== hour) return null;
  return new Date(year, month - 1, day, hour, minute);
}

/** The preset or typed time it comes back; null to leave it. It opens on tomorrow morning, or on what was chosen. */
async function askWhen(dialogs: Dialogs, session: Session, before: SetAsideDto | undefined, now: Date): Promise<string | null> {
  const presets = resolveSnoozePresets(now);
  // "Tomorrow" is among them at any hour.
  const tomorrow = presets
    .filter(({ id }) => id === 'tomorrow')
    .map(({ snoozedUntil }) => snoozedUntil)
    .join('');
  const picked = await dialogs.pick({
    title: `Set aside until later: ${sessionTitle(session)}`,
    choices: [...presets.map(({ snoozedUntil, label, whenLabel }) => ({ id: snoozedUntil, title: label, detail: whenLabel })), { id: OTHER, title: 'Another date and time…' }],
    initial: before ? OTHER : tomorrow,
  });
  if (picked !== OTHER) return picked;
  const typed = await dialogs.prompt({ title: 'Comes back', verb: 'set', label: 'As year-month-day hour:minute', initial: inField(before ? before.until : tomorrow) });
  if (typed === null) return null;
  const at = timeOf(typed);
  if (at && at.getTime() > now.getTime()) return at.toISOString();
  dialogs.notice('Pick a time in the future.', 'error');
  return null;
}

/** It leaves the lists and waits under "Later"; it comes back sooner if it asks something. */
export async function setAside(deps: Deps, session: Session, { running, before, now = new Date() }: { running: boolean; before?: SetAsideDto | undefined; now?: Date }): Promise<void> {
  const when = await askWhen(deps.dialogs, session, before, now);
  if (when === null) return;
  const note = await deps.dialogs.prompt({ title: 'Why (optional)', verb: 'set', label: ABOUT, initial: before?.note ?? '' });
  if (note === null) return;
  const stops = running && (await deps.dialogs.confirm({ title: 'Stop the session too?', text: sessionTitle(session), yes: 'Stop', danger: true }));
  if (!(await change(deps, 'set-session-later', session.sessionId, { until: when, note: note.slice(0, MAX_NOTE) }))) return;
  if (stops) await change(deps, 'stop-session', session.sessionId);
}
