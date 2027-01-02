// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// wires.ts — the way a connector goes from one end to the other: straight, with right angles, or curved. An end on an element
// follows it, and one that may choose its side takes the one that looks at the other end.
//
// Shared with the phone app (@axiboard/shared): no DOM, no Node.
import { centerOf } from './geometry';
import type { Box, End, Point, PropsOf, Side } from './types';

type Wire = PropsOf['connector'];
type BoxOf = (id: string) => Box | undefined;
/** Where a wire ends, and the side it leaves from. */
interface WireEnd {
  point: Point;
  side: Side;
}
/** The corners it passes through; the two in the middle of a curve are its handles. */
interface WirePath {
  kind: 'line' | 'curve';
  points: readonly Point[];
}

const OUT: Readonly<Record<Side, Point>> = { n: [0, -1], e: [1, 0], s: [0, 1], w: [-1, 0] };
/** How far it goes straight out of a side before it turns. */
const STUB = 20;

/** The side of `box` that looks at a point. */
function sideTowards(box: Box, [px, py]: Point): Side {
  const [cx, cy] = centerOf(box);
  const across = (px - cx) / Math.max(1, box[2]);
  const down = (py - cy) / Math.max(1, box[3]);
  if (Math.abs(across) >= Math.abs(down)) return across >= 0 ? 'e' : 'w';
  return down >= 0 ? 's' : 'n';
}

const AT: Readonly<Record<Side, Point>> = { n: [0.5, 0], e: [1, 0.5], s: [0.5, 1], w: [0, 0.5] };
const spotOf = ([x, y, w, h]: Box, [across, down]: Point): Point => [x + w * across, y + h * down];

/** The side a place of the border is nearest to. */
function sideOfSpot([across, down]: Point): Side {
  const far: readonly (readonly [Side, number])[] = [
    ['w', across],
    ['e', 1 - across],
    ['n', down],
    ['s', 1 - down],
  ];
  return far.reduce((near, one) => (one[1] < near[1] ? one : near))[0];
}

const boxOfEnd = (end: End, boxOf: BoxOf): Box | null => ('el' in end ? (boxOf(end.el) ?? null) : [...end.at, 0, 0]);

function endOf(end: End, box: Box, other: Point): WireEnd {
  if (!('el' in end)) return { point: end.at, side: sideTowards([...end.at, 1, 1], other) };
  const { anchor } = end;
  if (typeof anchor !== 'string') return { point: spotOf(box, anchor), side: sideOfSpot(anchor) };
  const side = anchor === 'auto' ? sideTowards(box, other) : anchor;
  return { point: spotOf(box, AT[side]), side };
}

/** Both ends of a wire, or null when one is on an element that is not there. */
function wireEnds({ from, to }: Pick<Wire, 'from' | 'to'>, boxOf: BoxOf): { from: WireEnd; to: WireEnd } | null {
  const a = boxOfEnd(from, boxOf);
  const b = boxOfEnd(to, boxOf);
  return a && b ? { from: endOf(from, a, centerOf(b)), to: endOf(to, b, centerOf(a)) } : null;
}

const stepped = ({ point, side }: WireEnd, by: number): Point => [point[0] + OUT[side][0] * by, point[1] + OUT[side][1] * by];
const isLevel = (side: Side): boolean => side === 'e' || side === 'w';
const flipped = ([x, y]: Point): Point => [y, x];
const TURNED: Readonly<Record<Side, Side>> = { n: 'w', w: 'n', s: 'e', e: 's' };
const turnedEnd = ({ point, side }: WireEnd): WireEnd => ({ point: flipped(point), side: TURNED[side] });

/**
 * How far across a wire between two level ends turns: past the further one when both leave the same way, halfway when they
 * look at each other, and nowhere (null) when they turn their backs, as it then has to go around.
 */
