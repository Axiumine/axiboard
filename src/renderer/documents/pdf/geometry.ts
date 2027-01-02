// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Between the screen and a page. The engine speaks in the page's own points, from its top left corner and before its
// rotation; the page is turned as a whole with CSS.
export interface Point {
  x: number;
  y: number;
}
export interface Box extends Point {
  width: number;
  height: number;
}
export interface Size {
  width: number;
  height: number;
}

const turned = (rotation: number): boolean => rotation === 90 || rotation === 270;

/** The size of a page as it is seen. */
export const seenSize = ({ width, height }: Size, rotation: number): Size => (turned(rotation) ? { width: height, height: width } : { width, height });

/** The place on the page of a point of the screen, `frame` being where the turned page is. */
export function pagePoint(client: Point, frame: { left: number; top: number }, page: { size: Size; rotation: number; scale: number }): Point {
  const x = (client.x - frame.left) / page.scale;
  const y = (client.y - frame.top) / page.scale;
  const { width, height } = page.size;
  if (page.rotation === 90) return { x: y, y: height - x };
  if (page.rotation === 180) return { x: width - x, y: height - y };
  if (page.rotation === 270) return { x: width - y, y: x };
  return { x, y };
}

/** The styles of a box of the page, as percentages of it. */
export function percent(box: Box, size: Size): { left: string; top: string; width: string; height: string } {
  const of = (value: number, whole: number): string => `${(value / whole) * 100}%`;
  return { left: of(box.x, size.width), top: of(box.y, size.height), width: of(box.width, size.width), height: of(box.height, size.height) };
}
