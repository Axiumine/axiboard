// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// make.ts — new elements with the looks they start with, put on the board in front of the others.
import { frameAt, reframed } from '../../../../../../shared/src/workboard/members';
import type { BoardOp } from '../../../../../../shared/src/workboard/ops';
import { between } from '../../../../../../shared/src/workboard/order';
import { EMPTY } from '../../../../../../shared/src/workboard/rich';
import { roundedBox } from '../../../../../../shared/src/workboard/geometry';
import type { Box, ElementKind, NewElement, Point, PropsOf } from '../../../../../../shared/src/workboard/types';
import type { Kit } from '../kit';
import { newId } from '../model/ids';
import { select } from '../session/select';

export const topOrder = (kit: Kit): string => kit.store.doc.all().at(-1)?.z ?? '';

type Made = 'sticky' | 'text' | 'shape' | 'frame';

const STARTS: Readonly<{ [K in Made]: () => PropsOf[K] }> = {
  sticky: () => ({ text: EMPTY, color: 'yellow', size: 'auto' }),
  text: () => ({ text: EMPTY, font: 'sans', size: 15, color: 'ink', align: 'left', auto: true }),
  shape: () => ({ shape: 'roundRect', fill: 'none', line: { color: 'gray', width: 1.5 }, text: EMPTY }),
  frame: () => ({ title: 'Frame', fill: 'none' }),
};

/** The size of what is placed with a click. */
export const SIZES: Readonly<Record<Made, Point>> = { sticky: [160, 160], text: [24, 24], shape: [160, 100], frame: [400, 300] };

export function element<K extends ElementKind>(kit: Kit, kind: K, box: Box, props: PropsOf[K]): NewElement {
  return { id: newId(), kind, box: roundedBox(box), z: between(topOrder(kit), ''), props } as NewElement;
}

export function starting(kit: Kit, kind: Made, box: Box): NewElement {
  const made = element(kit, kind, box, STARTS[kind]());
  if (made.kind === 'shape') return { ...made, props: { ...made.props, shape: kit.ui.getState().shape } };
  return made;
}

/** Adds elements as one step, in the frames that hold them, and chooses them. A new frame takes in what it covers. */
export function add(kit: Kit, elements: readonly NewElement[]): void {
  const there = kit.store.doc.all();
  const frames = [...there, ...elements].filter(({ kind }) => kind === 'frame');
  const puts = elements.map((one): BoardOp => {
    const frame = one.frame ?? (one.kind === 'connector' ? undefined : frameAt(frames, one.id, one.box));
    return { op: 'put', element: { ...one, ...(frame && { frame }) } };
  });
  const isFramed = elements.some(({ kind }) => kind === 'frame');
  const covered = isFramed ? reframed([...there, ...elements], new Set(there.map(({ id }) => id))) : [];
  kit.store.commit([...puts, ...covered.filter((op) => op.op === 'patch' && typeof op.set.frame === 'string')]);
  select(
    kit,
    elements.map(({ id }) => id),
  );
}

/** The middle of what is in sight. */
export function middle(kit: Kit): Point {
  const [x, y, w, h] = kit.engine.seen();
  return [x + w / 2, y + h / 2];
}

export const centred = ([x, y]: Point, [w, h]: Point): Box => [x - w / 2, y - h / 2, w, h];
