// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The main window: where it was left, its theme and links, its place remembered, and what goes
// with it when it closes. Moved from main.ts unchanged; main.ts hands it its state when a window
// is made, the main window itself through mainWindow and setMainWindow.

import { app, BrowserWindow, screen, shell } from 'electron';
import type { BrowserWindow as BrowserWindowType, WindowOpenHandlerResponse } from 'electron';
import * as appPaths from '../app-paths';
import { keepWindowOnClose } from '../window-lifecycle';
import { trackPageLoad, WINDOW_OPEN_SCRIPT } from './main-page';
import { logLoad } from './page-load';
import { attempt } from './steps';
import type { GlobalSettings } from '../main-types';

interface Closable {
  isDestroyed: () => boolean;
  close: () => void;
}

/** What of a session the closing window reads. */
interface ClosingSession {
  exited?: boolean;
  pty?: { detach?: () => void; kill: () => unknown } | null;
}

export interface MainWindowDeps<S extends ClosingSession> {
  getSetting: (key: 'global') => GlobalSettings | null | undefined;
  setSetting: (key: string, value: unknown) => void;
  windowTheme: ReturnType<typeof import('../window-theme').createWindowTheme>;
  pageThrottle: ReturnType<typeof import('./main-page').backgroundThrottle>;
  sidebarWindow: ReturnType<typeof import('../sidebar-window').createSidebarWindow>;
  scheduleClock: Parameters<typeof trackPageLoad>[1];
  remoteServer: { status: () => { running: boolean } };
  unsavedClose: { hold: (win: BrowserWindowType) => void };
  taskManager: { shutdown: () => unknown };
  sessionWindows: { closeAll: () => void };
  restoreOpenWindows: () => void;
  freezeOpenWindows: () => void;
  isQuitting: () => boolean;
  mainWindow: () => BrowserWindowType | null;
  setMainWindow: (win: BrowserWindowType | null) => void;
  emit: (channel: string, ...args: unknown[]) => void;
  log: Parameters<typeof attempt>[0];
  activeSessions: Map<string, S>;
  stoppedSessions: Set<S>;
  toolWindows: ReadonlyMap<string, Closable>;
  projectWindows: ReadonlyMap<string, Closable>;
  compareWindows: ReadonlySet<Closable>;
  fileWindows: ReadonlySet<Closable>;
  changesWindows: ReadonlyMap<unknown, Closable>;
  viewerFileWindows: ReadonlySet<Closable>;
  webWindows: ReadonlyMap<Closable, unknown>;
  commandsWindows: ReadonlyMap<unknown, Closable>;
}

function isOnADisplay(x: number, y: number): boolean {
  return screen.getAllDisplays().some((display) => {
    const b = display.bounds;
    return x >= b.x - 100 && x < b.x + b.width && y >= b.y - 100 && y < b.y + b.height;
  });
}

/** The saved size of the window, and its saved position when that is on a visible display. */
function savedPlace(stored: GlobalSettings['windowBounds']) {
  const bounds = { width: 1400, height: 900 };
  let restorePosition: { x: number; y: number } | null = null;
  if (stored?.width && stored.height) {
    bounds.width = stored.width;
    bounds.height = stored.height;
    const { x, y } = stored;
    if (x != null && y != null && isOnADisplay(x, y)) restorePosition = { x, y };
  }
  return { bounds, restorePosition };
}

