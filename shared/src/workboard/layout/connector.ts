// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// connector.ts — a connector made by who has no hand to draw it: between two elements, with an arrow at its end, and the box
// around the way it takes.
//
// Shared with the phone app (@axiboard/shared): no DOM, no Node.
import { aroundPoints, crosses, grown, roundedBox } from '../geometry';
import type { Box, ElementOf, PropsOf, Side } from '../types';
import { wirePath, type BoxOf } from '../wires';

type Wire = PropsOf['connector'];

/** The box around a connector; null when one of its ends is on nothing. */
function wireBox(wire: Wire, boxOf: BoxOf): Box | null {
  const path = wirePath(wire, boxOf);
  const box = path && aroundPoints(path.points);
  return box ? roundedBox(box) : null;
}

/** The sides a wire may leave from and arrive at, the plainest first. */
const WAYS: readonly (readonly [Side, Side])[] = [
  ['s', 's'],
  ['n', 'n'],
  ['e', 'e'],
  ['w', 'w'],
  ['e', 'n'],
  ['e', 's'],
  ['w', 'n'],
  ['w', 's'],
  ['s', 'e'],
  ['s', 'w'],
  ['n', 'e'],
  ['n', 'w'],
  ['s', 'n'],
  ['n', 's'],
];

/** How many of the boxes a wire passes through; what it joins counts too, once inside its border. */
function hits(wire: Wire, boxOf: BoxOf, others: readonly Box[]): number {
  const points = wirePath(wire, boxOf)?.points ?? [];
  const legs = points.slice(1).map((to, index) => [points[index] ?? to, to] as const);
  return others.filter((box) => legs.some(([from, to]) => crosses(grown(box, -2), from, to))).length;
}

/**
 * The wire with the sides that take it through as few of the boxes as can be. One whose sides were chosen, or that passes
 * through none as it is, stays as it is.
 */
function clearWire(wire: Wire, boxOf: BoxOf, others: readonly Box[]): Wire {
  const { from, to } = wire;
  if (!('el' in from) || !('el' in to) || from.anchor !== 'auto' || to.anchor !== 'auto' || others.length === 0) return wire;
  let best = { wire, hits: hits(wire, boxOf, others) };
  for (const [leaves, arrives] of WAYS) {
    if (best.hits === 0) break;
    const other: Wire = { ...wire, from: { el: from.el, anchor: leaves }, to: { el: to.el, anchor: arrives } };
    const count = hits(other, boxOf, others);
    if (count < best.hits) best = { wire: other, hits: count };
  }
  return best.wire;
}

interface Link {
  id: string;
  z: string;
  from: string;
  to: string;
  label?: string | undefined;
  route?: Wire['route'] | undefined;
  color?: string | undefined;
}

function newConnector({ id, z, from, to, label, route = 'elbow', color = 'gray' }: Link, boxOf: BoxOf): ElementOf<'connector'> {
  const props: Wire = {
    from: { el: from, anchor: 'auto' },
    to: { el: to, anchor: 'auto' },
    route,
    start: 'none',
    end: 'arrow',
    line: { color, width: 1.5 },
    ...(label && { label: { text: label, at: 0.5 } }),
  };
  return { id, kind: 'connector', box: wireBox(props, boxOf) ?? [0, 0, 0, 0], z, props };
}

export type { Link };
export { clearWire, newConnector, wireBox };
