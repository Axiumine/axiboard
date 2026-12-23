// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The windows' IPC handlers: the tool and project windows, the always-on-top
// pin, and the session windows. Moved from main.js unchanged. register() is
// called where main.js registered the first of them; main.js's state is read
// through `ctx`'s getters when a window asks (its lets where the handler
// reads or sets them).

/** The two methods of Electron's ipcMain that register uses. */
interface IpcMainLike {
  handle(channel: string, listener: (...args: never[]) => unknown): unknown;
  on(channel: string, listener: (...args: never[]) => unknown): unknown;
}

import type { BrowserWindow, IpcMainEvent, IpcMainInvokeEvent, webContents as electronWebContents } from 'electron';
import type { createWindowPin } from '../app/window-pin';
import type { createSessionWindows } from '../session-windows';
import { isList } from '../../common/unknown-values';

export interface WindowsDeps {
  bringForward(win: BrowserWindow): void;
  BrowserWindow: Pick<typeof BrowserWindow, 'fromWebContents'>;
  mainWindow: BrowserWindow | null;
  openProjectWindow(projectId: unknown, tab: unknown): unknown;
  openToolWindow(kind: string): void;
  PROJECT_WINDOW_RUN: ReadonlySet<unknown>;
  PROJECT_WINDOW_TABS: ReadonlySet<unknown>;
  projectWindows: Map<string, BrowserWindow>;
  rememberOpenWindows(): void;
  sessionWindows: ReturnType<typeof createSessionWindows>;
  webContents: Pick<typeof electronWebContents, 'fromId'>;
  windowPin: ReturnType<typeof createWindowPin>;
}

/** A project window opening a session: the main window does it and comes forward. It is told which window asked (the id of its contents), to answer it. */
function runInMainWindow(ctx: WindowsDeps, event: IpcMainInvokeEvent, name: unknown, args: unknown): boolean {
  const { PROJECT_WINDOW_RUN, bringForward, projectWindows } = ctx;
  const fromProjectWindow = [...projectWindows.values()].some(win => !win.isDestroyed() && win.webContents === event.sender);
  if (!fromProjectWindow || !PROJECT_WINDOW_RUN.has(name) || !isList(args)) return false;
  if (!ctx.mainWindow || ctx.mainWindow.isDestroyed()) return false;
  bringForward(ctx.mainWindow);
  ctx.mainWindow.webContents.send('project-window-run', name, args, event.sender.id);
  return true;
}

/** The contents of a project window or a session window, by the id it has: where a start the main window ran for it is told. */
function askerById(ctx: WindowsDeps, windowId: unknown) {
  const asker = typeof windowId === 'number' ? ctx.webContents.fromId(windowId) : undefined;
  if (!asker || asker.isDestroyed()) return null;
  const mine = [...ctx.projectWindows.values()].some(win => !win.isDestroyed() && win.webContents === asker) || ctx.sessionWindows.isSessionWindow(asker);
  return mine ? asker : null;
}

/**
 * A start the main window ran for a project window or a session window, and could not do: that window hears why at
 * once (the id of the start, which is a terminal's session id or the token of a launch, or null, and the reason).
 * Only the main window may say it.
 */
function tellStartFailed(ctx: WindowsDeps, event: IpcMainInvokeEvent, windowId: unknown, failure: { startId: unknown; error: unknown }): boolean {
  const { mainWindow } = ctx;
  if (!mainWindow || mainWindow.isDestroyed() || event.sender !== mainWindow.webContents) return false;
  const asker = askerById(ctx, windowId);
  if (!asker) return false;
  const { startId, error } = failure;
  asker.send('relayed-start-failed', typeof startId === 'string' && startId ? startId : null, typeof error === 'string' ? error : '');
  return true;
}

/** What zoomPage needs of a page. */
interface Zoomable { getZoomLevel(): number; setZoomLevel(level: number): void }

