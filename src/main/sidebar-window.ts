// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// sidebar-window.js — the sidebar in a window of its own. The main window's page
// opens it (window.open, src/renderer/views/sidebar/undock.tsx) and moves the sidebar's own
// elements into it: one page and one state, shown in two windows. This is the
// main process's side: it lets that one window open, places it, keeps it from
// being reloaded or navigated away, and asks the page to take the sidebar home
// before the window closes.

export const FRAME_NAME = 'axiboard-sidebar';
const KIND = 'sidebar';
// The narrowest width holds the whole tab strip (style.css #sidebar-tabs).
export const SIDEBAR_WINDOW_SPEC = { title: 'Sidebar', width: 380, height: 820, minWidth: 360, minHeight: 360, onTop: true };

/** A key event of a window's page, as far as the sidebar reads it. */
interface SidebarInput {
  type: string;
  key: unknown;
  meta?: boolean;
  control?: boolean;
}

interface PreventableEvent {
  preventDefault(): void;
}

/** The window of Electron (BrowserWindow), as far as this module drives it. */
interface SidebarBrowserWindow {
  isDestroyed(): boolean;
  getBounds(): { x: number; y: number; width: number; height: number };
  isAlwaysOnTop(): boolean;
  setAlwaysOnTop(flag: boolean, level?: string): void;
  removeMenu?(): void;
  on(event: 'page-title-updated' | 'will-navigate' | 'close', listener: (event: PreventableEvent) => void): void;
  on(event: 'closed', listener: () => void): void;
  destroy(): void;
  hide(): void;
  showInactive(): void;
  isMinimized(): boolean;
  isVisible(): boolean;
  moveTop(): void;
  webContents: SidebarWebContents;
}

interface SidebarWebContents {
  setWindowOpenHandler(handler: (details: { url: string }) => { action: 'deny' }): void;
  on(event: 'will-navigate', listener: (event: PreventableEvent) => void): void;
  on(event: 'before-input-event', listener: (event: PreventableEvent, input: SidebarInput) => void): void;
  send(channel: string, ...args: unknown[]): void;
}

/** A place and size of a window of its own, and its saved pin. */
interface SidebarBounds {
  saved: { onTop?: boolean };
  bounds: object;
}

interface SidebarWindowOptions {
  getMainWindow: () => SidebarBrowserWindow | null | undefined;
  isQuitting: () => boolean;
  savedBounds: (kind: string, spec: typeof SIDEBAR_WINDOW_SPEC, place: { x: number; y: number; height: number } | null) => SidebarBounds;
  keepBounds: { call(win: SidebarBrowserWindow, kind: string): void }['call'];
  saveSettings: (kind: string, patch: { onTop: boolean }) => void;
  bringForward: { call(win: SidebarBrowserWindow): void }['call'];
  openExternal: (url: string) => void;
  title: () => string;
  icon: unknown;
  /** The owner of the main window's background throttling (app/main-page.ts). */
  throttle: { hold(reason: string, on: boolean): void };
}

/** The ipcMain of Electron, as far as register needs it. */
interface SidebarIpcMain {
  handle(channel: string, handler: (event: { sender?: unknown } | undefined, ...args: unknown[]) => unknown): void;
}

interface State {
  sidebar: SidebarBrowserWindow | null;
  /** Set while this side closes the window itself. */
  closing: boolean;
  /** Hidden along with the main window (macOS with remote access on). */
  hiddenWithMain: boolean;
}

const live = (win: SidebarBrowserWindow | null | undefined) => (win && !win.isDestroyed() ? win : null);

/** The answer to the main window's window.open, or null when it is not the sidebar's. */
function openAnswer({ getMainWindow, savedBounds, title, icon }: SidebarWindowOptions, state: State, { url, frameName }: { url: string; frameName: string }): { action: 'allow'; overrideBrowserWindowOptions: object } | null {
  if (frameName !== FRAME_NAME || url !== 'about:blank' || live(state.sidebar)) return null;
  // The first time it opens where it was: over the main window's left edge.
  const main = live(getMainWindow());
  const at = main ? main.getBounds() : null;
  const { saved, bounds } = savedBounds(KIND, SIDEBAR_WINDOW_SPEC, at && { x: at.x, y: at.y, height: at.height });
  return {
    action: 'allow',
    overrideBrowserWindowOptions: {
      ...bounds,
      minWidth: SIDEBAR_WINDOW_SPEC.minWidth,
      minHeight: SIDEBAR_WINDOW_SPEC.minHeight,
      title: title(),
      icon,
      backgroundColor: '#18181f',
      alwaysOnTop: saved.onTop ?? SIDEBAR_WINDOW_SPEC.onTop,
      autoHideMenuBar: true,
    },
  };
}

/** The window keeps the page it was given: no new windows, no navigation, no reload. */
function guardContents(win: SidebarBrowserWindow, openExternal: (url: string) => void): void {
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//i.test(url)) openExternal(url);
    return { action: 'deny' };
  });
  // A link, or a file dropped beside the drop zone, never replaces the sidebar.
  win.webContents.on('will-navigate', (event) => event.preventDefault());
  win.webContents.on('before-input-event', (event, input) => {
    if (input.type !== 'keyDown') return;
    const key = String(input.key).toLowerCase();
    if (key === 'f5' || (key === 'r' && (input.meta || input.control))) event.preventDefault();
  });
}

