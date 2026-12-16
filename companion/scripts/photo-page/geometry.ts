// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the photo page works out, with nothing of the page in it: where a photo
// is on screen, the crop and its handles, the shapes drawn on it. All of it in
// the photo's own pixels, as it is turned now, so that what is saved is what
// was seen whatever the screen.

export type Point = { x: number; y: number };
export type Size = { width: number; height: number };
export type Rect = Point & Size;

export type Shape = 'pen' | 'arrow' | 'circle' | 'box';
/** One thing drawn: the points of a stroke, or where a shape starts and ends. */
export type Mark = { shape: Shape; color: string; width: number; points: Point[] };

/** A photo's edits: its quarter turns clockwise, what is kept of it, and what is drawn on it. */
export type Edits = { turns: number; crop: Rect; marks: Mark[] };

/** From the photo's pixels to the screen's: `p * scale + (x, y)`. */
export type View = { scale: number; x: number; y: number };

export const whole = ({ width, height }: Size): Rect => ({ x: 0, y: 0, width, height });
export const sameRect = (a: Rect, b: Rect): boolean => a.x === b.x && a.y === b.y && a.width === b.width && a.height === b.height;

/** The photo's size after `turns` quarter turns. */
export const turnedSize = ({ width, height }: Size, turns: number): Size => (turns % 2 ? { width: height, height: width } : { width, height });

/** The edits with the photo turned a quarter clockwise; `size` is its size before that. */
export function turnEdits({ turns, crop, marks }: Edits, size: Size): Edits {
  const point = ({ x, y }: Point): Point => ({ x: size.height - y, y: x });
  return {
    turns: (turns + 1) % 4,
    crop: { x: size.height - crop.y - crop.height, y: crop.x, width: crop.height, height: crop.width },
    marks: marks.map((mark) => ({ ...mark, points: mark.points.map(point) })),
  };
}

/** Whether there is anything to save. */
export const isEdited = ({ turns, crop, marks }: Edits, photo: Size): boolean => turns !== 0 || marks.length > 0 || !sameRect(crop, whole(photo));

/** `area` as large as it fits in the screen, in its middle, `margin` away from its edges. */
export function fit(area: Rect, screen: Size, margin: number): View {
  const scale = Math.min((screen.width - margin * 2) / area.width, (screen.height - margin * 2) / area.height);
  return {
    scale,
    x: (screen.width - area.width * scale) / 2 - area.x * scale,
    y: (screen.height - area.height * scale) / 2 - area.y * scale,
  };
}

export const toPhoto = ({ x, y }: Point, view: View): Point => ({ x: (x - view.x) / view.scale, y: (y - view.y) / view.scale });
export const toScreen = ({ x, y }: Point, view: View): Point => ({ x: x * view.scale + view.x, y: y * view.scale + view.y });

/** The view two fingers ask for: what was under their middle stays there, as much larger as they moved apart. */
export function pinch(start: View, from: [Point, Point], to: [Point, Point], least: number, most: number): View {
  const apart = ([a, b]: [Point, Point]) => Math.hypot(a.x - b.x, a.y - b.y) || 1;
  const middle = ([a, b]: [Point, Point]): Point => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
  const scale = Math.min(most, Math.max(least, start.scale * (apart(to) / apart(from))));
  const held = toPhoto(middle(from), start);
  const at = middle(to);
  return { scale, x: at.x - held.x * scale, y: at.y - held.y * scale };
}

// --- The crop ---

export type Handle = 'nw' | 'n' | 'ne' | 'e' | 'se' | 's' | 'sw' | 'w' | 'move';

/** What a finger at `at` takes of the crop on screen: a corner first, then an edge, then all of it; null outside. */
export function handleAt(crop: Rect, at: Point, reach: number): Handle | null {
  const right = crop.x + crop.width;
  const bottom = crop.y + crop.height;
  const near = (a: number, b: number) => Math.abs(a - b) <= reach;
  const [left, top] = [near(at.x, crop.x), near(at.y, crop.y)];
  // A small crop has both edges in reach: the nearer one.
  const isRight = near(at.x, right) && (!left || Math.abs(at.x - right) < Math.abs(at.x - crop.x));
  const isBottom = near(at.y, bottom) && (!top || Math.abs(at.y - bottom) < Math.abs(at.y - crop.y));
  const along = at.x >= crop.x - reach && at.x <= right + reach && at.y >= crop.y - reach && at.y <= bottom + reach;
  if (!along) return null;
  const side = isRight ? 'e' : left ? 'w' : '';
  const level = isBottom ? 's' : top ? 'n' : '';
  if (side || level) return `${level}${side}` as Handle;
  return 'move';
}

