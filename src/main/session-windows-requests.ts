// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What a window asks for, or says, of its sessions, for session-windows.ts.

import type { WebContents } from 'electron';
import { isList } from '../common/unknown-values';
import { client, live } from './session-windows-base';
import type { SessionWindowList, SessionWindowsDeps } from './session-windows-base';
import type { WindowLookup } from './session-windows-lookup';

/** What a session window asks the main window to start for it (a split in the window). */
const SESSION_WINDOW_RUN = new Set(['launchNewSession', 'openRawTerminalSession']);

export function createWindowRequests(sessionNotices: SessionWindowsDeps['sessionNotices'], windows: SessionWindowList, { entryOf, mainContents }: WindowLookup) {
  /** A session window asks the main window to start a session for it (session-window-run). */
  function run(sender: WebContents | null | undefined, name: unknown, args: unknown): boolean {
    const entry = entryOf(sender);
    if (!entry || typeof name !== 'string' || !SESSION_WINDOW_RUN.has(name) || !isList(args)) return false;
    const main = mainContents();
    if (!main) return false;
    main.send('session-window-run', name, args, entry.win.webContents.id);
    return true;
  }

  /** The main window hands a session to a session window, which adopts it by reattaching it (move-session-to-window); `token`: of the launch it was. */
  function move(sender: WebContents | null | undefined, sessionId: unknown, windowId: number, token?: unknown): boolean {
    if (!sender || sender !== mainContents()) return false;
    if (typeof sessionId !== 'string' || !sessionId || sessionId.length > 200) return false;
    const entry = windows.get(windowId);
    if (!entry || !live(entry.win)) return false;
    entry.win.webContents.send('move-session-to-window', sessionId, ...(typeof token === 'string' && token.length <= 200 ? [token] : []));
    return true;
  }

  /** The session on a session window's screen, or null (session-window-viewing). */
  function viewing(sender: WebContents | null | undefined, sessionId: unknown): boolean {
    const entry = entryOf(sender);
    if (!entry) return false;
    const id = typeof sessionId === 'string' && sessionId && sessionId.length <= 200 ? sessionId : null;
    return sessionNotices.setViewing(client(entry.win.webContents.id), id);
  }

  return { run, move, viewing };
}
