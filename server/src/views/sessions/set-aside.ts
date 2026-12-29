// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// "Later…": until when a session is set aside, why, and whether it is stopped too.
import type { Session } from '@axiboard/shared/remote/dto';
import type { SetAsideDto } from '@axiboard/shared/remote/dto-session-extras';
import { sessionTitle } from '@axiboard/shared/session-rows';
import { resolveSnoozePresets, toLocalInputValue } from '@axiboard/shared/snooze';
import type { Dialogs } from '../../ui/contract';
import { change, type Deps } from './session-actions';

const MAX_NOTE = 200;
const OTHER = 'other';
const BACK = 'back';

/** The date field's text: local time, to the minute. */
const inField = (time: string): string => toLocalInputValue(new Date(time)).replace('T', ' ');

/** The time the field says, or null for text that is none. */
export function timeOf(text: string): Date | null {
  const parts = /^(\d{4})-(\d{1,2})-(\d{1,2})[ T](\d{1,2}):(\d{2})$/.exec(text.trim());
  if (!parts) return null;
  const [year = 0, month = 1, day = 1, hour = 0, minute = 0] = parts.slice(1).map(Number);
  return new Date(year, month - 1, day, hour, minute);
}

/** The preset or typed time it comes back; `back` to bring it back now, null to leave it. */
async function askWhen(dialogs: Dialogs, session: Session, before: SetAsideDto | undefined, now: Date): Promise<string | null> {
  const presets = resolveSnoozePresets(now).map(({ label, snoozedUntil }) => ({ id: snoozedUntil, title: label, detail: inField(snoozedUntil) }));
  const picked = await dialogs.pick({
    title: `Set aside until later: ${sessionTitle(session)}`,
    choices: [...(before ? [{ id: BACK, title: 'Bring it back now' }] : []), ...presets, { id: OTHER, title: 'Another date and time…' }],
  });
  if (picked !== OTHER) return picked;
  const typed = await dialogs.prompt({
    title: 'Comes back',
    label: 'As year-month-day hour:minute',
    initial: before
      ? inField(before.until)
      : presets
          .slice(0, 1)
          .map((preset) => preset.detail)
          .join(''),
  });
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
  if (when === BACK) {
    await change(deps, 'set-session-later', session.sessionId, null);
    return;
  }
  const note = await deps.dialogs.prompt({ title: 'Why (optional)', initial: before?.note ?? '' });
  if (note === null) return;
  const stops = running && (await deps.dialogs.confirm({ title: 'Stop the session too?', text: sessionTitle(session), yes: 'Stop', danger: true }));
  if (!(await change(deps, 'set-session-later', session.sessionId, { until: when, note: note.slice(0, MAX_NOTE) }))) return;
  if (stops) await change(deps, 'stop-session', session.sessionId);
}
