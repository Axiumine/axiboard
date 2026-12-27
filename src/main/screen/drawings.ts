// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The windows a drawing is on: one over each display it is about, transparent,
// above the others. Clicks go through them and the keyboard never comes to them.
// There is one drawing at a time, and it goes by itself after a while.

import type { BrowserWindow, BrowserWindowConstructorOptions, Rectangle, Screen } from 'electron';
import { drawingHash, extentsOf, hasRoom, type ShownDrawing } from '../../common/screen-drawing';
import { logLoad } from '../app/page-load';
import { quoted } from '../manage/confirm-text';
import { common, without } from './areas';
import { windowUnder, type Area, type Point } from './coordinates';
import { DRAWN_SECONDS, type Drawing, type DrawingWindows } from './marking';
import type { Mark } from './marks';
import type { StopKeys } from './stop-keys';

interface DrawingsDeps {
  platform: string;
  BrowserWindow: new (options: BrowserWindowConstructorOptions) => BrowserWindow;
  screen: Pick<Screen, 'getAllDisplays'>;
  /** The page's file. */
  page: string;
  keys: Pick<StopKeys, 'name' | 'follow'>;
}

interface Open {
  window: BrowserWindow;
  bounds: Rectangle;
}
/** `seen`: ends once it is on the screen, and fails when it will not be. */
interface Opening extends Open {
  seen: Promise<void>;
}
/** The part of a display that a drawing is about, in points of the screen. */
interface Place {
  bounds: Rectangle;
  there: Area;
}

const LONGEST_NAME = 40;
const cut = (name: string): string => (name.length > LONGEST_NAME ? `${name.slice(0, LONGEST_NAME)}…` : name);
const DRAWN_MS = DRAWN_SECONDS * 1000;
/** Its page is a small one of the app: it takes some tenths of a second, and more on a computer that is very busy. */
const LOAD_MS = 10_000;

const inTime = (loads: Promise<unknown>): Promise<void> =>
  new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(new Error('the page of a drawing took too long'));
    }, LOAD_MS);
    void loads
      .then(() => {
        resolve();
      }, reject)
      .finally(() => {
        clearTimeout(timer);
      });
  });

/** Something in points of a display, from its corner. */
const fromCorner = <P extends Point>(place: P, corner: Point): P => ({ ...place, x: place.x - corner.x, y: place.y - corner.y });

function onDisplay(mark: Mark, corner: Point): Mark {
  const from = <P extends Point>(place: P): P => fromCorner(place, corner);
  if (mark.kind === 'box') return { ...mark, area: from(mark.area) };
  if (mark.kind === 'arrow') return { ...mark, from: from(mark.from), to: from(mark.to) };
  return { ...mark, at: from(mark.at) };
}

/** Where a mark begins. */
function pointOf(mark: Mark): Point {
  if (mark.kind === 'box') return mark.area;
  return mark.kind === 'arrow' ? mark.from : mark.at;
}

const outside = (value: number, least: number, size: number): number => Math.max(least - value, 0, value - least - size);
const distance = ({ x, y }: Point, { there }: Place): number => Math.hypot(outside(x, there.x, there.width), outside(y, there.y, there.height));

/** The place that has the words of a mark, which are written once: where it begins, or the nearest. */
const homeOf = (mark: Mark, places: readonly Place[]): Place | undefined => places.toSorted((a, b) => distance(pointOf(mark), a) - distance(pointOf(mark), b)).at(0);

export class Drawings implements DrawingWindows {
  private readonly deps: DrawingsDeps;
  private open: Open[] = [];
  private timer: NodeJS.Timeout | undefined;
  /** Tells whoever drew what is on the screen that it went. */
  private gone: (() => void) | undefined;

  constructor(deps: DrawingsDeps) {
    this.deps = deps;
  }

  /** Draws, in the place of what was drawn before. */
  async show(drawing: Drawing, gone?: () => void): Promise<void> {
    this.clear();
    const opening = this.onDisplays(drawing).map(({ bounds, shown }) => this.windowOver(bounds, drawingHash(shown)));
    this.open = opening;
    this.deps.keys.follow();
    this.timer = setTimeout(() => {
      this.clear();
    }, DRAWN_MS);
    await inTime(Promise.all(opening.map(({ seen }) => seen)));
    this.gone = gone;
  }

  clear(): void {
    clearTimeout(this.timer);
    for (const { window } of this.standing()) window.destroy();
    this.open = [];
    this.deps.keys.follow();
    const { gone } = this;
    this.gone = undefined;
    gone?.();
  }

  get isShown(): boolean {
    return this.standing().length > 0;
  }

  extentsOf(drawing: Omit<Drawing, 'clearOf'>): Area[] {
    return this.onDisplays({ ...drawing, clearOf: [] }).flatMap(({ bounds, shown }) => extentsOf(shown).map((area) => ({ ...area, x: area.x + bounds.x, y: area.y + bounds.y })));
  }

  shows(at: Point): boolean {
    return this.deps.screen.getAllDisplays().some(({ bounds }) => windowUnder([{ area: bounds }], at) !== null);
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

  /** What is shown on each display the drawing is about, but not where it has a strip of it alone. */
  private onDisplays({ by, near, marks, clearOf }: Drawing): { bounds: Rectangle; shown: ShownDrawing }[] {
    const { keys, screen } = this.deps;
    const name = by === null ? 'a session' : quoted(cut(by));
    const places: Place[] = screen.getAllDisplays().flatMap(({ bounds }) => {
      const there = common(bounds, near);
      return there && hasRoom(there) ? [{ bounds, there }] : [];
    });
    return places.map((place) => {
      const { bounds, there } = place;
      const within = without(there, clearOf).map((part) => fromCorner(part, bounds));
      const shown = marks.map((mark) => onDisplay(homeOf(mark, places) === place ? mark : { ...mark, text: null }, bounds));
      return { bounds, shown: { by: name, keys: keys.name, about: fromCorner(there, bounds), within, marks: shown } };
    });
  }

  private standing(): Open[] {
    return this.open.filter(({ window }) => !window.isDestroyed());
  }

  private windowOver(bounds: Rectangle, hash: string): Opening {
    const { BrowserWindow: Window, page, platform } = this.deps;
    const window = new Window({
      ...bounds,
      show: false,
      frame: false,
      transparent: true,
      hasShadow: false,
      roundedCorners: false,
      enableLargerThanScreen: true,
      resizable: false,
      movable: false,
      skipTaskbar: true,
      focusable: false,
      title: 'Axiboard',
      ...(platform === 'darwin' ? { type: 'panel' } : {}),
      webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false, backgroundThrottling: false },
    });
    window.setAlwaysOnTop(true, 'screen-saver');
    window.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true, skipTransformProcessType: true });
    window.setIgnoreMouseEvents(true);
    if (platform !== 'linux') window.setContentProtection(true);
    const load = window.loadFile(page, { hash });
    logLoad(load, 'a drawing on the screen');
    const seen = load.then(() => {
      if (window.isDestroyed()) throw new Error('the drawing was taken away');
      window.showInactive();
    });
    return { window, bounds, seen };
  }
}
