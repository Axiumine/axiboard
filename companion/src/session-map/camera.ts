// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Where the map is looked at from: a point of the map is on the screen at `point * zoom + (x, y)`.

export type Camera = { x: number; y: number; zoom: number };
export type Size = { width: number; height: number };
export type Box = { x: number; y: number; width: number; height: number };
export type Point = { x: number; y: number };

export const MIN_ZOOM = 0.25;
export const MAX_ZOOM = 1.8;
const EDGE = 24;
/** What "fit" does not go below: smaller than this no word can be read. */
const MIN_FIT = 0.4;

export const START: Camera = { x: EDGE, y: EDGE, zoom: 1 };

const clamp = (zoom: number) => Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, zoom));

export const panBy = ({ x, y, zoom }: Camera, dx: number, dy: number): Camera => ({ x: x + dx, y: y + dy, zoom });

/** Closer or farther by `factor`, with what is under `point` staying there. */
export function zoomAt(camera: Camera, factor: number, point: Point): Camera {
  const zoom = clamp(camera.zoom * factor);
  const k = zoom / camera.zoom;
  return { zoom, x: point.x - (point.x - camera.x) * k, y: point.y - (point.y - camera.y) * k };
}

export const middleOf = ({ width, height }: Size): Point => ({ x: width / 2, y: height / 2 });

/** The whole map on the screen, from its top left; never larger than it is. */
export function fit(map: Size, view: Size): Camera {
  if (!map.width || !map.height || !view.width || !view.height) return START;
  const zoom = Math.max(MIN_FIT, Math.min(1, (view.width - 2 * EDGE) / map.width, (view.height - 2 * EDGE) / map.height));
  return { zoom, x: Math.max(EDGE, (view.width - map.width * zoom) / 2), y: EDGE };
}

/** Whether a box of the map is on the screen or within half a screen of it. */
export function isInSight(camera: Camera, view: Size, box: Box): boolean {
  const { x, y, zoom } = camera;
  const left = box.x * zoom + x;
  const top = box.y * zoom + y;
  const [spareX, spareY] = [view.width / 2, view.height / 2];
  return left + box.width * zoom >= -spareX && left <= view.width + spareX && top + box.height * zoom >= -spareY && top <= view.height + spareY;
}

/** The least move along one side that brings the piece inside. */
function inside(shift: number, from: number, length: number, room: number): number {
  if (from + shift < EDGE) return EDGE - from;
  return from + shift + length > room - EDGE ? Math.max(EDGE - from, room - EDGE - length - from) : shift;
}

export function reveal(camera: Camera, view: Size, box: Box): Camera {
  const { x, y, zoom } = camera;
  return { zoom, x: inside(x, box.x * zoom, box.width * zoom, view.width), y: inside(y, box.y * zoom, box.height * zoom, view.height) };
}

/** Whether `next` is far enough from `drawn` for the cards to mount to be worked out again. */
export const isFar = (drawn: Camera, next: Camera): boolean => Math.abs(next.x - drawn.x) > 120 || Math.abs(next.y - drawn.y) > 120 || Math.abs(next.zoom / drawn.zoom - 1) > 0.1;
