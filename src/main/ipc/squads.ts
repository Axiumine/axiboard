// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// "Squad messages" in a session's menu: its squad's story.md, written now
// (session-control.js). Moved from main.js unchanged; register() is called
// where main.js registered the handler, and main.js's state is read through
// `get` when a page asks.

import type { IpcMainLike } from './handler-types';

export interface SquadsDeps {
  sessionControl: { squadStory(sessionId: string): unknown };
}

export function register(ipcMain: IpcMainLike, get: () => SquadsDeps): void {
  // "Squad messages" in a session's menu: its squad's story.md, written now.
  ipcMain.handle('get-squad-story', (_event: unknown, sessionId: unknown) => get().sessionControl.squadStory(typeof sessionId === 'string' ? sessionId : ''));
}
