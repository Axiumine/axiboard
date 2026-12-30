// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Pages in a window of their own: the Task Manager, Stats, Notifications, and the small
// window every page of its own opens in, with its place, its size and its pin
// remembered per kind. Moved from main.js unchanged; main.js's state is read
// through `get` when a window opens.

import type { BrowserWindow, BrowserWindowConstructorOptions, Screen, Shell } from 'electron';
import { logLoad } from './page-load';

/** What a kind of page window is. */
export interface PageWindowSpec {
  title: string;
  width: number;
  height: number;
  minWidth: number;
  minHeight: number;
  onTop: boolean;
  webview?: boolean;
  /** Above the other apps and on every desktop: on macOS over one on the whole screen too, and it takes the keyboard without bringing the app forward. */
  isPanel?: boolean;
}

/** A kind's saved place, size and pin, or one window's own place. */
export interface WindowSettings {
  x?: number | null;
  y?: number | null;
  width?: number;
  height?: number;
  onTop?: boolean;
}

interface GlobalSettings {
  toolWindows?: Record<string, WindowSettings>;
  taskManagerWindow?: WindowSettings;
}

interface Bounds {
  width: number;
  height: number;
  x?: number;
  y?: number;
}

export interface PageWindowsDeps {
  getSetting: (key: string) => unknown;
  setSetting: (key: string, value: unknown) => void;
  appPaths: { page(name: string): string; preload(): string; windowIcon(): string };
  rememberOpenWindows: () => void;
  BrowserWindow: typeof BrowserWindow;
  windowTheme: { options(background?: string): object; track(win: BrowserWindow, background?: string): void };
  shell: Pick<Shell, 'openExternal'>;
  screen: Pick<Screen, 'getAllDisplays'>;
}

// --- Pages in a window of their own: the Task Manager, Stats and Notifications ---
// From the button in their icon's tooltip: a small window that can stay above the others, to keep in sight while
// working. Each remembers its place and size, and whether it stays on top (the Task Manager does at first). They
// close with the main window.
export const TOOL_WINDOWS: Record<string, PageWindowSpec & { page: string }> = {
  'task-manager': { page: 'task-manager.html', title: 'Task Manager', width: 640, height: 560, minWidth: 380, minHeight: 280, onTop: true },
  stats: { page: 'stats.html', title: 'Stats', width: 760, height: 720, minWidth: 420, minHeight: 320, onTop: false },
  notifications: { page: 'notifications.html', title: 'Notifications', width: 460, height: 620, minWidth: 320, minHeight: 280, onTop: false },
};

const PANEL = { skipTaskbar: true, minimizable: false, maximizable: false, fullscreenable: false } as const;
const panelOptions = (): BrowserWindowConstructorOptions => ({ ...PANEL, ...(process.platform === 'darwin' && { type: 'panel' }) });

function putAbove(win: BrowserWindow, { onTop, isPanel }: Pick<PageWindowSpec, 'onTop' | 'isPanel'>): void {
  if (onTop) win.setAlwaysOnTop(true, 'floating');
  if (isPanel) win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true, skipTransformProcessType: true });
}

type GetDeps = () => PageWindowsDeps;

function savedSettings(get: GetDeps, kind: string): WindowSettings {
  const { getSetting } = get();
  const global = (getSetting('global') || {}) as GlobalSettings;
  // 1.6.1 kept the Task Manager's window under its own key.
  return global.toolWindows?.[kind] || (kind === 'task-manager' ? global.taskManagerWindow : null) || {};
}

function saveSettings(get: GetDeps, kind: string, patch: WindowSettings): void {
  const { getSetting, setSetting } = get();
  const global = (getSetting('global') || {}) as GlobalSettings;
  global.toolWindows = { ...(global.toolWindows || {}), [kind]: { ...savedSettings(get, kind), ...patch } };
  setSetting('global', global);
}

function bringForward(win: BrowserWindow): void {
  if (win.isMinimized()) win.restore();
  win.show();
  win.focus();
}

/** Where a window of `kind` opens: its saved settings and the bounds that follow from them. */
function placeOf(get: GetDeps, kind: string, spec: PageWindowSpec, { offset = 0, place = null }: { offset?: number; place?: WindowSettings | null } = {}): { saved: WindowSettings; bounds: Bounds } {
  const { screen } = get();
  const saved = { ...savedSettings(get, kind), ...(place || {}) };
  const bounds: Bounds = { width: saved.width || spec.width, height: saved.height || spec.height };
  const { x, y } = saved;
  const onScreen =
    x != null &&
    y != null &&
    screen.getAllDisplays().some((d) => {
      const b = d.workArea;
      return x >= b.x - 100 && x < b.x + b.width && y >= b.y - 50 && y < b.y + b.height;
    });
  if (onScreen) Object.assign(bounds, { x: x + offset, y: y + offset });
  return { saved, bounds };
}

