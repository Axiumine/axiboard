// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The frame that is on the screen for as long as Axiboard has the mouse and the
// keyboard: which app, which step, what it does, how long it may, and the
// buttons that end it. It is above the other windows and in no picture of the
// screen. Nothing is done where it is not seen: hidden, on another desktop, or
// under another window. It moves out of the way of a click, and takes no focus,
// so that what is typed goes where it should.

import type { BrowserWindow, BrowserWindowConstructorOptions, Rectangle, Screen, WebContents } from 'electron';
import type { ControlNow } from '../../common/ipc/screen-control-api';
import type { Point } from '../screen/coordinates';
import type { Sign } from './step-run';

type MadeWindow = Pick<BrowserWindow, 'loadFile' | 'setAlwaysOnTop' | 'setVisibleOnAllWorkspaces' | 'setContentProtection' | 'setBounds' | 'showInactive' | 'isVisible' | 'getNativeWindowHandle' | 'getMediaSourceId' | 'isDestroyed' | 'destroy'> & {
  webContents: Pick<WebContents, 'send' | 'setWindowOpenHandler'> & { on(event: string, listener: (event: { preventDefault(): void }) => void): unknown };
};

export interface FrameWindowDeps {
  app: { on(event: 'browser-window-created', listener: (event: unknown, win: { on(event: 'closed', listener: () => void): unknown }) => void): unknown };
  BrowserWindow: (new (options: BrowserWindowConstructorOptions) => MadeWindow) & { getAllWindows(): readonly { isFocusable(): boolean }[] };
  screen: Pick<Screen, 'getCursorScreenPoint' | 'getDisplayNearestPoint'>;
  appPaths: { page(name: string): string; preload(): string };
  platform: string;
  /** Whether a window that is "visible" is on a desktop that is not the one on the screen (Windows). */
  isCloaked: (handle: Buffer) => boolean;
  /** The window that is under a point, as the system says. */
  under: (at: Point) => Promise<{ id: string } | null>;
  log: { error(...args: unknown[]): void };
}

/** A window that every desktop shows: a panel on the Mac, and on Windows, where nothing else says so, a tool window. */
const TYPES: Readonly<Record<string, string>> = { darwin: 'panel', win32: 'toolbar' };
const SIZE = { width: 360, height: 190 };
const FROM_THE_EDGE = 16;
/** A place this near is under it as well. */
const ROOM = 24;
/** Its corners are round, and what is there is not its own. */
const INSET = 24;

/** The corners of a display, the one it opens in first. */
function cornersOf({ x, y, width, height }: Rectangle): Rectangle[] {
  const [left, top] = [x + FROM_THE_EDGE, y + FROM_THE_EDGE];
  const [right, bottom] = [x + width - SIZE.width - FROM_THE_EDGE, y + height - SIZE.height - FROM_THE_EDGE];
  return [{ x: right, y: bottom }, { x: left, y: bottom }, { x: right, y: top }, { x: left, y: top }].map(corner => ({ ...corner, ...SIZE }));
}

const isNear = ({ x, y, width, height }: Rectangle, at: Point): boolean => at.x >= x - ROOM && at.y >= y - ROOM && at.x < x + width + ROOM && at.y < y + height + ROOM;

/** Its middle, and a place by each corner. */
function placesIn({ x, y, width, height }: Rectangle): Point[] {
  const [left, right, top, bottom] = [x + INSET, x + width - INSET, y + INSET, y + height - INSET];
  return [{ x: x + width / 2, y: y + height / 2 }, { x: left, y: top }, { x: right, y: top }, { x: left, y: bottom }, { x: right, y: bottom }];
}

export class FrameWindow implements Sign {
  readonly #deps: FrameWindowDeps;
  #open: { win: MadeWindow; place: Rectangle; isDrawn: Promise<boolean> } | null = null;

  constructor(deps: FrameWindowDeps) {
    this.#deps = deps;
    // An app that ends with its last window must not find this one still there.
    if (deps.platform !== 'darwin') deps.app.on('browser-window-created', (_event, win) => { win.on('closed', () => { this.#leaveWithTheOthers(); }); });
  }

  /** What there is to say now; with null there is nothing any more, and it goes. */
  show(now: ControlNow | null): void {
    if (!now) this.#close();
    else {
      this.#open ??= this.#make();
      this.#open.win.webContents.send('screen-control-changed', now);
    }
  }

  isPage(sender: unknown): boolean {
    return this.#open !== null && sender === this.#open.win.webContents;
  }

  async isSeen(): Promise<boolean> {
    const open = this.#open;
    if (!open || !(await open.isDrawn)) return false;
    const { win, place } = open;
    if (win.isDestroyed() || !win.isVisible() || this.#deps.isCloaked(win.getNativeWindowHandle())) return false;
    const id = win.getMediaSourceId().split(':')[1];
    const there = await Promise.all(placesIn(place).map(at => this.#deps.under(at)));
    return there.every(window => window?.id === id);
  }

  makeRoom(places: readonly Point[]): void {
    const isFree = (corner: Rectangle): boolean => !places.some(at => isNear(corner, at));
    if (!this.#open || isFree(this.#open.place)) return;
    const { workArea } = this.#deps.screen.getDisplayNearestPoint(this.#open.place);
    // With two places at most one corner is always free, but on a display that is hardly larger than it.
    const free = cornersOf(workArea).find(isFree);
    if (!free) return;
    this.#open.place = free;
    this.#open.win.setBounds(free);
  }

  #close(): void {
    const open = this.#open;
    this.#open = null;
    open?.win.destroy();
  }

  /** Those that take no focus are no window to work in: this one, the sign of the microphone, a drawing. */
  #leaveWithTheOthers(): void {
    if (this.#deps.BrowserWindow.getAllWindows().every(win => !win.isFocusable())) this.#close();
  }

  #make(): { win: MadeWindow; place: Rectangle; isDrawn: Promise<boolean> } {
    const { BrowserWindow, appPaths, platform, screen, log } = this.#deps;
    const type = TYPES[platform];
    const win = new BrowserWindow({
      ...SIZE, show: false, frame: false, transparent: true, resizable: false, minimizable: false, maximizable: false, fullscreenable: false,
      focusable: false, acceptFirstMouse: true, skipTaskbar: true, title: 'Axiboard is using the screen', ...(type && { type }),
      webPreferences: { preload: appPaths.preload(), nodeIntegration: false, nodeIntegrationInSubFrames: false, contextIsolation: true, backgroundThrottling: false },
    });
    // Linux has no such thing; there it is never in the picture of another window either.
    if (platform !== 'linux') win.setContentProtection(true);
    win.setAlwaysOnTop(true, 'screen-saver');
    win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true, skipTransformProcessType: true });
    win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    win.webContents.on('will-navigate', (event) => { event.preventDefault(); });
    // It is out of sight then, which pauses whatever is being done; the next thing there is to say opens another.
    win.webContents.on('render-process-gone', () => { this.#close(); });
    const [place = { x: 0, y: 0, ...SIZE }] = cornersOf(screen.getDisplayNearestPoint(screen.getCursorScreenPoint()).workArea);
    win.setBounds(place);
    win.showInactive();
    const isDrawn = win.loadFile(appPaths.page('screen-control.html')).then(() => true, (err: unknown) => {
      log.error('[screen control] its frame did not open:', err);
      return false;
    });
    return { win, place, isDrawn };
  }
}
