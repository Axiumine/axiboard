// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// members.ts — what goes with what on a board: the group an element is in, the frame that holds it, and all that moves when
// some of it is moved.
//
// Shared with the phone app (@axiboard/shared): no DOM, no Node.
import type { BoardOp } from './ops';
import { centerOf, isIn } from './geometry';
import { withMembers } from './removal';
import type { BoardElement, Box, NewElement } from './types';

/** The outermost group of an element, or the element itself. With `inside`, the outermost under that group. */
function unitOf(byId: ReadonlyMap<string, BoardElement>, id: string, inside: string | null = null): string {
  let now = id;
  for (let depth = 0; depth < 20; depth++) {
    const parent = byId.get(now)?.parent;
    if (parent === undefined || parent === inside || !byId.has(parent)) return now;
    now = parent;
  }
  return now;
}

const holds = (frame: Box, box: Box): boolean => isIn(frame, centerOf(box));
const area = ([, , w, h]: Box): number => w * h;

/** The smallest of the frames that hold the centre of a box; a frame is held only by a larger one. */
function frameAt(frames: readonly NewElement[], id: string, box: Box): string | undefined {
  const isFrame = frames.some((frame) => frame.id === id);
  const around = frames.filter((frame) => frame.id !== id && holds(frame.box, box) && (!isFrame || area(frame.box) > area(box)));
  return around.toSorted((a, b) => area(a.box) - area(b.box))[0]?.id;
}

/** The changes that put each element of `ids` in the frame that now holds it, or in none. */
function reframed(elements: readonly NewElement[], ids: ReadonlySet<string>): BoardOp[] {
  const frames = elements.filter(({ kind }) => kind === 'frame');
  return elements.flatMap((element): BoardOp[] => {
    if (!ids.has(element.id) || element.kind === 'connector' || element.kind === 'group') return [];
    const frame = frameAt(frames, element.id, element.box);
    return frame === element.frame ? [] : [{ op: 'patch', id: element.id, set: { frame: frame ?? null }, was: { frame: element.frame } }];
  });
}

/** What moves with the chosen: what is in their groups, and what their frames hold. A locked element stays. */
function movingWith(elements: readonly BoardElement[], ids: Iterable<string>): Set<string> {
  const all = withMembers(elements, [...ids]);
  for (let size = -1; size !== all.size;) {
    size = all.size;
    for (const { id, frame } of elements) if (frame !== undefined && all.has(frame)) all.add(id);
    for (const id of withMembers(elements, [...all])) all.add(id);
  }
  for (const { id, lock } of elements) if (lock) all.delete(id);
  return all;
}

export { frameAt, movingWith, reframed, unitOf };