/** A close by the user asks the page to take the sidebar home first. */
function followClose({ getMainWindow, isQuitting, throttle }: SidebarWindowOptions, state: State, win: SidebarBrowserWindow): void {
  win.on('close', (event) => {
    const main = live(getMainWindow());
    if (state.closing || isQuitting() || !main) return;
    event.preventDefault();
    main.webContents.send('sidebar-window-close-requested');
  });
  win.on('closed', () => {
    if (state.sidebar !== win) return;
    state.sidebar = null;
    throttle.hold('sidebar', false);
  });
}

/** The window the main window's page has just opened ('did-create-window'). */
function adoptWindow(options: SidebarWindowOptions, state: State, win: SidebarBrowserWindow): void {
  state.sidebar = win;
  state.closing = false;
  state.hiddenWithMain = false;
  // No menu of its own: its Reload would empty the window.
  win.removeMenu?.();
  if (win.isAlwaysOnTop()) win.setAlwaysOnTop(true, 'floating');
  win.on('page-title-updated', (event) => event.preventDefault());
  guardContents(win, options.openExternal);
  options.keepBounds(win, KIND);
  // The sidebar's page is the main window's: it must keep running while that one is minimised.
  options.throttle.hold('sidebar', true);
  followClose(options, state, win);
}

/** Close it at once: the page has the sidebar back, or is going away. */
function closeSidebar(state: State): boolean {
  const win = live(state.sidebar);
  if (!win) return false;
  state.closing = true;
  win.destroy();
  return true;
}

/**
 * Something picked in the sidebar shows in the main window: it comes into
 * sight, and takes the keyboard too when `takeFocus` (a session to type in).
 */
function reveal({ getMainWindow, bringForward }: SidebarWindowOptions, takeFocus: unknown): boolean {
  const main = live(getMainWindow());
  if (!main) return false;
  if (takeFocus || main.isMinimized() || !main.isVisible()) bringForward(main);
  else main.moveTop();
  return true;
}

function pin({ saveSettings }: SidebarWindowOptions, state: State, onTop: unknown): boolean {
  const win = live(state.sidebar);
  if (!win) return false;
  const value = !!onTop;
  win.setAlwaysOnTop(value, 'floating');
  saveSettings(KIND, { onTop: value });
  return value;
}

/**
 * The main window went off screen or came back. Hidden (not minimised: the
 * sidebar stays usable then), it takes the sidebar's window with it.
 */
function follow({ getMainWindow }: SidebarWindowOptions, state: State): void {
  const main = live(getMainWindow());
  const win = live(state.sidebar);
  if (!main || !win) return;
  const hidden = !main.isVisible() && !main.isMinimized();
  if (hidden && !state.hiddenWithMain) {
    state.hiddenWithMain = true;
    win.hide();
  } else if (!hidden && state.hiddenWithMain) {
    state.hiddenWithMain = false;
    win.showInactive();
  }
}

/** The handlers the main window's page calls (preload.js). Each channel is named where it is registered: test/ipc-domains.test.js reads them. */
function registerHandlers(ipcMain: SidebarIpcMain, getMainWindow: SidebarWindowOptions['getMainWindow'], handlers: SidebarHandlers): void {
  // Boolean(), not a narrowing test: a sender is whatever called, not known to be a window's contents.
  const fromMain = (sender: unknown) => Boolean(sender) && sender === live(getMainWindow())?.webContents;
  const only =
    (fn: (...args: unknown[]) => unknown) =>
    (event: { sender?: unknown } | undefined, ...args: unknown[]) =>
      fromMain(event?.sender) ? fn(...args) : false;
  ipcMain.handle('sidebar-window-close', only(handlers.close));
  ipcMain.handle('sidebar-window-focus', only(handlers.focus));
  ipcMain.handle('sidebar-window-reveal-main', only(handlers.revealMain));
  ipcMain.handle('sidebar-window-get-on-top', only(handlers.isOnTop));
  ipcMain.handle('sidebar-window-set-on-top', only(handlers.setOnTop));
}

type SidebarHandlers = Record<'close' | 'focus' | 'revealMain' | 'isOnTop' | 'setOnTop', (...args: unknown[]) => unknown>;

/**
 * `savedBounds(kind, spec, place)` gives the window's last place and size and
 * its saved pin, `keepBounds(win, kind)` remembers them from then on, and
 * `saveSettings(kind, patch)` saves the pin (main.js, as for every window of
 * its own).
 */
export function createSidebarWindow(options: SidebarWindowOptions) {
  const state: State = { sidebar: null, closing: false, hiddenWithMain: false };

  const openHandler = (details: { url: string; frameName: string }) => openAnswer(options, state, details);
  const adopt = (win: SidebarBrowserWindow, details?: { frameName?: string }): void => {
    if (details?.frameName !== FRAME_NAME) return;
    adoptWindow(options, state, win);
  };
  const close = (): boolean => closeSidebar(state);
  function focus(): boolean {
    const win = live(state.sidebar);
    if (!win) return false;
    options.bringForward(win);
    return true;
  }
  const revealMain = (takeFocus?: unknown): boolean => reveal(options, takeFocus);
  const isOnTop = (): boolean => !!live(state.sidebar)?.isAlwaysOnTop();
  const setOnTop = (onTop: unknown): boolean => pin(options, state, onTop);
  const followMainWindow = (): void => follow(options, state);
  const isSidebarWindow = (win: SidebarBrowserWindow | null | undefined): boolean => !!win && win === live(state.sidebar);

  const register = (ipcMain: SidebarIpcMain): void => registerHandlers(ipcMain, options.getMainWindow, { close, focus, revealMain, isOnTop, setOnTop });

  return { openHandler, adopt, close, focus, revealMain, isOnTop, setOnTop, followMainWindow, isSidebarWindow, register };
}
