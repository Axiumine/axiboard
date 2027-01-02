// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// copying.ts — copies of elements, for duplicating, pasting and importing: each gets a new id, and what points at another
// copy points at that one. A connector whose element was not copied ends where it was.
//
// Shared with the phone app (@axiboard/shared): no DOM, no Node.
import { moved, roundedBox } from './geometry';
import { byOrder, manyBetween } from './order';
import type { BoardElement, Box, End, NewElement, Point } from './types';
import { wireEnds } from './wires';

interface CopyOptions {
  newId: () => string;
  dx: number;
  dy: number;
  /** The order of the front of the board, over which the copies go. */
  above: string;
}

interface Place {
  ids: ReadonlyMap<string, string>;
  boxOf: (id: string) => Box | undefined;
  dx: number;
  dy: number;
}

const shifted = ([x, y]: Point, { dx, dy }: Place): Point => [Math.round(x + dx), Math.round(y + dy)];

function endCopy(end: End, point: Point, place: Place): End {
  if ('at' in end) return { at: shifted(end.at, place) };
  const id = place.ids.get(end.el);
  return id === undefined ? { at: shifted(point, place) } : { ...end, el: id };
}

function propsCopy(element: BoardElement | NewElement, place: Place): NewElement['props'] {
  if (element.kind !== 'connector') return JSON.parse(JSON.stringify(element.props)) as NewElement['props'];
  const ends = wireEnds(element.props, place.boxOf);
  const { from, to } = element.props;
  return { ...element.props, from: endCopy(from, ends?.from.point ?? [0, 0], place), to: endCopy(to, ends?.to.point ?? [0, 0], place) };
}

/** What of an element is copied: not who made it or its versions. */
function bare({ id, kind, box, z, props, rot, flip, parent, frame, lock, layer, hidden, name, alt }: NewElement): NewElement {
  const place = { rot, flip, parent, frame, lock, layer, hidden, name, alt };
  const filled = Object.fromEntries(Object.entries(place).filter(([, value]) => value !== undefined));
  return { ...filled, id, kind, box, z, props } as NewElement;
}

/** `from` are the elements to copy; `boxOf` knows also the ones that are not copied. */
function copies(from: readonly NewElement[], boxOf: (id: string) => Box | undefined, { newId, dx, dy, above }: CopyOptions): NewElement[] {
  const sorted = [...from].sort(byOrder);
  const ids = new Map(sorted.map(({ id }) => [id, newId()]));
  const orders = manyBetween(above, '', sorted.length);
  const place: Place = { ids, boxOf, dx, dy };
  return sorted.map((element, index): NewElement => {
    const { parent, frame, box } = element;
    const copy = bare(element);
    delete copy.lock;
    delete copy.parent;
    delete copy.frame;
    const newParent = parent === undefined ? undefined : ids.get(parent);
    const newFrame = frame === undefined ? undefined : ids.get(frame);
    return {
      ...copy,
      id: ids.get(element.id) ?? newId(),
      z: orders[index] ?? element.z,
      box: roundedBox(moved(box, dx, dy)),
      props: propsCopy(element, place),
      ...(newParent && { parent: newParent }),
      ...(newFrame && { frame: newFrame }),
    } as NewElement;
  });
}

export type { CopyOptions };
export { bare, copies };