function turnAt(isSameSide: boolean, [a, b]: Point, goesOn: number): number | null {
  if (isSameSide) return goesOn > 0 ? Math.max(a, b) : Math.min(a, b);
  return (b - a) * goesOn >= 0 ? (a + b) / 2 : null;
}

/** The corners between two ends, the first of which leaves to the right or to the left. */
function levelCorners(from: WireEnd, to: WireEnd, bend: number): Point[] {
  const a = stepped(from, STUB);
  const b = stepped(to, STUB);
  const goesOn = OUT[from.side][0];
  if (isLevel(to.side)) {
    const x = turnAt(from.side === to.side, [a[0], b[0]], goesOn);
    if (x !== null) {
      return [
        [x + bend, from.point[1]],
        [x + bend, to.point[1]],
      ];
    }
    const y = (from.point[1] + to.point[1]) / 2 + bend;
    return [a, [a[0], y], [b[0], y], b];
  }
  const isPast = (to.point[0] - from.point[0]) * goesOn > STUB && (from.point[1] - to.point[1]) * OUT[to.side][1] > STUB;
  return isPast ? [[to.point[0], from.point[1]]] : [a, [a[0], b[1]], b];
}

function corners(from: WireEnd, to: WireEnd, bend: number): Point[] {
  return isLevel(from.side) ? levelCorners(from, to, bend) : levelCorners(turnedEnd(from), turnedEnd(to), bend).map(flipped);
}

/** The way a wire goes, or null when one of its ends is nowhere. */
function wirePath(wire: Pick<Wire, 'from' | 'to' | 'route' | 'bend'>, boxOf: BoxOf): WirePath | null {
  const ends = wireEnds(wire, boxOf);
  if (!ends) return null;
  const { from, to } = ends;
  if (wire.route === 'straight') return { kind: 'line', points: [from.point, to.point] };
  if (wire.route === 'elbow') return { kind: 'line', points: [from.point, ...corners(from, to, wire.bend?.[0] ?? 0), to.point] };
  const reach = Math.max(STUB * 1.5, Math.hypot(to.point[0] - from.point[0], to.point[1] - from.point[1]) * 0.4);
  return { kind: 'curve', points: [from.point, stepped(from, reach), stepped(to, reach), to.point] };
}

const text = ([x, y]: Point): string => `${Math.round(x * 10) / 10} ${Math.round(y * 10) / 10}`;
/** The `d` of the path that draws it. */
function wireText({ kind, points }: WirePath): string {
  const [first, ...rest] = points.map(text);
  return kind === 'curve' ? `M${first ?? ''}C${rest.join(' ')}` : `M${first ?? ''}L${rest.join('L')}`;
}

function onCurve(points: readonly Point[], t: number): Point {
  const weights = [(1 - t) ** 3, 3 * (1 - t) ** 2 * t, 3 * (1 - t) * t ** 2, t ** 3];
  const along = (axis: 0 | 1): number => points.reduce((sum, point, index) => sum + point[axis] * (weights[index] ?? 0), 0);
  return [along(0), along(1)];
}

/** The point at a part of the way, 0 to 1: where the label goes. */
function pointAlong({ kind, points }: WirePath, t: number): Point {
  if (kind === 'curve') return onCurve(points, t);
  const legs = points.slice(1).map((point, index) => ({ from: points[index] ?? point, to: point }));
  const lengths = legs.map(({ from, to }) => Math.hypot(to[0] - from[0], to[1] - from[1]));
  let left = lengths.reduce((sum, length) => sum + length, 0) * t;
  for (const [index, { from, to }] of legs.entries()) {
    const length = lengths[index] ?? 0;
    if (left <= length && length > 0) return [from[0] + ((to[0] - from[0]) * left) / length, from[1] + ((to[1] - from[1]) * left) / length];
    left -= length;
  }
  return points.at(-1) ?? [0, 0];
}

export type { BoxOf, WireEnd, WirePath };
export { pointAlong, sideTowards, wireEnds, wirePath, wireText };
