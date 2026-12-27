// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Which window has which session, for session-windows.ts.

import type { BrowserWindow, WebContents } from 'electron';
import { RETURNING, live } from './session-windows-base';
import type { SessionWindowEntry, SessionWindowList, SessionWindowsDeps, WindowedSession } from './session-windows-base';

/** The live session behind an id, also under the real id a re-key gave it. */
function sessionIn(activeSessions: Map<string, WindowedSession>, id: unknown): WindowedSession | null {
  if (typeof id !== 'string' || !id) return null;
  const session = activeSessions.get(id);
  if (session) return session;
  for (const s of activeSessions.values()) if (s.realSessionId === id) return s;
  return null;
}

/** The id the windows know a session by. */
function idIn(activeSessions: Map<string, WindowedSession>, session: WindowedSession): string | null {
  if (session.realSessionId) return session.realSessionId;
  for (const [key, s] of activeSessions) if (s === session) return key;
  return null;
}

/** The session window this webContents belongs to, or null. */
function entryIn(windows: SessionWindowList, webContents: WebContents | null | undefined): SessionWindowEntry | null {
  if (!webContents) return null;
  const entry = windows.get(webContents.id);
  return entry && live(entry.win) && entry.win.webContents === webContents ? entry : null;
}

export function createWindowLookup({ activeSessions, getMainWindow }: Pick<SessionWindowsDeps, 'activeSessions' | 'getMainWindow'>, windows: SessionWindowList) {
  const mainContents = (): WebContents | null => {
    const main = getMainWindow();
    return main && !main.isDestroyed() ? main.webContents : null;
  };
  const sessionFor = (id: unknown): WindowedSession | null => sessionIn(activeSessions, id);
  const idOf = (session: WindowedSession): string | null => idIn(activeSessions, session);

  const entryOf = (webContents: WebContents | null | undefined): SessionWindowEntry | null => entryIn(windows, webContents);
  const isSessionWindow = (webContents: WebContents | null | undefined): boolean => !!entryOf(webContents);

  /** @returns the owner's webContents, null for the main window (or a window that is gone), or RETURNING. */
  function ownerOf(session: WindowedSession | null): WebContents | typeof RETURNING | null {
    if (!session || session.owner == null) return null;
    if (session.owner === RETURNING) return RETURNING;
    const entry = windows.get(session.owner);
    return entry && live(entry.win) ? entry.win.webContents : null;
  }

  /** The session window that owns a session, or null. */
  function ownerWindow(sessionId: unknown): BrowserWindow | null {
    const owner = ownerOf(sessionFor(sessionId));
    return (owner && owner !== RETURNING ? windows.get(owner.id) : undefined)?.win ?? null;
  }

  /** The window that shows a session: its owner, or one opened for it that has not taken it yet. */
  function windowFor(sessionId: unknown): BrowserWindow | null {
    const owner = ownerWindow(sessionId);
    if (owner) return owner;
    for (const entry of windows.values()) {
      if (!entry.adopted && entry.sessionId === sessionId && live(entry.win)) return entry.win;
    }
    return null;
  }

  /** Whether a resize or close from `sender` may act on the session: its owner's, or a remote one. */
  function mayControl(session: WindowedSession | null, sender: WebContents | null | undefined): boolean {
    if (!sender) return true;
    const owner = ownerOf(session);
    if (owner === RETURNING) return false;
    if (owner) return sender === owner;
    return !isSessionWindow(sender);
  }

  return { mainContents, sessionFor, idOf, entryOf, isSessionWindow, ownerOf, ownerWindow, windowFor, mayControl };
}

export type WindowLookup = ReturnType<typeof createWindowLookup>;
