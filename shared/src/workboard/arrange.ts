// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// arrange.ts — lining elements up, spreading them apart and putting them before or behind the others. A group counts as one
// thing and moves whole; what is locked stays.
//
// Shared with the phone app (@axiboard/shared): no DOM, no Node.
import { around, roundedBox } from './geometry';
import { unitOf } from './members';
import type { BoardOp } from './ops';
import { byOrder, manyBetween } from './order';
import { withMembers } from './removal';
import type { BoardElement, Box } from './types';

type Alignment = 'left' | 'center' | 'right' | 'top' | 'middle' | 'bottom';
type Axis = 'x' | 'y';
type Depth = 'front' | 'forward' | 'backward' | 'back';

interface Unit {
  members: BoardElement[];
  box: Box;
}

/** The chosen as things that move whole: a group with all that is in it. */
function unitsOf(elements: readonly BoardElement[], ids: readonly string[]): Unit[] {
  const byId = new Map(elements.map((element) => [element.id, element]));
  const tops = new Set(ids.map((id) => unitOf(byId, id)));
  return [...tops].flatMap((top) => {
    const members = [...withMembers(elements, [top])].flatMap((id) => byId.get(id) ?? []).filter(({ kind, lock }) => kind !== 'connector' && kind !== 'group' && !lock);
    const box = around(members.map((member) => member.box));
    return box ? [{ members, box }] : [];
  });
}

const movedOps = ({ members }: Unit, dx: number, dy: number): BoardOp[] => (dx === 0 && dy === 0 ? [] : members.map(({ id, box: [x, y, w, h], ver }): BoardOp => ({ op: 'patch', id, set: { box: roundedBox([x + dx, y + dy, w, h]) }, ver })));

const ALIGNED: Readonly<Record<Alignment, (all: Box, one: Box) => readonly [number, number]>> = {
  left: ([x], [at]) => [x - at, 0],
  center: ([x, , w], [at, , own]) => [x + (w - own) / 2 - at, 0],
  right: ([x, , w], [at, , own]) => [x + w - own - at, 0],
  top: ([, y], [, at]) => [0, y - at],
  middle: ([, y, , h], [, at, , own]) => [0, y + (h - own) / 2 - at],
  bottom: ([, y, , h], [, at, , own]) => [0, y + h - own - at],
};

function align(elements: readonly BoardElement[], ids: readonly string[], how: Alignment): BoardOp[] {
  const units = unitsOf(elements, ids);
  const all = around(units.map(({ box }) => box));
  return all && units.length > 1 ? units.flatMap((unit) => movedOps(unit, ...ALIGNED[how](all, unit.box))) : [];
}

/** The same room between one and the next, the first and the last where they are. */
function distribute(elements: readonly BoardElement[], ids: readonly string[], axis: Axis): BoardOp[] {
  const at = axis === 'x' ? 0 : 1;
  const long = axis === 'x' ? 2 : 3;
  const units = unitsOf(elements, ids).sort((a, b) => a.box[at] - b.box[at]);
  const all = around(units.map(({ box }) => box));
  if (!all || units.length < 3) return [];
  const gap = (all[long] - units.reduce((sum, { box }) => sum + box[long], 0)) / (units.length - 1);
  let from = all[at];
  return units.flatMap((unit) => {
    const by = from - unit.box[at];
    from += unit.box[long] + gap;
    return axis === 'x' ? movedOps(unit, by, 0) : movedOps(unit, 0, by);
  });
}

/** Where the moved ones go among the others, which keep their order: how many of the others are behind them. */
function slot(sorted: readonly BoardElement[], moved: ReadonlySet<string>, depth: Depth): number {
  const others = sorted.filter(({ id }) => !moved.has(id));
  if (depth === 'front') return others.length;
  if (depth === 'back') return 0;
  const edge = depth === 'forward' ? sorted.findLastIndex(({ id }) => moved.has(id)) : sorted.findIndex(({ id }) => moved.has(id));
  const behind = sorted.slice(0, Math.max(0, edge)).filter(({ id }) => !moved.has(id)).length;
  return Math.min(others.length, Math.max(0, behind + (depth === 'forward' ? 1 : -1)));
}

function layer(elements: readonly BoardElement[], ids: readonly string[], depth: Depth): BoardOp[] {
  const moved = withMembers(elements, ids);
  const sorted = [...elements].sort(byOrder);
  const others = sorted.filter(({ id }) => !moved.has(id));
  const taken = sorted.filter(({ id, lock }) => moved.has(id) && !lock);
  const index = slot(sorted, moved, depth);
  const orders = manyBetween(others[index - 1]?.z ?? '', others[index]?.z ?? '', taken.length);
  return taken.flatMap(({ id, z, ver }, i): BoardOp[] => {
    const next = orders[i];
    return next === undefined || next === z ? [] : [{ op: 'patch', id, set: { z: next }, ver }];
  });
}

export type { Alignment, Axis, Depth };
export { align, distribute, layer };
