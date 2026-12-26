// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Who a call of a page comes from, for the channels that decide something for
// the user: a yes to a question, what is said, what is on the screen. Only a
// page of Axiboard's own, in a window, may make one: not a frame in a page
// (a preview), a <webview>, or a window that shows anything else.
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { BrowserWindow } from 'electron';
import { page } from '../app-paths';

/** The event of a call, as far as this reads it (Electron's IpcMainInvokeEvent and IpcMainEvent). */
export interface PageEvent {
  sender: { getType(): string };
  /** Null once the frame has gone, or shows another page. */
  senderFrame: { url: string; parent: unknown } | null;
}

/** Whether `url` is a file of the folder of the pages, and not of one under it. */
function isPageFile(url: string): boolean {
  try {
    const file = path.relative(path.dirname(page('index.html')), fileURLToPath(url));
    return file !== '' && file === path.basename(file) && file.endsWith('.html');
  } catch {
    return false; // Not a file's address.
  }
}

/**
 * Whether the call comes from one of Axiboard's pages. A handler called with no
 * event (null) was not called by a page: by the phones' API, which has a list
 * of its own of what a phone may call (remote-api.ts), or by the main process.
 * The handler says whether it takes those.
 */
export function isAppPage(event: PageEvent | null): boolean {
  const frame = event?.senderFrame;
  return !!frame && frame.parent === null && event.sender.getType() === 'window' && isPageFile(frame.url);
}

/** A window, as far as whether it can be seen. */
export type SeenWindow = Pick<BrowserWindow, 'isVisible' | 'isMinimized' | 'isFocused' | 'isAlwaysOnTop'>;

/**
 * Whether the user has a window before them: it has the keyboard, or it stays on
 * top of every other. Its page cannot say it: in a window that is minimized, or
 * of an app that is hidden, it still takes itself for visible. Nor can anything
 * tell that another app's window covers one, which is why visible is not enough.
 */
export const isInFront = (win: SeenWindow | null): boolean => !!win && win.isVisible() && !win.isMinimized() && (win.isFocused() || win.isAlwaysOnTop());
