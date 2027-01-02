// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// edit.ts — what is done to the chosen elements, each as one step: delete, copy beside, group, lock, order, line up, nudge.
import { align, distribute, layer, type Alignment, type Axis, type Depth } from '../../../../../../shared/src/workboard/arrange';
import { bare, copies } from '../../../../../../shared/src/workboard/copying';
import { around, grown, listed, roundedBox } from '../../../../../../shared/src/workboard/geometry';
import { LIMITS } from '../../../../../../shared/src/workboard/limits';
import { movingWith, reframed, unitOf } from '../../../../../../shared/src/workboard/members';
import type { BoardOp } from '../../../../../../shared/src/workboard/ops';
import { between } from '../../../../../../shared/src/workboard/order';
import { isWire, removalOps, withMembers } from '../../../../../../shared/src/workboard/removal';
import type { BoardElement, Box, ElementWith, End } from '../../../../../../shared/src/workboard/types';
import type { Kit } from '../kit';
import { newId } from '../model/ids';
import { chosen, clearSelection, select, tell } from '../session/select';
import { add, element, topOrder } from './make';

const chosenIds = (kit: Kit): string[] => [...kit.ui.getState().selection];

/** The connectors that end on one of the ids. */
export const attached = (kit: Kit, ids: readonly string[]): string[] => [...new Set(ids.flatMap((id) => [...kit.store.doc.wiresOf(id)]))];

export function remove(kit: Kit, { wires = false }: { wires?: boolean } = {}): void {
  const ids = chosenIds(kit).filter((id) => !kit.store.doc.get(id)?.lock);
  if (ids.length === 0) return;
  const all = wires ? [...ids, ...attached(kit, ids)] : ids;
  const ops = removalOps(kit.store.doc.all(), all);
  const count = ops.filter((op) => op.op === 'delete').length;
  kit.store.commit(ops);
  clearSelection(kit);
  tell(kit, count === 1 ? 'Deleted. It stays in Recently deleted for 30 days.' : `${count} elements deleted.`);
}

/** The chosen elements with the members of their groups and what their frames hold. */
export const withContents = (kit: Kit): BoardElement[] => {
  const all = movingWith(kit.store.doc.all(), chosenIds(kit));
  for (const id of withMembers(kit.store.doc.all(), chosenIds(kit))) all.add(id);
  return kit.store.doc.all().filter(({ id }) => all.has(id));
};

export function duplicate(kit: Kit, dx = 16, dy = dx): void {
  const from = withContents(kit);
  if (from.length === 0) return;
  const made = copies(from, (id) => kit.store.doc.get(id)?.box, { newId, dx, dy, above: topOrder(kit) });
  add(kit, made);
}

export function group(kit: Kit): void {
  const { doc } = kit.store;
  const byId = new Map(doc.all().map((one) => [one.id, one]));
  const tops = [...new Set(chosenIds(kit).map((id) => unitOf(byId, id)))].flatMap((id) => byId.get(id) ?? []).filter(({ lock }) => !lock);
  const box = around(tops.map((one) => one.box));
  if (tops.length < 2 || !box) return;
  const made = { ...element(kit, 'group', box, {}), z: between(topOrder(kit), '') };
  kit.store.commit([{ op: 'put', element: made }, ...tops.map(({ id, ver }): BoardOp => ({ op: 'patch', id, set: { parent: made.id }, ver }))]);
  select(
    kit,
    tops.map(({ id }) => id),
  );
}

export function ungroup(kit: Kit): void {
  const { doc } = kit.store;
  const byId = new Map(doc.all().map((one) => [one.id, one]));
  const groups = new Set(
    chosenIds(kit)
      .map((id) => unitOf(byId, id))
      .filter((id) => byId.get(id)?.kind === 'group'),
  );
  const freed = doc.all().filter(({ parent }) => parent !== undefined && groups.has(parent));
  kit.store.commit([...freed.map(({ id, parent, ver }): BoardOp => ({ op: 'patch', id, set: { parent: byId.get(parent ?? '')?.parent ?? null }, ver })), ...[...groups].map((id): BoardOp => ({ op: 'delete', id }))]);
}

export function setLock(kit: Kit, isLocked: boolean): void {
  kit.store.commit(chosen(kit).map(({ id }): BoardOp => ({ op: 'patch', id, set: { lock: isLocked ? true : null } })));
}

