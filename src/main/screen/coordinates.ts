// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// From a pixel of the image an agent looked at to the point of the screen it
// shows, and back. The mapping is Freefall's (act/mapping.py, MIT), written
// again here; its licence is in scripts/third-party-extra.js.
//
// Points of the screen are those of Electron's `screen` module: they are not
// pixels where a screen has a scale, and they are below zero on a screen to the
// left of the main one, or above it.
//
// A model's service makes a large image smaller before the model reads it, and
// tells nobody: the model then gives points of an image that nobody has. So an
// image is already as small as the strictest of them wants it.

export interface Point {
  x: number;
  y: number;
}
export interface Size {
  width: number;
  height: number;
}
/** A part of the screen, in its points. */
export interface Area extends Point, Size {}

// Claude's limits for the models that read the least, from its guide "Coordinates and bounding boxes" (read on 24 December 2026).
const PATCH = 28;
const LONGEST_SIDE = 1568;
const MOST_PATCHES = 1568;

const patches = (side: number): number => Math.ceil(side / PATCH);

function isReadWhole({ width, height }: Size): boolean {
  return Math.max(patches(width), patches(height)) * PATCH <= LONGEST_SIDE && patches(width) * patches(height) <= MOST_PATCHES;
}

/** A half goes to the even number, as the services round it. */
function rounded(value: number): number {
  const below = Math.floor(value);
  if (value - below !== 0.5) return Math.round(value);
  return below % 2 === 0 ? below : below + 1;
}

/** The size with that long side. */
function withLongSide({ width, height }: Size, long: number): Size {
  const short = Math.max(1, rounded((long * Math.min(width, height)) / Math.max(width, height)));
  return width >= height ? { width: long, height: short } : { width: short, height: long };
}

/** The largest size of the same shape that a model reads as it is. */
export function fitted(size: Size): Size {
  if (isReadWhole(size)) return size;
  let fits = 1;
  let tooLong = Math.max(size.width, size.height);
  while (fits + 1 < tooLong) {
    const middle = Math.floor((fits + tooLong) / 2);
    if (isReadWhole(withLongSide(size, middle))) fits = middle;
    else tooLong = middle;
  }
  return withLongSide(size, fits);
}

const isIn = ({ x, y, width, height }: Area, point: Point): boolean => point.x >= x && point.y >= y && point.x < x + width && point.y < y + height;

/** The one in front at a point, of windows that go from the front to the back. */
export const windowUnder = <W extends { area: Area }>(windows: readonly W[], point: Point): W | null => windows.find(({ area }) => isIn(area, point)) ?? null;

export const wholeOf = ({ width, height }: Size): Area => ({ x: 0, y: 0, width, height });

/** An image of a part of the screen, or of a larger image. */
export class ShotMap {
  readonly image: Size;
  readonly area: Area;

  constructor(image: Size, area: Area) {
    this.image = image;
    this.area = area;
  }

  holds({ x, y }: Point): boolean {
    return x >= 0 && y >= 0 && x < this.image.width && y < this.image.height;
  }

  /** The middle of what a pixel shows. */
  toScreen({ x, y }: Point): Point {
    const { width, height } = this.toScreenSize({ width: x + 0.5, height: y + 0.5 });
    return { x: this.area.x + width, y: this.area.y + height };
  }

  toScreenSize({ width, height }: Size): Size {
    return { width: (width * this.area.width) / this.image.width, height: (height * this.area.height) / this.image.height };
  }

  /** What a part of the image is of. */
  toScreenArea({ x, y, width, height }: Area): Area {
    const from = this.toScreenSize({ width: x, height: y });
    return { x: this.area.x + from.width, y: this.area.y + from.height, ...this.toScreenSize({ width, height }) };
  }

  /** The pixel that shows a point of the screen; null when none does. */
  toImage({ x, y }: Point): Point | null {
    const pixel = {
      x: Math.floor(((x - this.area.x) * this.image.width) / this.area.width),
      y: Math.floor(((y - this.area.y) * this.image.height) / this.area.height),
    };
    return this.holds(pixel) ? pixel : null;
  }
}
