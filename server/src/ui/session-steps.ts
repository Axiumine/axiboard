// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Previous and next open session, in the order of the side bar, as the desktop app steps through them.
import { useCommands } from './command-registry';
import { titleOf, type CommandId } from './commands';
import { useShell } from './hooks';
import type { LiveSessions } from './live-sessions';
import type { Command } from './palette-model';
import type { SidebarView } from './sidebar-marks';
import { isOpen, sessionsOf, sidebarRows, type SidebarRow } from './sidebar-model';
import type { Places } from './use-places';

/** The rows of the sessions whose program runs, folded away or not. */
export function openRows(data: LiveSessions, view: SidebarView): SidebarRow[] {
  const rows = sidebarRows(data, new Set(), [], { ...view, folded: new Set() });
  return rows.filter(({ target }) => target.sessionId !== undefined && isOpen(data, target.sessionId));
}

/** The row a step away from the session in front, around; the first one when no session of them is in front. */
export function steppedTo(rows: readonly SidebarRow[], current: string | undefined, by: 1 | -1): SidebarRow | undefined {
  const at = rows.findIndex(({ target }) => target.sessionId === current);
  return at < 0 ? rows[0] : rows[(at + by + rows.length) % rows.length];
}

/** The Chat stays the Chat and the Terminal the Terminal; a plain terminal has no Chat. */
function viewOf(places: Places, data: LiveSessions, sessionId: string | undefined): string | undefined {
  if (sessionsOf(data).some((session) => session.sessionId === sessionId && session.type === 'terminal')) return 'terminal.live';
  const shown = places.view?.id;
  return shown === 'terminal.live' || shown === 'sessions.chat' ? shown : undefined;
}

const command = (id: CommandId, run: () => void): Command => ({ id, label: titleOf(id), group: 'Shell', run });

export function useSessionSteps(data: LiveSessions, view: SidebarView, places: Places): void {
  const { dialogs } = useShell();
  const step = (by: 1 | -1): void => {
    const current = places.target.sessionId;
    const row = steppedTo(openRows(data, view), current, by);
    if (!row || row.target.sessionId === current) {
      dialogs.notice('No other open session');
      return;
    }
    places.open(viewOf(places, data, row.target.sessionId), row.target);
  };
  // The Session Overview steps through its cards instead (views/session-overview/page-keys.ts).
  const onCards = places.view?.id.startsWith('session-overview.');
  useCommands(onCards ? [] : [command('previous-session', () => step(-1)), command('next-session', () => step(1))]);
}