export function order(kit: Kit, depth: Depth): void {
  kit.store.commit(layer(kit.store.doc.all(), chosenIds(kit), depth));
}
export function lineUp(kit: Kit, how: Alignment): void {
  kit.store.commit(align(kit.store.doc.all(), chosenIds(kit), how));
}
export function spread(kit: Kit, axis: Axis): void {
  kit.store.commit(distribute(kit.store.doc.all(), chosenIds(kit), axis));
}

const shifted = (end: End, dx: number, dy: number): End => ('at' in end ? { at: [end.at[0] + dx, end.at[1] + dy] } : end);

/** The free ends of a connector that is moved go with it. */
export function moveWire({ id, props: { from, to }, ver }: ElementWith<'connector'>, dx: number, dy: number): BoardOp[] {
  return 'at' in from || 'at' in to ? [{ op: 'patch', id, set: { props: { from: shifted(from, dx, dy), to: shifted(to, dx, dy) } }, ver }] : [];
}

/** The changes that move the chosen elements to new boxes, with the frames that then hold them. */
export function boxOps(kit: Kit, boxes: ReadonlyMap<string, Box>): BoardOp[] {
  const next = kit.store.doc.all().map((one) => ({ ...one, box: boxes.get(one.id) ?? one.box }));
  const moved = kit.store.doc.all().flatMap(({ id, box, ver }): BoardOp[] => {
    const to = boxes.get(id);
    return to && roundedBox(to).join() !== box.join() ? [{ op: 'patch', id, set: { box: roundedBox(to) }, ver }] : [];
  });
  return [...moved, ...reframed(next, new Set(boxes.keys()))];
}

export function nudge(kit: Kit, dx: number, dy: number): void {
  const ids = movingWith(kit.store.doc.all(), chosenIds(kit));
  const moving = kit.store.doc.all().filter(({ id }) => ids.has(id));
  const boxes = new Map(moving.filter((one) => !isWire(one)).map(({ id, box: [x, y, w, h] }) => [id, [x + dx, y + dy, w, h] as Box]));
  kit.store.commit([...boxOps(kit, boxes), ...moving.filter(isWire).flatMap((wire) => moveWire(wire, dx, dy))]);
}

export function grow(kit: Kit, dw: number, dh: number): void {
  const resizable = chosen(kit).filter((one) => !one.lock && !isWire(one));
  const boxes = new Map(resizable.map(({ id, box: [x, y, w, h] }) => [id, [x, y, Math.max(LIMITS.smallest, w + dw), Math.max(LIMITS.smallest, h + dh)] as Box]));
  kit.store.commit(boxOps(kit, boxes));
}

export function frameAround(kit: Kit): void {
  const box = around(chosen(kit).flatMap(({ id }) => listed(kit.store.doc.boxOf(id))));
  if (!box) return;
  const [x, y, w, h] = grown(box, 24);
  const made = { ...element(kit, 'frame', [x, y, w, h], { title: 'Frame', fill: 'none' }), z: between('', kit.store.doc.all()[0]?.z ?? '') };
  const inside = chosen(kit).filter((one) => !isWire(one));
  kit.store.commit([{ op: 'put', element: made }, ...inside.map(({ id }): BoardOp => ({ op: 'patch', id, set: { frame: made.id } }))]);
  select(kit, [made.id]);
}

/** A connector from the first of two chosen elements to the second. */
export function join(kit: Kit): boolean {
  const [a, b, more] = chosen(kit).filter((one) => !isWire(one));
  if (!a || !b || more) return false;
  add(kit, [element(kit, 'connector', [0, 0, 0, 0], { from: { el: a.id, anchor: 'auto' }, to: { el: b.id, anchor: 'auto' }, route: 'elbow', start: 'none', end: 'arrow', line: { color: 'gray', width: 1.5 } })]);
  return true;
}

export function selectAll(kit: Kit): void {
  select(
    kit,
    kit.store.doc
      .all()
      .filter(({ hidden, layer: depth }) => !hidden && depth !== 'bg')
      .map(({ id }) => id),
  );
}

/** What of each chosen element goes to a clipboard or a file. */
export const bareChosen = (kit: Kit) => withContents(kit).map(bare);
