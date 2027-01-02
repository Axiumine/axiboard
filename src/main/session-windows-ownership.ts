// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// How a session passes from a window to another, for session-windows.ts.

import type { WebContents } from 'electron';
import { isShell } from '../../shared/src/other-cli';
import { RETURNING, client, live } from './session-windows-base';
import type { SessionWindowList, SessionWindowsDeps, WindowedSession } from './session-windows-base';
import type { WindowLookup } from './session-windows-lookup';

/**
 * Whether the window `next` (null: the main one) becomes the session's owner. While the page of a window opened again
 * has not asked for it, the main window does not; that page does when it asks, though the session is its already.
 */
function takes(session: WindowedSession, next: number | null, windows: SessionWindowList): boolean {
  const previous = session.owner ?? null;
  const awaits = windows.get(Number(previous))?.awaits;
  return awaits?.has(session) ? next !== null && awaits.delete(session) : previous !== next;
}

/** The buffer of a session, sent to the window that shows it, all in one step. */
function replay(target: WebContents, sessionId: string, session: WindowedSession): void {
  // If TUI is in alternate screen mode, send escape to switch into it
  if (session.altScreen && !isShell(session)) target.send('terminal-data', sessionId, '\x1b[?1049h');
  // Send buffered output for reattach
  for (const chunk of session.outputBuffer) target.send('terminal-data', sessionId, chunk);
  // Hide cursor after buffer replay — the live PTY stream or resize nudge
  // will re-show it at the correct position, avoiding a stale cursor artifact. In a terminal it stays: a CLI the user
  // added may not show it again.
  if (!session.isPlainTerminal) target.send('terminal-data', sessionId, '\x1b[?25l');
  target.send('terminal-replayed', sessionId);
}

/** A session window that no longer owns anything closes. */
function closeIfEmpty(wcId: number, activeSessions: Map<string, WindowedSession>, windows: SessionWindowList): void {
  const entry = windows.get(wcId);
  if (!entry || !live(entry.win)) return;
  for (const s of activeSessions.values()) if (s.owner === wcId) return;
  entry.win.close();
}

/** The sessions of a window that closed are on their way back to the main window; `tell` is told of each, null when nobody is to be. */
function sendBack(wcId: number, activeSessions: Map<string, WindowedSession>, tell: ((session: WindowedSession, kind: string) => void) | null): void {
  for (const session of new Set(activeSessions.values())) {
    if (session.owner !== wcId) continue;
    session.owner = RETURNING;
    tell?.(session, RETURNING);
  }
}

export function createWindowOwnership({ activeSessions, sessionNotices, emit, changed, quitting }: SessionWindowsDeps, windows: SessionWindowList, lookup: WindowLookup) {
  function ownerChanged(session: WindowedSession, kind: string): void {
    const id = lookup.idOf(session);
    if (id) emit('session-owner-changed', id, kind, kind === 'main');
  }

  /**
   * The window `sender` takes the session: a session window, or else the main
   * window. A null sender (a remote call) changes nothing. Returns whether the
   * owner changed.
   */
  function takeOwnership(session: WindowedSession | null | undefined, sender: WebContents | null | undefined): boolean {
    if (!session || !sender || sender.isDestroyed()) return false;
    const entry = lookup.entryOf(sender);
    const next = entry ? sender.id : null;
    const previous = session.owner;
    if (!takes(session, next, windows)) return false;
    session.owner = next;
    if (entry) entry.adopted = true;
    ownerChanged(session, entry ? 'window' : 'main');
    if (typeof previous === 'number') closeIfEmpty(previous, activeSessions, windows);
    changed();
    return true;
  }

  /**
   * open-terminal on a live session: `sender` takes it, then the replay of its
   * buffer goes to the owner (the main window when that is the owner), in the
   * same synchronous step. Nothing while it is RETURNING. Returns the
   * webContents the replay went to, or null.
   */
  function reattach(sessionId: string, session: WindowedSession, sender: WebContents | null | undefined): WebContents | null {
    takeOwnership(session, sender);
    const owner = lookup.ownerOf(session);
    if (owner === RETURNING) return null;
    const target = owner || lookup.mainContents();
    if (!target) return null;
    replay(target, sessionId, session);
    return target;
  }

  const onClosed = (wcId: number): void => {
    if (!windows.delete(wcId)) return;
    sendBack(wcId, activeSessions, quitting() ? null : ownerChanged);
    sessionNotices.clientClosed(client(wcId));
    changed();
  };

  return { takeOwnership, reattach, onClosed };
}
