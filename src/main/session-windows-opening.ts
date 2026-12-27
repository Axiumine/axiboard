// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Opening the window of a session, for session-windows.ts.

import type { BrowserWindow } from 'electron';
import { page } from './app-paths';
import { fieldsOf } from '../common/unknown-values';
import { SESSION_WINDOW_SPEC, live } from './session-windows-base';
import type { KeptWindow, SessionWindowEntry, SessionWindowList, SessionWindowsDeps, WindowBounds, WindowedSession } from './session-windows-base';
import type { WindowLookup } from './session-windows-lookup';

const INDEX_PAGE = page('index.html');
const OFFSET = 24;

/** What a session window's page is told of its session, and of the window it was before a restart. */
function pageQuery(sessionId: string, session: WindowedSession | null, kept: KeptWindow | null): Record<string, string> {
  const query: Record<string, string> = { sessionWindow: sessionId };
  if (kept?.scope) Object.assign(query, { windowScope: kept.scope, windowSessions: (kept.sessionIds ?? []).slice(1).join('\n') });
  if (!session) return query;
  if (session.projectPath) query.projectPath = session.projectPath;
  query.kind = session.isPlainTerminal ? 'terminal' : 'cli';
  if (session.runtime && !session.isPlainTerminal) query.runtime = session.runtime;
  return query;
}

/**
 * A window in the list. One opened again has its sessions at once, before its page asks for them: at the start the
 * main window takes back every running session it finds free, and it would take these too.
 */
function windowEntry(win: BrowserWindow, sessionId: string, kept: KeptWindow | null, sessionFor: (id: string) => WindowedSession | null): SessionWindowEntry {
  const awaits = new Set((kept?.sessionIds ?? []).map(sessionFor).filter((session) => session !== null));
  for (const session of awaits) session.owner = win.webContents.id;
  return { win, sessionId, adopted: false, scope: kept?.scope ?? sessionId, awaits };
}

/** The main window's size, a little down and right of it and of the `count` windows open (a second one does not hide the first), or where `kept` was. */
function placeOf(main: BrowserWindow, count: number, kept: KeptWindow | null): WindowBounds {
  const b = main.getBounds();
  const offset = OFFSET * (count + 1);
  return { x: b.x + offset, y: b.y + offset, width: b.width, height: b.height, ...kept?.bounds };
}

async function loadSessionPage(win: BrowserWindow, sessionId: string, query: Record<string, string>, log: SessionWindowsDeps['log']): Promise<void> {
  try {
    await win.loadFile(INDEX_PAGE, { query });
  } catch (err) {
    // Closed before its page loaded: nothing to do.
    if (win.isDestroyed()) return;
    // Any other failure would leave a blank window that open() and focus()
    // keep bringing forward: it goes.
    log.error(`[session-windows] could not load the window of ${sessionId}: ${String(fieldsOf(err).message || err)}`);
    win.close();
  }
}

interface WindowOpening {
  windows: SessionWindowList;
  lookup: WindowLookup;
  onClosed: (wcId: number) => void;
}

export function createWindowOpener({ createPageWindow, getMainWindow, bringForward, changed, log }: SessionWindowsDeps, { windows, lookup, onClosed }: WindowOpening) {
  /** A window for the session at the main window's size, a little down and right, or where `kept` was; or the one it has. */
  return async function open(sessionId: unknown, kept: KeptWindow | null = null): Promise<void> {
    if (typeof sessionId !== 'string' || !sessionId || sessionId.length > 200) return;
    const existing = lookup.windowFor(sessionId);
    if (existing) {
      bringForward(existing);
      return;
    }
    const main = getMainWindow();
    if (!main || main.isDestroyed()) return;
    const bounds = placeOf(main, [...windows.values()].filter((e) => live(e.win)).length, kept);
    const win = createPageWindow('session', SESSION_WINDOW_SPEC, { bounds, inactive: !!kept });
    const wcId = win.webContents.id;
    windows.set(wcId, windowEntry(win, sessionId, kept, lookup.sessionFor));
    changed();
    // Its sessions are on their way back as soon as its page is gone, not only
    // at the window's closed event: no output streams to the main window in
    // between. onClosed acts once.
    win.webContents.once('destroyed', () => {
      onClosed(wcId);
    });
    win.on('closed', () => {
      onClosed(wcId);
    });
    await loadSessionPage(win, sessionId, pageQuery(sessionId, lookup.sessionFor(sessionId), kept), log);
  };
}
