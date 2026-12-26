// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Insert of the Commands palette in a window of its own, for a session the main
// window shows as a chat: the draft is that window's, so it is asked to take
// the text and answers whether it did. No answer is a no, and the palette types
// into the terminal as before.
import type { BrowserWindow } from 'electron';

const ANSWER_WITHIN_MS = 2000;

export interface ChatInsertDeps {
  bringForward: (win: BrowserWindow) => void;
  mainWindow?: BrowserWindow | null;
}

export interface ChatInsertIpc {
  handle(channel: string, listener: (...args: never[]) => unknown): unknown;
}

/** A command, a text on a line of its own, or what was dictated, which follows the draft and leaves the windows as they are. */
type Kind = 'command' | 'text' | 'said';
export type AskChat = (sessionId: string, text: string, kind: Kind) => Promise<boolean>;

/** The answer is how the main process itself asks. */
export function registerChatInsert(ipcMain: ChatInsertIpc, get: () => ChatInsertDeps): AskChat {
  const waiting = new Map<number, (taken: boolean) => void>();
  let last = 0;

  const ask: AskChat = async (sessionId, text, kind) => {
    const { mainWindow, bringForward } = get();
    if (!mainWindow || mainWindow.isDestroyed()) return false;
    const id = ++last;
    return new Promise<boolean>((resolve) => {
      const done = (taken: boolean): void => {
        clearTimeout(timer);
        waiting.delete(id);
        if (taken && kind !== 'said') bringForward(mainWindow);
        resolve(taken);
      };
      const timer = setTimeout(done, ANSWER_WITHIN_MS, false);
      waiting.set(id, done);
      mainWindow.webContents.send('chat-insert-request', { id, sessionId, text, kind });
    });
  };

  ipcMain.handle('insert-in-chat', async (_event: unknown, sessionId: unknown, text: unknown, kind: unknown) =>
    typeof sessionId === 'string' && typeof text === 'string' && ask(sessionId, text, kind === 'text' ? 'text' : 'command'));

  ipcMain.handle('chat-insert-done', (_event: unknown, id: unknown, taken: unknown) => {
    if (typeof id === 'number') waiting.get(id)?.(taken === true);
  });
  return ask;
}