/** Remember the place and size of a window of `kind` from now on. */
function keepBounds(get: GetDeps, win: BrowserWindow, kind: string): void {
  let boundsTimer: ReturnType<typeof setTimeout> | undefined;
  const saveBounds = () => {
    clearTimeout(boundsTimer);
    boundsTimer = setTimeout(() => {
      if (win.isDestroyed() || win.isMinimized()) return;
      const b = win.getBounds();
      saveSettings(get, kind, { x: b.x, y: b.y, width: b.width, height: b.height });
    }, 500);
  };
  win.on('resize', saveBounds);
  win.on('move', saveBounds);
  win.on('closed', () => clearTimeout(boundsTimer));
}

/**
 * A small window for a page of its own, `kind` naming where its place and
 * size are remembered. `offset` moves it down and right from that place, so
 * a second window of the same kind does not hide the first.
 */
function openPage(get: GetDeps, kind: string, spec: PageWindowSpec, { offset = 0, bounds: place = null, inactive = false }: Partial<{ offset: number; bounds: WindowSettings | null | undefined; inactive: boolean }> = {}): BrowserWindow {
  const { BrowserWindow, windowTheme, appPaths, shell } = get();
  // `place`: where this very window was (opened again at a start), rather
  // than where its kind last was.
  if (place) offset = 0;
  const { saved, bounds } = placeOf(get, kind, spec, { offset, place });
  const win = new BrowserWindow({
    ...bounds,
    minWidth: spec.minWidth,
    minHeight: spec.minHeight,
    title: spec.title,
    ...windowTheme.options('#111118'),
    ...(spec.isPanel && panelOptions()),
    show: false,
    icon: appPaths.windowIcon(),
    webPreferences: {
      preload: appPaths.preload(),
      nodeIntegration: false,
      nodeIntegrationInSubFrames: false,
      contextIsolation: true,
      // Only the pages that show a pull request's page on GitHub (web-page.js).
      webviewTag: !!spec.webview,
    },
  });
  windowTheme.track(win, '#111118');
  putAbove(win, { ...spec, onTop: saved.onTop ?? spec.onTop });
  // Opened again at a start, it does not take the focus from the main window.
  win.once('ready-to-show', () => (inactive ? win.showInactive() : win.show()));
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//i.test(url)) shell.openExternal(url).catch(() => {});
    return { action: 'deny' };
  });
  win.webContents.on('will-navigate', (event) => event.preventDefault());

  keepBounds(get, win, kind);
  return win;
}

/** Open the tool window of `kind`, or bring forward the one that is open (`toolWindows`, kind → window). */
function openTool(get: GetDeps, toolWindows: Map<string, BrowserWindow>, kind: string, { bounds, inactive = false }: { bounds?: WindowSettings | null | undefined; inactive?: boolean } = {}): void {
  const { appPaths, rememberOpenWindows } = get();
  const spec = TOOL_WINDOWS[kind];
  if (!spec) return;
  const open = toolWindows.get(kind);
  if (open && !open.isDestroyed()) {
    bringForward(open);
    return;
  }
  const win = openPage(get, kind, spec, { bounds, inactive });
  toolWindows.set(kind, win);
  logLoad(win.loadFile(appPaths.page(spec.page)), `the ${kind} window`);
  win.on('closed', () => {
    if (toolWindows.get(kind) === win) toolWindows.delete(kind);
    rememberOpenWindows();
  });
  rememberOpenWindows();
}

export function createPageWindows(get: GetDeps) {
  const toolWindows = new Map<string, BrowserWindow>(); // kind → BrowserWindow

  return {
    toolWindows,
    toolWindowSettings: (kind: string): WindowSettings => savedSettings(get, kind),
    saveToolWindowSettings: (kind: string, patch: WindowSettings): void => saveSettings(get, kind, patch),
    openToolWindow: (kind: string, options?: { bounds?: WindowSettings | null | undefined; inactive?: boolean }): void => openTool(get, toolWindows, kind, options),
    bringForward,
    createPageWindow: (kind: string, spec: PageWindowSpec, options?: Partial<{ offset: number; bounds: WindowSettings | null | undefined; inactive: boolean }>): BrowserWindow => openPage(get, kind, spec, options),
    pageWindowPlace: (kind: string, spec: PageWindowSpec, options?: { offset?: number; place?: WindowSettings | null }) => placeOf(get, kind, spec, options),
    keepPageWindowBounds: (win: BrowserWindow, kind: string): void => keepBounds(get, win, kind),
  };
}
