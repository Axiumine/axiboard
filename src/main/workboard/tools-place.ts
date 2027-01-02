// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Where an agent's things go: where it said, or the first free place near the last one, inside a frame when it named one.
// With it, what follows a move: the contents of a frame or a group, the frame one is now in, and the connectors.
import { around, centerOf, grown, isIn, moved, roundedBox, touches } from '../../../shared/src/workboard/geometry';
import { clearWire, wireBox } from '../../../shared/src/workboard/layout/connector';
import { between, byOrder } from '../../../shared/src/workboard/order';
import { GAP, beside, freeBox } from '../../../shared/src/workboard/placement';
import { isWire, withMembers } from '../../../shared/src/workboard/removal';
import { same } from '../../../shared/src/workboard/same';
import type { BoardElement, Box, Point, Side } from '../../../shared/src/workboard/types';
import { oneOf, only, point, record, type Args } from './tools-args';
import type { Draft } from './tools-draft';

const STEP = 40;
/** What a frame leaves above its contents for its title. */
const TITLE = 56;
/** How far a row of new things goes before the next one begins. */
const ROW = 1200;
const SIDES: Readonly<Record<string, Side>> = { right: 'e', left: 'w', top: 'n', bottom: 's' };

/** What takes room: not a connector, which only passes, nor a group, which is what is in it. */
const takesRoom = ({ kind }: BoardElement): boolean => kind !== 'connector' && kind !== 'group';

/** An order in front of everything. */
export function topOrder(draft: Draft): string {
  return between(draft.live().sort(byOrder).at(-1)?.z ?? '', '');
}

/** An order behind everything. */
export function bottomOrder(draft: Draft): string {
  return between('', draft.live().sort(byOrder)[0]?.z ?? '');
}

/** Behind the two it joins and everything else that is on a frame, and in front of the frames. */
export function wireOrder(draft: Draft, ends: readonly BoardElement[]): string {
  const lowest = ends.toSorted(byOrder)[0]?.z ?? '';
  const live = draft.live().sort(byOrder);
  const under = live.filter(({ kind, z }) => kind === 'frame' && z < lowest).at(-1)?.z ?? '';
  const above = live.find(({ kind, z }) => kind !== 'frame' && kind !== 'connector' && z > under)?.z ?? '';
  return between(under, above);
}

/** The smallest frame that has the middle of a box in it. */
export function frameAt(draft: Draft, box: Box): string | undefined {
  const frames = draft.live().filter((one) => one.kind === 'frame' && isIn(one.box, centerOf(box)));
  return frames.toSorted((a, b) => a.box[2] * a.box[3] - b.box[2] * b.box[3])[0]?.id;
}

/** What is in a frame or in a group, whatever is in those too. */
export function contentsOf(draft: Draft, id: string): BoardElement[] {
  const live = draft.live();
  const ids = new Set([id]);
  for (let size = 0; size !== ids.size;) {
    size = ids.size;
    for (const one of live) if ((one.frame !== undefined && ids.has(one.frame)) || (one.parent !== undefined && ids.has(one.parent))) ids.add(one.id);
  }
  return live.filter((one) => one.id !== id && ids.has(one.id));
}

/** A frame that something went into is made large enough for it; a locked one is left as it is. */
function growFrame(draft: Draft, frameId: string, box: Box): void {
  const frame = draft.element(frameId);
  const needed = around([frame.box, grown(box, GAP)]);
  if (needed && !frame.lock && !same(needed, frame.box)) draft.patch(frameId, { box: roundedBox(needed) });
}

/** The first free place in a frame, row by row from its top; under what it holds when nothing else is free. */
function freeInFrame(draft: Draft, frame: BoardElement, [w, h]: Point, skip: ReadonlySet<string>): Box {
  const [fx, fy, fw] = frame.box;
  const taken = draft.live().filter((one) => takesRoom(one) && one.kind !== 'frame' && !skip.has(one.id) && one.frame === frame.id);
  const boxes = taken.map(({ box }) => box);
  const last = Math.max(fy + TITLE, ...boxes.map(([, y, , height]) => y + height + GAP));
  for (let y = fy + TITLE; y <= last; y += STEP) {
    for (let x = fx + GAP; x <= Math.max(fx + GAP, fx + fw - GAP - w); x += STEP) {
      const box: Box = [x, y, w, h];
      if (!boxes.some((other) => touches(grown(box, GAP / 2), other))) return roundedBox(box);
    }
  }
  return roundedBox([fx + GAP, last, w, h]);
}

