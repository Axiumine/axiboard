// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The window of the voice (src/renderer/voice.html): what was said, the
// questions that wait and the plan. It stays above the other apps, so that a
// question is in front of a user who speaks from one of them, and on macOS over
// an app on the whole screen too. When it comes by itself it takes no keyboard:
// what the user is typing goes where it went.

import type { BrowserWindow, Point, Rectangle } from 'electron';
import { logLoad } from '../app/page-load';
import type { PageWindowSpec, WindowSettings } from '../app/page-windows';

type Place = Required<Pick<WindowSettings, 'width' | 'height'>> & { x: number; y: number };

export interface VoiceWindowDeps {
  createPageWindow: (kind: string, spec: PageWindowSpec, options: { bounds: WindowSettings; inactive: boolean }) => BrowserWindow;
  /** Where it was left, and how large. */
  settingsOf: (kind: string) => WindowSettings;
  screen: { getCursorScreenPoint(): Point; getDisplayNearestPoint(point: Point): { workArea: Rectangle } };
  /** The page's file. */
  page: string;
  /** It goes with this one: the app ends with its last window. */
  mainWindow: () => Pick<BrowserWindow, 'once' | 'removeListener'> | null | undefined;
  /** The keyboard came to it. */
  onFocus: () => void;
  onClosed: () => void;
}

const KIND = 'voice';
const SPEC = { title: 'Voice', width: 460, height: 560, minWidth: 300, minHeight: 240, onTop: true, isPanel: true } as const;
const FROM_THE_EDGE = 24;

export class VoiceWindow {
  readonly #deps: VoiceWindowDeps;
  #win: BrowserWindow | null = null;

  constructor(deps: VoiceWindowDeps) {
    this.#deps = deps;
  }

  isOpen(): boolean {
    return this.#win !== null;
  }

  isFocused(): boolean {
    return this.#win?.isFocused() ?? false;
  }

  /** The user asked for it: they are about to type in it. */
  open(): void {
    if (!this.#win) {
      const win = this.#make(false);
      win.once('ready-to-show', () => { win.focus(); });
      return;
    }
    this.#win.show();
    this.#win.focus();
  }

  /** In sight, above the others, with the keyboard left where it is. */
  showInactive(): void {
    if (this.#win) this.#win.showInactive();
    else this.#make(true);
  }

  close(): void {
    this.#win?.close();
  }

  send(channel: string, args: readonly unknown[]): void {
    this.#win?.webContents.send(channel, ...args);
  }

  #make(inactive: boolean): BrowserWindow {
    const { createPageWindow, page, mainWindow, onFocus, onClosed } = this.#deps;
    const win = createPageWindow(KIND, SPEC, { bounds: this.#place(), inactive });
    this.#win = win;
    const main = mainWindow();
    const goWithIt = (): void => { this.close(); };
    main?.once('closed', goWithIt);
    win.on('focus', onFocus);
    // Words of models are in it: no page opens from there, not even in the browser.
    win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    // A page that fell is made again the next time.
    win.webContents.on('render-process-gone', () => { win.destroy(); });
    win.on('closed', () => {
      main?.removeListener('closed', goWithIt);
      this.#win = null;
      onClosed();
    });
    logLoad(win.loadFile(page), 'the window of the voice');
    return win;
  }

  /** Where it was left, on the screen the user is on; or in the corner of that one. */
  #place(): Place {
    const { screen, settingsOf } = this.#deps;
    const { x, y, width: w, height: h } = settingsOf(KIND);
    const { workArea: area } = screen.getDisplayNearestPoint(screen.getCursorScreenPoint());
    const [width, height] = [Math.min(w ?? SPEC.width, area.width), Math.min(h ?? SPEC.height, area.height)];
    const isIn = (at: number | null | undefined, from: number, room: number): at is number => typeof at === 'number' && at >= from && at <= from + room;
    if (isIn(x, area.x, area.width - width) && isIn(y, area.y, area.height - height)) return { x, y, width, height };
    return { x: Math.max(area.x, area.x + area.width - width - FROM_THE_EDGE), y: Math.min(area.y + FROM_THE_EDGE, area.y + area.height - height), width, height };
  }
}