/** A page's zoom, as the View menu's roles change it: half a level in (1) or out (-1), or back to the start (0); anything else, nothing. */
function zoomPage(page: Zoomable | null | undefined, step: unknown): void {
  if (!page || (step !== 1 && step !== -1 && step !== 0)) return;
  page.setZoomLevel(step === 0 ? 0 : page.getZoomLevel() + step / 2);
}

export function register(ipcMain: IpcMainLike, ctx: WindowsDeps): void {
  ipcMain.handle('open-tool-window', (_event: unknown, kind: unknown) => { const { openToolWindow } = ctx; openToolWindow(String(kind)); return true; });

  ipcMain.handle('open-project-window', (_event: unknown, projectId: unknown, tab: unknown) => ctx.openProjectWindow(projectId, tab));

  // The project's tab already in a window of its own comes forward: true, or
  // false when there is none (the Note opens floating then).
  ipcMain.handle('focus-project-window', (_event: unknown, projectId: unknown, tab: unknown) => {
    const { PROJECT_WINDOW_TABS, bringForward, projectWindows } = ctx;
    if (typeof projectId !== 'string' || !PROJECT_WINDOW_TABS.has(tab)) return false;
    const win = projectWindows.get(`${projectId}\n${tab}`);
    if (!win || win.isDestroyed()) return false;
    bringForward(win);
    return true;
  });

  // A tab's window moving to another tab from the strip in its header. When
  // that tab has a window already, that one comes forward and this one stays.
  ipcMain.handle('switch-project-window-tab', (event: IpcMainInvokeEvent, tab: string) => {
    const { PROJECT_WINDOW_TABS, bringForward, projectWindows, rememberOpenWindows } = ctx;
    if (!PROJECT_WINDOW_TABS.has(tab) || tab === 'note') return { switched: false };
    const entry = [...projectWindows].find(([, win]) => !win.isDestroyed() && win.webContents === event.sender);
    if (!entry) return { switched: false };
    const [key, win] = entry;
    const [projectId, current] = key.split('\n');
    if (current === 'note') return { switched: false };
    const target = `${projectId}\n${tab}`;
    if (target === key) return { switched: true };
    const other = projectWindows.get(target);
    if (other && !other.isDestroyed()) {
      bringForward(other);
      return { switched: false };
    }
    projectWindows.delete(key);
    projectWindows.set(target, win);
    rememberOpenWindows();
    return { switched: true };
  });

  ipcMain.handle('project-window-run', (event: IpcMainInvokeEvent, name: unknown, args: unknown) => runInMainWindow(ctx, event, name, args));

  ipcMain.handle('relayed-start-failed', (event: IpcMainInvokeEvent, windowId: unknown, startId: unknown, error: unknown) => tellStartFailed(ctx, event, windowId, { startId, error }));

  ipcMain.handle('get-window-on-top', (event: IpcMainInvokeEvent) => !!ctx.BrowserWindow.fromWebContents(event.sender)?.isAlwaysOnTop());

  ipcMain.handle('set-window-on-top', ctx.windowPin.setWindowOnTop);

  ipcMain.handle('open-session-window', (_event: unknown, sessionId: string) => ctx.sessionWindows.open(sessionId));

  ipcMain.handle('focus-session-window', (_event: unknown, sessionId: string) => ctx.sessionWindows.focus(sessionId));
  ipcMain.handle('close-session-window', (_event: unknown, sessionId: string) => ctx.sessionWindows.close(sessionId));

  ipcMain.handle('session-window-run', (event: IpcMainInvokeEvent | null | undefined, name: string, args: unknown) => ctx.sessionWindows.run(event?.sender, name, args));

  ipcMain.handle('move-session-to-window', (event: IpcMainInvokeEvent | null | undefined, sessionId: string, windowId: number, token: unknown) => ctx.sessionWindows.move(event?.sender, sessionId, windowId, token));

  ipcMain.on('zoom-page', (event: IpcMainEvent | null | undefined, step: unknown) => { zoomPage(event?.sender, step); });
  ipcMain.on('session-window-viewing', (event: IpcMainEvent | null | undefined, sessionId: unknown) => ctx.sessionWindows.viewing(event?.sender, sessionId));
}
