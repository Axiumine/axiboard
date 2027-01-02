// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A pull request's page on GitHub in a window of its own: one window per
// address. Moved from main.js unchanged; createWebWindow is made where main.js
// had it and registers its handler there, and reads main.js's state through
// `get` when a page asks.

import type { BrowserWindow } from 'electron';
import { textOr } from '../../common/unknown-values';
import { logLoad } from './page-load';
import type { PageWindowSpec } from './page-windows';

export interface WebWindowDeps {
  webPage: { isWebPageUrl(url: unknown): boolean; isLocalPageUrl(url: unknown): boolean };
  bringForward: (win: BrowserWindow) => void;
  createPageWindow: (kind: string, spec: PageWindowSpec, options: { offset: number }) => BrowserWindow;
  appPaths: { page(name: string): string };
}

export function createWebWindow(ipcMain: { handle(channel: string, listener: (...args: never[]) => unknown): unknown }, get: () => WebWindowDeps) {
  // --- A pull request's page on GitHub in a window of its own ---
  // From the icon before Merge in the Pull Requests view, or from the panel that
  // shows the page inside the app (src/renderer/views/web): web-window.html, a
  // <webview> with its toolbar, which can stay above the others with its pin.
  // The same address already in a window brings that one forward; any other
  // opens a new one, a little lower and to the right. Not opened again at the
  // next start; they close with the main window.
  const webWindows = new Map<BrowserWindow, string>(); // BrowserWindow → the address it opened on
  const WEB_WINDOW_SPEC = { title: 'GitHub', width: 1200, height: 860, minWidth: 520, minHeight: 360, onTop: false, webview: true };

  function openWebWindow(url: string, title: unknown): boolean {
    const { webPage, bringForward, createPageWindow, appPaths } = get();
    if (!webPage.isWebPageUrl(url) && !webPage.isLocalPageUrl(url)) return false;
    for (const [win, opened] of webWindows) {
      if (!win.isDestroyed() && opened === url) {
        bringForward(win);
        return true;
      }
    }
    const name = textOr(title).replace(/\s+/g, ' ').trim().slice(0, 200) || WEB_WINDOW_SPEC.title;
    const win = createPageWindow('web-page', { ...WEB_WINDOW_SPEC, title: name }, { offset: 24 * webWindows.size });
    webWindows.set(win, url);
    logLoad(win.loadFile(appPaths.page('web-window.html'), { query: { url, title: name } }), 'the web page window');
    win.on('closed', () => webWindows.delete(win));
    return true;
  }

  ipcMain.handle('open-web-window', (_event: unknown, url: string, title: unknown) => openWebWindow(url, title));

  return { webWindows, openWebWindow };
}
