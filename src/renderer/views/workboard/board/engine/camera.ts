// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// camera.ts — the math of the view: where the board is on the screen and how large.
import type { Box, Point } from '../../../../../../shared/src/workboard/types';

/** `x` and `y`: where the origin of the board is on the screen; `z`: the zoom. */
export interface View {
  x: number;
  y: number;
  z: number;
}
export interface Size {
  width: number;
  height: number;
}
/** Room that a fit leaves free, in pixels of the screen. */
export interface Margins {
  margin?: number;
  top?: number;
  bottom?: number;
  most?: number;
}

const LEAST_ZOOM = 0.1;
const MOST_ZOOM = 4;
export const clampZoom = (z: number): number => Math.min(MOST_ZOOM, Math.max(LEAST_ZOOM, z));

export const toWorld = ({ x, y, z }: View, [px, py]: Point): Point => [(px - x) / z, (py - y) / z];
export const toScreen = ({ x, y, z }: View, [bx, by, w, h]: Box): Box => [bx * z + x, by * z + y, w * z, h * z];
export const seen = (view: View, { width, height }: Size): Box => [...toWorld(view, [0, 0]), width / view.z, height / view.z];

/** The view at a zoom that keeps the same point of the board under a point of the screen. */
export function zoomedAt(view: View, zoom: number, [px, py]: Point): View {
  const z = clampZoom(zoom);
  const k = z / view.z;
  return { x: px - (px - view.x) * k, y: py - (py - view.y) * k, z };
}

/** The view that shows a box in the middle, as large as it fits. */
export function fitted([bx, by, w, h]: Box, { width, height }: Size, { margin = 48, top = 0, bottom = 0, most = 1 }: Margins = {}): View {
  const tall = height - top - bottom;
  const z = clampZoom(Math.min(most, (width - margin * 2) / Math.max(1, w), (tall - margin * 2) / Math.max(1, h)));
  return { z, x: (width - w * z) / 2 - bx * z, y: top + (tall - h * z) / 2 - by * z };
}
