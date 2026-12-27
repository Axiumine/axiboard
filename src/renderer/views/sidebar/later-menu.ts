// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// "Later" in a session's menu: set it aside until a date, change the date,
// bring it back now.
import { snoozeWakeDescription } from '../../../../shared/src/snooze';
import { laterOf, sessionsLater } from '../../state/session-later';
import { alertOnTarget } from '../../ui/overlay-target';
import { showLaterDialog } from './later-dialog';

// A type, not an interface: the menus take items with any other field.
export type LaterMenuItem = { label: string; hint?: string; onClick: () => unknown };

async function bringBack(sessionId: string): Promise<void> {
  const answer = await window.api.setSessionLater(sessionId, null);
  if ('error' in answer) alertOnTarget(answer.error);
}

export function laterMenuItems(session: { sessionId: string; type?: string; archived?: number | boolean }, isRunning: boolean): LaterMenuItem[] {
  const { sessionId, type, archived } = session;
  if (type === 'terminal' || archived || !sessionsLater.get().isOn) return [];
  const later = laterOf(sessionId);
  if (!later)
    return [
      {
        label: 'Later…',
        onClick: () => {
          showLaterDialog(sessionId, isRunning);
        },
      },
    ];
  return [
    { label: 'Bring back now', hint: `set aside until ${snoozeWakeDescription(later.until)}`, onClick: () => bringBack(sessionId) },
    {
      label: 'Change when it comes back…',
      onClick: () => {
        showLaterDialog(sessionId, isRunning);
      },
    },
  ];
}