/** The corner a new thing is looked for from: beside the last one of this call, or the one in front of the rest. */
function cornerNear(draft: Draft, size: Point, others: readonly BoardElement[]): Point {
  // In the order they were made; what went into a frame is not what the next one outside it stands beside.
  const ofCall = draft.added.flatMap((id) => others.filter((one) => one.id === id && one.frame === undefined));
  const last = ofCall.at(-1) ?? [...others].sort(byOrder).at(-1);
  if (!last) return [0, 0];
  const next = beside(last.box, size, 'e');
  const row = around(ofCall.map(({ box }) => box));
  return row && next[0] - row[0] > ROW ? [row[0], row[1] + row[3] + GAP] : next;
}

export interface Wanted {
  size: Point;
  at?: unknown;
  near?: unknown;
  frame?: string | undefined;
  /** What moves, which takes no room from itself. */
  moving?: ReadonlySet<string>;
}

/** The free place nearest to a side of an element. The frame they are in holds them, and is not in the way. */
function besideOf(draft: Draft, { near, size, frame }: Wanted, others: readonly BoardElement[]): Box {
  const given = record(near, '"near"');
  only(given, ['id', 'side'], '"near"');
  const side = oneOf(given['side'] ?? 'right', Object.keys(SIDES), '"near.side"');
  const neighbour = draft.element(given['id']);
  const taken = others.filter(({ id }) => id !== frame && id !== neighbour.frame).map(({ box }) => box);
  return freeBox(taken, size, beside(neighbour.box, size, SIDES[side] ?? 'e'));
}

function chosenBox(draft: Draft, wanted: Wanted): Box {
  const { size, at, near, frame, moving = new Set() } = wanted;
  if (at !== undefined) return roundedBox([...point(at, 'at'), ...size]);
  const others = draft.live().filter((one) => takesRoom(one) && !moving.has(one.id));
  if (near !== undefined) return besideOf(draft, wanted, others);
  if (frame !== undefined) return freeInFrame(draft, draft.element(frame), size, moving);
  return freeBox(
    others.map(({ box }) => box),
    size,
    cornerNear(draft, size, others),
  );
}

/** The box for something to be put or moved; the frame it was named for grows to hold it. */
export function placeBox(draft: Draft, wanted: Wanted): Box {
  const box = chosenBox(draft, wanted);
  if (wanted.frame !== undefined) growFrame(draft, wanted.frame, box);
  return box;
}

/** The frame that the op names, by its ref or id. */
export function namedFrame(draft: Draft, { frame }: Args): string | undefined {
  if (frame === undefined || frame === null || frame === '') return undefined;
  const found = draft.element(frame);
  return found.kind === 'frame' ? found.id : oneOf(found.kind, ['frame'], `"frame" must be the id of a frame: the kind of ${found.id}`);
}

/** Moves or resizes an element; what is in it moves with it. */
export function moveWithContents(draft: Draft, element: BoardElement, box: Box): void {
  if (same(box, element.box)) return;
  const [dx, dy] = [box[0] - element.box[0], box[1] - element.box[1]];
  const inside = dx || dy ? contentsOf(draft, element.id).filter((one) => !isWire(one)) : [];
  draft.patch(element.id, { box });
  for (const one of inside) draft.patch(one.id, { box: roundedBox(moved(one.box, dx, dy)) });
}

/** After a move without a frame named: it is in the frame it is over now, or in none. */
export function settleFrame(draft: Draft, id: string): void {
  const element = draft.element(id);
  if (element.kind === 'frame' || element.kind === 'connector') return;
  const frame = frameAt(draft, element.box);
  if (frame !== element.frame) draft.patch(id, { frame: frame ?? null });
}

const IN_THE_WAY: ReadonlySet<string> = new Set(['sticky', 'text', 'shape', 'image', 'icon', 'widget']);

/** Once everything has its place: the connectors this call made go around what is in their way. */
export function rewire(draft: Draft): void {
  const all = draft.live();
  const boxes = new Map(all.map(({ id, box }) => [id, box]));
  const boxOf = (id: string): Box | undefined => boxes.get(id);
  const others = all.filter(({ kind, hidden }) => IN_THE_WAY.has(kind) && !hidden).map(({ box }) => box);
  const added = new Set(draft.added);
  for (const wire of all.filter(isWire).filter(({ id }) => added.has(id))) {
    const props = clearWire(wire.props, boxOf, others);
    draft.patch(wire.id, { box: wireBox(props, boxOf) ?? wire.box, props: { from: props.from, to: props.to } });
  }
}

/** The box of a group: around what is in it. */
export function groupBox(draft: Draft, ids: readonly string[]): Box {
  const all = withMembers(draft.live(), ids);
  const boxes = draft
    .live()
    .filter((one) => all.has(one.id))
    .map(({ box }) => box);
  return around(boxes) ?? [0, 0, 0, 0];
}