function openInBrowser(url: string): void {
  if (/^https?:\/\//i.test(url)) shell.openExternal(url).catch(() => {});
}

/** Links go to the system browser; the one window the page may open is the sidebar's own (sidebar-window.ts). */
function followLinks(win: BrowserWindowType, sidebarWindow: MainWindowDeps<ClosingSession>['sidebarWindow']): void {
  win.webContents.setWindowOpenHandler((details): WindowOpenHandlerResponse => {
    const sidebarOpen = sidebarWindow.openHandler(details);
    if (sidebarOpen) return sidebarOpen;
    openInBrowser(details.url);
    return { action: 'deny' };
  });
  win.webContents.on('did-create-window', (child, details) => sidebarWindow.adopt(child, details));
  // A page loaded again starts with its sidebar at home: the old window goes.
  win.webContents.on('did-start-navigation', (details) => {
    if (details.isMainFrame && !details.isSameDocument) sidebarWindow.close();
  });
  win.webContents.on('will-navigate', (event, url) => {
    if (url !== win.webContents.getURL()) {
      event.preventDefault();
      openInBrowser(url);
    }
  });
  // Override window.open so xterm WebLinksAddon's default handler (which does
  // window.open() then sets location.href) routes through our IPC instead of
  // creating a child BrowserWindow.
  win.webContents.on('did-finish-load', () => {
    void win.webContents.executeJavaScript(WINDOW_OPEN_SCRIPT);
  });
}

/**
 * Prevent Cmd+R / Ctrl+Shift+R from reloading the page (Chromium built-in).
 * Ctrl+R alone on macOS is NOT a reload shortcut and must pass through to xterm
 * for reverse-i-search.
 */
function blockReload(win: BrowserWindowType): void {
  win.webContents.on('before-input-event', (event, input) => {
    if (input.type !== 'keyDown') return;
    const key = input.key.toLowerCase();
    if (key === 'r' && input.meta) event.preventDefault();
    if (key === 'r' && input.control && input.shift) event.preventDefault();
  });
}

/** Save the window's bounds on move and resize (debounced), and at once before it closes. */
function rememberPlace<S extends ClosingSession>(win: BrowserWindowType, deps: MainWindowDeps<S>): void {
  const { getSetting, setSetting, log } = deps;
  let boundsTimer: ReturnType<typeof setTimeout> | null = null;
  const rememberBounds = () => {
    const b = win.getBounds();
    const global = getSetting('global') || {};
    global.windowBounds = { x: b.x, y: b.y, width: b.width, height: b.height };
    setSetting('global', global);
  };
  const saveBounds = () => {
    if (boundsTimer) clearTimeout(boundsTimer);
    boundsTimer = setTimeout(() => {
      const mainWindow = deps.mainWindow();
      if (mainWindow && !mainWindow.isDestroyed() && !mainWindow.isMinimized()) attempt(log, 'main window', 'remembering its place', rememberBounds);
    }, 500);
  };
  win.on('resize', saveBounds);
  win.on('move', saveBounds);
  // Also save immediately before close (debounce may not have flushed)
  win.on('close', () => {
    if (boundsTimer) clearTimeout(boundsTimer);
    if (!win.isMinimized()) rememberBounds();
  });
}

/**
 * On macOS the app stays alive in the dock after the last window closes.
 * Kill all running PTY processes so orphaned `claude` processes don't
 * accumulate in the background with no way for the user to interact.
 * Sessions in herdr-core are meant to outlive the window: they keep
 * running and stay attached, and the next window picks them up.
 */
function stopWindowSessions<S extends ClosingSession>({ activeSessions, stoppedSessions }: MainWindowDeps<S>): void {
  for (const [id, session] of activeSessions) {
    if (session.pty?.detach) continue;
    if (!session.exited) {
      stoppedSessions.add(session);
      try {
        session.pty?.kill();
      } catch {
        /* it has just exited */
      }
    }
    activeSessions.delete(id);
  }
}

/** What goes with the main window when it closes. */
function mainWindowClosed<S extends ClosingSession>(deps: MainWindowDeps<S>): void {
  stopWindowSessions(deps);
  deps.taskManager.shutdown();
  // They close with the main window, and open again with the next one.
  deps.freezeOpenWindows();
  const { toolWindows, projectWindows, compareWindows, fileWindows, changesWindows, viewerFileWindows, webWindows, commandsWindows } = deps;
  for (const other of [...toolWindows.values(), ...projectWindows.values(), ...compareWindows, ...fileWindows, ...changesWindows.values(), ...viewerFileWindows, ...webWindows.keys(), ...commandsWindows.values()]) {
    if (!other.isDestroyed()) other.close();
  }
  deps.sessionWindows.closeAll();
  deps.sidebarWindow.close();
  deps.setMainWindow(null);
}

function holdOnClose<S extends ClosingSession>(win: BrowserWindowType, deps: MainWindowDeps<S>): void {
  // With remote access on, closing on macOS only hides the window.
  keepWindowOnClose(win, {
    platform: process.platform,
    keepAlive: () => deps.remoteServer.status().running,
    isQuitting: deps.isQuitting,
    onVisibility: (visible) => {
      deps.sidebarWindow.followMainWindow();
      deps.emit('window-visibility', visible);
    },
  });
  // After that: a window that only hides loses nothing.
  deps.unsavedClose.hold(win);
  win.on('closed', () => mainWindowClosed(deps));
}

export function openMainWindow<S extends ClosingSession>(deps: MainWindowDeps<S>): void {
  const { windowTheme } = deps;
  const { bounds, restorePosition } = savedPlace(deps.getSetting('global')?.windowBounds);
  // A build with a name of its own (Axiboard) shows that name as the window
  // title too; a dev run is called "axiboard" (package.json) and keeps
  // the usual title.
  const windowTitle = app.name && app.name !== 'axiboard' ? app.name : 'Axiboard';
  const win = new BrowserWindow({
    ...bounds,
    minWidth: 800,
    minHeight: 500,
    title: windowTitle,
    // The app theme's background before the page paints (window-theme.ts).
    ...windowTheme.options(),
    icon: appPaths.asset('build', 'icon.png'),
    webPreferences: {
      preload: appPaths.preload(),
      nodeIntegration: false,
      nodeIntegrationInSubFrames: false,
      contextIsolation: true,
      // A pull request's page on GitHub, in a panel (web-page.ts checks every one).
      webviewTag: true,
    },
  });
  deps.setMainWindow(win);
  windowTheme.track(win);
  deps.pageThrottle.apply();
  trackPageLoad(win.webContents, deps.scheduleClock);
  // index.html's <title> would rename the window back to "Axiboard".
  if (windowTitle !== 'Axiboard') win.on('page-title-updated', (event) => event.preventDefault());
  // Set position after creation to prevent macOS from clamping size
  if (restorePosition) win.setBounds({ ...restorePosition, width: bounds.width, height: bounds.height });
  logLoad(win.loadFile(appPaths.page('index.html')), 'the main window');
  // The windows of their own that were open when it closed come back once
  // the main window is there.
  win.webContents.once('did-finish-load', deps.restoreOpenWindows);
  followLinks(win, deps.sidebarWindow);
  blockReload(win);
  rememberPlace(win, deps);
  holdOnClose(win, deps);
}
