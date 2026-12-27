// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Areas of the screen: what two of them share, and what is left of one without
// others. An area that is none, because a sum went wrong or a window has none,
// is never taken for one that touches nothing.

import type { Area } from './coordinates';

/** Whether there is anything of it, and it is known where. */
export const isRoom = ({ x, y, width, height }: Area): boolean => [x, y, width, height].every(Number.isFinite) && width > 0 && height > 0;

/** The part two areas share; null when they do not touch. */
export function common(a: Area, b: Area): Area | null {
  const [x, y] = [Math.max(a.x, b.x), Math.max(a.y, b.y)];
  const [width, height] = [Math.min(a.x + a.width, b.x + b.width) - x, Math.min(a.y + a.height, b.y + b.height) - y];
  return width > 0 && height > 0 ? { x, y, width, height } : null;
}

/** Whether something in this area could be on that one. */
export const touches = (area: Area, other: Area): boolean => !isRoom(area) || common(area, other) !== null;

export function holds(outer: Area, inner: Area): boolean {
  const inside = common(outer, inner);
  return inside !== null && inside.width === inner.width && inside.height === inner.height;
}

/** What is left around the part they share: above it, below it, and on its two sides. */
function around(area: Area, hole: Area): Area[] {
  const shared = common(area, hole);
  if (!shared) return [area];
  const [right, bottom] = [shared.x + shared.width, shared.y + shared.height];
  return [
    { ...area, height: shared.y - area.y },
    { ...area, y: bottom, height: area.y + area.height - bottom },
    { ...shared, x: area.x, width: shared.x - area.x },
    { ...shared, x: right, width: area.x + area.width - right },
  ].filter(isRoom);
}

/** An area without some others, in parts that do not touch. */
export const without = (area: Area, holes: readonly Area[]): Area[] => holes.reduce<Area[]>((left, hole) => left.flatMap((part) => around(part, hole)), [area]);
