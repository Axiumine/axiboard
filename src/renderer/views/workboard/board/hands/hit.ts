// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// hit.ts — what is under a point of the board, found from where things are and not from the DOM: the elements first, the
// topmost of them, then the connectors, then the frames, which are taken by their title or their edge.
import { isIn } from '../../../../../../shared/src/workboard/geometry';
import type { BoardElement, Box, ElementWith, Point } from '../../../../../../shared/src/workboard/types';
import { wirePath, type WirePath } from '../../../../../../shared/src/workboard/wires';
import type { Kit } from '../kit';

export interface Hit {
  element: BoardElement;
  /** On the ground of a frame: a drag there draws a marquee. */
  isGround: boolean;
}

const REACH = 7;
const TITLE = 26;

function curvePoints(points: readonly Point[]): Point[] {
  return Array.from({ length: 25 }, (_, step) => {
    const t = step / 24;
    const weights = [(1 - t) ** 3, 3 * (1 - t) ** 2 * t, 3 * (1 - t) * t ** 2, t ** 3];
    const along = (axis: 0 | 1): number => points.reduce((sum, point, index) => sum + point[axis] * (weights[index] ?? 0), 0);
    return [along(0), along(1)];
  });
}

function distanceTo([px, py]: Point, [ax, ay]: Point, [bx, by]: Point): number {
  const dx = bx - ax;
  const dy = by - ay;
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / Math.max(1e-6, dx * dx + dy * dy)));
  return Math.hypot(px - ax - dx * t, py - ay - dy * t);
}

function isOnWay({ kind, points }: WirePath, at: Point, reach: number): boolean {
  const way = kind === 'curve' ? curvePoints(points) : points;
  return way.slice(1).some((point, index) => distanceTo(at, way[index] ?? point, point) <= reach);
}

function isOnWire(kit: Kit, wire: ElementWith<'connector'>, at: Point): boolean {
  const path = wirePath(wire.props, kit.engine.nodes.boxOf);
  return path !== null && isOnWay(path, at, REACH / kit.engine.view.z);
}

function frameHit(kit: Kit, frame: BoardElement, at: Point): Hit | null {
  const [x, y, w, h] = frame.box;
  const reach = REACH / kit.engine.view.z;
  if (isIn([x, y - TITLE, Math.min(w, 240), TITLE], at)) return { element: frame, isGround: false };
  const inner: Box = [x + reach, y + reach, w - reach * 2, h - reach * 2];
  if (!isIn([x - reach, y - reach, w + reach * 2, h + reach * 2], at)) return null;
  return { element: frame, isGround: isIn(inner, at) && !kit.ui.getState().selection.has(frame.id) };
}

const isSolid = (element: BoardElement, at: Point): boolean => element.kind !== 'connector' && element.kind !== 'frame' && element.kind !== 'group' && isIn(element.box, at);

export function hitTest(kit: Kit, at: Point): Hit | null {
  const reach = REACH / kit.engine.view.z;
  const near = kit.store.doc
    .query([at[0] - reach, at[1] - reach, reach * 2, reach * 2 + TITLE])
    .filter(({ hidden, layer }) => !hidden && layer !== 'bg')
    .sort((a, b) => kit.store.doc.rank(b.id) - kit.store.doc.rank(a.id));
  const over = near.find((element) => isSolid(element, at)) ?? near.find((element) => element.kind === 'connector' && isOnWire(kit, element, at));
  if (over) return { element: over, isGround: false };
  const frames = near.filter(({ kind }) => kind === 'frame').flatMap((frame) => frameHit(kit, frame, at) ?? []);
  return frames.find(({ isGround }) => !isGround) ?? frames[0] ?? null;
}
