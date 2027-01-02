// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The sums of a picture that zooms. A zoom is the picture's scale and how far its middle is from the middle of the box
// it is shown in; points are measured from there too. All are worklets, as the gestures call them on the UI thread: a
// worklet takes what it calls as it is made, so what is called stands above its caller.

export type Point = { x: number; y: number };
export type Size = { width: number; height: number };
export type Zoom = Point & { scale: number };

/** The whole picture. */
export const FIT: Zoom = { scale: 1, x: 0, y: 0 };
const MAX_SCALE = 6;
const TAP_SCALE = 2.5;

/** A point measured from the top left of `box`, measured from its middle. */
export function fromMiddle(point: Point, box: Size): Point {
  'worklet';
  return { x: point.x - box.width / 2, y: point.y - box.height / 2 };
}

/** One axis of the picture: in the middle while it is smaller than the box, no gap at an edge once it is larger. */
function inSight(offset: number, shown: number, room: number): number {
  'worklet';
  const spare = (shown - room) / 2;
  return spare > 0 ? Math.min(Math.max(offset, -spare), spare) : 0;
}

/**
 * `zoom`, moved as little as it takes for the picture never to be out of sight. The picture is `ratio` times as wide as
 * tall, and fitted at scale 1 in `box` less `margin` on each side; while its shape is not known (0) it is taken to fill
 * that room.
 */
export function kept(zoom: Zoom, box: Size, ratio: number, margin?: Point): Zoom {
  'worklet';
  const room = { width: box.width - 2 * (margin?.x ?? 0), height: box.height - 2 * (margin?.y ?? 0) };
  const width = ratio ? Math.min(room.width, room.height * ratio) : room.width;
  const height = ratio ? width / ratio : room.height;
  return { scale: zoom.scale, x: inSight(zoom.x, width * zoom.scale, box.width), y: inSight(zoom.y, height * zoom.scale, box.height) };
}

/** `zoom` taken to `scale`, no smaller than the whole picture: what was under `from` comes under `to`. */
export function scaled(zoom: Zoom, scale: number, from: Point, to: Point): Zoom {
  'worklet';
  const next = Math.min(Math.max(scale, 1), MAX_SCALE);
  const by = next / zoom.scale;
  return { scale: next, x: to.x - (from.x - zoom.x) * by, y: to.y - (from.y - zoom.y) * by };
}

/** A double tap at `at`: in on that point, or back to the whole picture. */
export function tapped(zoom: Zoom, at: Point): Zoom {
  'worklet';
  return zoom.scale > 1 ? FIT : scaled(FIT, TAP_SCALE, at, at);
}
