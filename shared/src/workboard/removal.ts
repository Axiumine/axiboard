// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// removal.ts — what taking elements away does to the others: a group goes with what is in it, a frame leaves its contents
// where they are, and a connector that loses its element stays, with its end where it was.
//
// Shared with the phone app (@axiboard/shared): no DOM, no Node.
import type { BoardOp, Patch } from './ops';
import type { BoardElement, Box, ElementWith, End } from './types';
import { wireEnds } from './wires';

const isWire = (element: BoardElement): element is ElementWith<'connector'> => element.kind === 'connector';

/** The ids with those of what is in them, groups in groups too. */
function withMembers(elements: readonly BoardElement[], ids: readonly string[]): Set<string> {
  const all = new Set(ids);
  // A group may come after what is in it: again until nothing more is found.
  for (let size = -1; size !== all.size;) {
    size = all.size;
    for (const { id, parent } of elements) if (parent !== undefined && all.has(parent)) all.add(id);
  }
  return all;
}

const isOnOne = (end: End, gone: ReadonlySet<string>): boolean => 'el' in end && gone.has(end.el);

/** The ends of a wire that stay where they were, as what they were on goes away. */
function loosened(wire: ElementWith<'connector'>, gone: ReadonlySet<string>, boxOf: (id: string) => Box | undefined): Patch | null {
  const { from, to } = wire.props;
  const isFrom = isOnOne(from, gone);
  const isTo = isOnOne(to, gone);
  const ends = isFrom || isTo ? wireEnds(wire.props, boxOf) : null;
  if (!ends) return null;
  return { props: { ...(isFrom && { from: { at: ends.from.point } }), ...(isTo && { to: { at: ends.to.point } }) } };
}

/** The changes that take elements away from a board that has these. */
function removalOps(elements: readonly BoardElement[], ids: readonly string[]): BoardOp[] {
  const gone = withMembers(elements, ids);
  const boxes = new Map(elements.map(({ id, box }) => [id, box]));
  const kept = elements.filter(({ id }) => !gone.has(id));
  const loose = kept.filter(isWire).flatMap((wire): BoardOp[] => {
    const set = loosened(wire, gone, (id) => boxes.get(id));
    return set ? [{ op: 'patch', id: wire.id, set }] : [];
  });
  const freed = kept.filter(({ frame }) => frame !== undefined && gone.has(frame)).map(({ id }): BoardOp => ({ op: 'patch', id, set: { frame: null } }));
  const removed = elements.filter(({ id }) => gone.has(id)).map(({ id, ver }): BoardOp => ({ op: 'delete', id, ver }));
  return [...loose, ...freed, ...removed];
}

export { isWire, removalOps, withMembers };
