// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The windows a drawing is on: one over each display it is about, transparent,
// above the others. Clicks go through them and the keyboard never comes to them.
// There is one drawing at a time, and it goes by itself after a while.

import type { BrowserWindow, BrowserWindowConstructorOptions, Rectangle, Screen } from 'electron';
import { drawingHash, extentsOf, type ShownDrawing } from '../../common/screen-drawing';
import { logLoad } from '../app/page-load';
import { quoted } from '../manage/confirm-text';
import type { Area, Point } from './coordinates';
import { DRAWN_SECONDS, common, type Drawing, type DrawingWindows } from './marking';
import type { Mark } from './marks';
import type { StopKeys } from './stop-keys';

interface DrawingsDeps {
  platform: string;
  BrowserWindow: new (options: BrowserWindowConstructorOptions) => BrowserWindow;
  screen: Pick<Screen, 'getAllDisplays'>;
  /** The page's file. */
  page: string;
  keys: Pick<StopKeys, 'name' | 'holdFor'>;
}

interface Open { window: BrowserWindow; bounds: Rectangle }

const LONGEST_NAME = 40;
const cut = (name: string): string => (name.length > LONGEST_NAME ? `${name.slice(0, LONGEST_NAME)}…` : name);
const DRAWN_MS = DRAWN_SECONDS * 1000;

/** A mark in points of a display, from its corner. */
function onDisplay(mark: Mark, corner: Point): Mark {
  const from = ({ x, y }: Point): Point => ({ x: x - corner.x, y: y - corner.y });
  if (mark.kind === 'box') return { ...mark, area: { ...mark.area, ...from(mark.area) } };
  if (mark.kind === 'arrow') return { ...mark, from: from(mark.from), to: from(mark.to) };
  return { ...mark, at: from(mark.at) };
}

export class Drawings implements DrawingWindows {
  private readonly deps: DrawingsDeps;
  private open: Open[] = [];
  private timer: NodeJS.Timeout | undefined;

  constructor(deps: DrawingsDeps) {
    this.deps = deps;
  }

  /** Draws, in the place of what was drawn before. */
  show(drawing: Drawing): void {
    this.clear();
    this.open = this.onDisplays(drawing).map(({ bounds, shown }) => ({ bounds, window: this.windowOver(bounds, drawingHash(shown)) }));
    this.deps.keys.holdFor(DRAWN_MS);
    this.timer = setTimeout(() => { this.clear(); }, DRAWN_MS);
  }

  clear(): void {
    clearTimeout(this.timer);
    for (const { window } of this.standing()) window.destroy();
    this.open = [];
  }

  extentsOf(drawing: Drawing): Area[] {
    return this.onDisplays(drawing).flatMap(({ bounds, shown }) => extentsOf(shown).map(area => ({ ...area, x: area.x + bounds.x, y: area.y + bounds.y })));
  }

  owns(id: string): boolean {
    return this.standing().some(({ window }) => window.getMediaSourceId().split(':')[1] === id);
  }

  /** Looks while nothing is drawn, for a picture of the screen where no window can be kept out of one. */
  async aside<T>(look: () => Promise<T>): Promise<T> {
    for (const { window } of this.standing()) window.hide();
    try {
      return await look();
    } finally {
      for (const { window, bounds } of this.standing()) {
        window.showInactive();
        // A window manager may put a window that comes back elsewhere.
        window.setBounds(bounds);
      }
    }
  }

  /** What is shown on each display the drawing is about. */
  private onDisplays({ by, near, marks }: Drawing): { bounds: Rectangle; shown: ShownDrawing }[] {
    const { keys, screen } = this.deps;
    const name = by === null ? 'a session' : quoted(cut(by));
    return screen.getAllDisplays().flatMap(({ bounds }) => {
      const there = common(bounds, near);
      const about = there && { ...there, x: there.x - bounds.x, y: there.y - bounds.y };
      return about ? [{ bounds, shown: { by: name, keys: keys.name, about, marks: marks.map(mark => onDisplay(mark, bounds)) } }] : [];
    });
  }

  private standing(): Open[] {
    return this.open.filter(({ window }) => !window.isDestroyed());
  }

  private windowOver(bounds: Rectangle, hash: string): BrowserWindow {
    const { BrowserWindow: Window, page, platform } = this.deps;
    const window = new Window({
      ...bounds, show: false, frame: false, transparent: true, hasShadow: false, roundedCorners: false, enableLargerThanScreen: true,
      resizable: false, movable: false, skipTaskbar: true, focusable: false, title: 'Axiboard',
      ...(platform === 'darwin' ? { type: 'panel' } : {}),
      webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false, backgroundThrottling: false },
    });
    window.setAlwaysOnTop(true, 'screen-saver');
    window.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true, skipTransformProcessType: true });
    window.setIgnoreMouseEvents(true);
    if (platform !== 'linux') window.setContentProtection(true);
    logLoad(window.loadFile(page, { hash }).then(() => { if (!window.isDestroyed()) window.showInactive(); }), 'a drawing on the screen');
    return window;
  }
}
