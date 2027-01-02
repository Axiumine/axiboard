// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// wire.ts — drawing a connector from a place or an element to another, and moving one of the ends of one there is.
import { isIn } from '../../../../../../shared/src/workboard/geometry';
import type { BoardElement, End, Point, PropsOf, Side } from '../../../../../../shared/src/workboard/types';
import { add, element } from '../commands/make';
import type { Kit } from '../kit';
import type { Gesture } from './gesture';

const ANCHOR_PX = 14;
const SIDES: readonly (readonly [Side, number, number])[] = [
  ['n', 0.5, 0],
  ['e', 1, 0.5],
  ['s', 0.5, 1],
  ['w', 0, 0.5],
];

const takes = (one: BoardElement, at: Point): boolean => !one.hidden && one.kind !== 'connector' && one.kind !== 'frame' && one.kind !== 'group' && isIn(one.box, at);

/** The end that a point of the board makes: on the element under it, at a side when close to its middle, or free. */
export function endAt(kit: Kit, at: Point, not?: string): End {
  const under = kit.store.doc
    .query([...at, 1, 1])
    .filter((one) => one.id !== not && takes(one, at))
    .sort((a, b) => kit.store.doc.rank(b.id) - kit.store.doc.rank(a.id))[0];
  if (!under) return { at: [Math.round(at[0]), Math.round(at[1])] };
  const [x, y, w, h] = under.box;
  const side = SIDES.find(([, across, down]) => Math.hypot(x + w * across - at[0], y + h * down - at[1]) <= ANCHOR_PX / kit.engine.view.z);
  return { el: under.id, anchor: side ? side[0] : 'auto' };
}

const NEW: Omit<PropsOf['connector'], 'from' | 'to'> = { route: 'elbow', start: 'none', end: 'arrow', line: { color: 'gray', width: 1.5 } };

const clear = (kit: Kit): void => {
  kit.ui.setState({ draft: null, isBusy: false });
};

export function connect(kit: Kit, from: End): Gesture {
  let props: PropsOf['connector'] | null = null;
  return {
    move: (event) => {
      props = { ...NEW, from, to: endAt(kit, kit.engine.pointAt(event.clientX, event.clientY), 'el' in from ? from.el : undefined) };
      kit.ui.setState({ draft: { wire: props }, isBusy: true });
    },
    end: () => {
      clear(kit);
      if (!props) return;
      add(kit, [element(kit, 'connector', [0, 0, 0, 0], props)]);
      if (!kit.ui.getState().isToolLocked) kit.ui.setState({ tool: 'select' });
    },
    cancel: () => clear(kit),
  };
}

export function moveEnd(kit: Kit, id: string, which: 'from' | 'to'): Gesture | null {
  const wire = kit.store.doc.get(id);
  if (wire?.kind !== 'connector' || wire.lock) return null;
  const other = wire.props[which === 'from' ? 'to' : 'from'];
  let end: End | null = null;
  return {
    move: (event) => {
      end = endAt(kit, kit.engine.pointAt(event.clientX, event.clientY), 'el' in other ? other.el : undefined);
      kit.ui.setState({ draft: { wire: { ...wire.props, [which]: end } }, isBusy: true });
    },
    end: () => {
      clear(kit);
      if (end) kit.store.commit([{ op: 'patch', id, set: { props: { [which]: end } }, ver: wire.ver }]);
    },
    cancel: () => clear(kit),
  };
}