/** `crop` after a handle moved by `by`: inside the photo, and never smaller than `least`. */
export function dragCrop(crop: Rect, handle: Handle, by: Point, photo: Size, least: number): Rect {
  const clamp = (value: number, low: number, high: number) => Math.min(Math.max(value, low), Math.max(low, high));
  if (handle === 'move') {
    return { ...crop, x: clamp(crop.x + by.x, 0, photo.width - crop.width), y: clamp(crop.y + by.y, 0, photo.height - crop.height) };
  }
  let [left, top, right, bottom] = [crop.x, crop.y, crop.x + crop.width, crop.y + crop.height];
  const [w, h] = [Math.min(least, photo.width), Math.min(least, photo.height)];
  if (handle.includes('w')) left = clamp(left + by.x, 0, right - w);
  if (handle.includes('e')) right = clamp(right + by.x, left + w, photo.width);
  if (handle.includes('n')) top = clamp(top + by.y, 0, bottom - h);
  if (handle.includes('s')) bottom = clamp(bottom + by.y, top + h, photo.height);
  return { x: left, y: top, width: right - left, height: bottom - top };
}

/** The crop in whole pixels, as it is saved. */
export function wholePixels({ x, y, width, height }: Rect, photo: Size): Rect {
  const left = Math.max(0, Math.round(x));
  const top = Math.max(0, Math.round(y));
  return { x: left, y: top, width: Math.max(1, Math.min(Math.round(width), photo.width - left)), height: Math.max(1, Math.min(Math.round(height), photo.height - top)) };
}

// --- The shapes ---

/** The box between two corners, whichever was first. */
export const between = (a: Point, b: Point): Rect => ({ x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), width: Math.abs(a.x - b.x), height: Math.abs(a.y - b.y) });

/** The head of an arrow: its tip, its two barbs, and where the shaft ends under it. */
export function arrowHead(from: Point, to: Point, width: number): { tip: Point; barbs: [Point, Point]; neck: Point } {
  const length = Math.hypot(to.x - from.x, to.y - from.y);
  const angle = Math.atan2(to.y - from.y, to.x - from.x);
  // In proportion to the line, and never longer than half a short arrow.
  const size = Math.min(width * 4.5, Math.max(width * 2, length / 2));
  const spread = Math.PI / 7;
  const barb = (turn: number): Point => ({ x: to.x - size * Math.cos(angle + turn), y: to.y - size * Math.sin(angle + turn) });
  const neck = size * Math.cos(spread) * 0.85;
  return { tip: to, barbs: [barb(spread), barb(-spread)], neck: { x: to.x - neck * Math.cos(angle), y: to.y - neck * Math.sin(angle) } };
}

/** Whether a mark is worth keeping: a shape with no size is a tap, not a shape; a stroke may be a dot. */
export function isDrawn({ shape, points, width }: Mark): boolean {
  if (shape === 'pen') return points.length > 0;
  const [a, b] = [points[0], points.at(-1)];
  return !!a && !!b && Math.hypot(a.x - b.x, a.y - b.y) > width;
}

// --- Undo ---

export type History = { past: Edits[]; now: Edits; future: Edits[] };

export const startHistory = (photo: Size): History => ({ past: [], now: { turns: 0, crop: whole(photo), marks: [] }, future: [] });
export const did = ({ past, now }: History, next: Edits): History => ({ past: [...past, now], now: next, future: [] });
export const undone = (history: History): History => {
  const before = history.past.at(-1);
  return before ? { past: history.past.slice(0, -1), now: before, future: [history.now, ...history.future] } : history;
};
export const redone = (history: History): History => {
  const [after, ...future] = history.future;
  return after ? { past: [...history.past, history.now], now: after, future } : history;
};
