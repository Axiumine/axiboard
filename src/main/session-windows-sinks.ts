// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Which window gets which event, for session-windows.ts.

import { RETURNING, ROUTED_CHANNELS, SESSION_WINDOW_EVENTS, live } from './session-windows-base';
import type { SessionWindowList } from './session-windows-base';
import type { WindowLookup } from './session-windows-lookup';

const routed = new Set<string>(ROUTED_CHANNELS);
const windowEvents = new Set<string>(SESSION_WINDOW_EVENTS);

export function createWindowSinks(windows: SessionWindowList, { sessionFor, ownerOf }: WindowLookup) {
  /** The main window's sink skips what belongs to a session another window owns, or one on its way back. */
  function routesAway(channel: string, args: unknown[]): boolean {
    if (!routed.has(channel)) return false;
    return ownerOf(sessionFor(args[0])) !== null;
  }

  function toOwner(channel: string, args: unknown[]): void {
    const owner = ownerOf(sessionFor(args[0]));
    if (owner && owner !== RETURNING) owner.send(channel, ...args);
  }

  /** Each window is told whether it is the new owner. */
  function toEveryWindow(channel: string, args: unknown[]): void {
    const owner = channel === 'session-owner-changed' ? ownerOf(sessionFor(args[0])) : null;
    for (const { win } of windows.values()) {
      if (!live(win)) continue;
      if (channel === 'session-owner-changed') {
        win.webContents.send(channel, args[0], args[1], args[1] === 'window' && owner === win.webContents);
      } else {
        win.webContents.send(channel, ...args);
      }
    }
  }

  /** broadcast.js destination for the session windows. */
  function windowSink(channel: string, args: unknown[]): void {
    if (!windows.size) return;
    if (routed.has(channel)) toOwner(channel, args);
    else if (windowEvents.has(channel)) toEveryWindow(channel, args);
  }

  return { routesAway, windowSink };
}
