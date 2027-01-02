// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// resize.ts — dragging one of the eight handles: Shift keeps the shape (a picture keeps it unless Shift is held), Alt
// stretches from the middle, and the edge that is dragged lines up with the others.
import { around, roundedBox } from '../../../../../../shared/src/workboard/geometry';
import { LIMITS } from '../../../../../../shared/src/workboard/limits';
import { isWire } from '../../../../../../shared/src/workboard/removal';
import { snapEdge, type Guide } from '../../../../../../shared/src/workboard/snap';
import type { BoardElement, Box } from '../../../../../../shared/src/workboard/types';
import { boxOps } from '../commands/edit';
import type { Kit } from '../kit';
import { chosen } from '../session/select';
import type { Gesture } from './gesture';

export type Handle = 'nw' | 'n' | 'ne' | 'e' | 'se' | 's' | 'sw' | 'w';

interface Sizing {
  items: BoardElement[];
  box: Box;
  others: Box[];
  handle: Handle;
}

/** The two edges of one way after the drag. */
function edges(sizing: Sizing, axis: 0 | 1, by: number, fromMiddle: boolean): [number, number] {
  const [near, far] = axis === 0 ? (['w', 'e'] as const) : (['n', 's'] as const);
  const start = axis === 0 ? sizing.box[0] : sizing.box[1];
  const end = start + (axis === 0 ? sizing.box[2] : sizing.box[3]);
  if (sizing.handle.includes(far)) return [start - (fromMiddle ? by : 0), end + by];
  if (sizing.handle.includes(near)) return [start + by, end - (fromMiddle ? by : 0)];
  return [start, end];
}

function lined(kit: Kit, sizing: Sizing, event: PointerEvent, delta: readonly [number, number]): [number, number] {
  const guides: Guide[] = [];
  const out = ([0, 1] as const).map((axis) => {
    const by = delta[axis];
    const marks = axis === 0 ? (['w', 'e'] as const) : (['n', 's'] as const);
    const side = marks.find((mark) => sizing.handle.includes(mark));
    if (!side || event.metaKey || event.ctrlKey) return by;
    const [x, y, w, h] = sizing.box;
    const [near, long] = axis === 0 ? [x, w] : [y, h];
    const start = near + (side === marks[1] ? long : 0);
    const found = snapEdge(start + by, sizing.others, axis === 0 ? 'x' : 'y', 6 / kit.engine.view.z);
    if (found.guide) guides.push(found.guide);
    return found.at - start;
  });
  kit.ui.setState({ guides });
  return [out[0] ?? 0, out[1] ?? 0];
}

function stretched(kit: Kit, sizing: Sizing, event: PointerEvent, from: PointerEvent): Box {
  const z = kit.engine.view.z;
  const [dx, dy] = lined(kit, sizing, event, [(event.clientX - from.clientX) / z, (event.clientY - from.clientY) / z]);
  const [left, right] = edges(sizing, 0, dx, event.altKey);
  const [top, bottom] = edges(sizing, 1, dy, event.altKey);
  const width = Math.max(LIMITS.smallest, right - left);
  let height = Math.max(LIMITS.smallest, bottom - top);
  const keeps = sizing.handle.length === 2 && sizing.items.every(({ kind }) => kind === 'image') !== event.shiftKey;
  if (keeps) height = (width * sizing.box[3]) / Math.max(1, sizing.box[2]);
  return [left, sizing.handle.startsWith('n') ? bottom - height : top, width, height];
}

/** Each element keeps its place and its share of the whole. */
function scaled({ items, box: [x, y, w, h] }: Sizing, [nx, ny, nw, nh]: Box): Map<string, Box> {
  const sx = nw / Math.max(1, w);
  const sy = nh / Math.max(1, h);
  return new Map(items.map(({ id, box: [ix, iy, iw, ih] }) => [id, roundedBox([nx + (ix - x) * sx, ny + (iy - y) * sy, iw * sx, ih * sy])]));
}

export function resize(kit: Kit, from: PointerEvent, handle: Handle): Gesture | null {
  const items = chosen(kit).filter((one) => !one.lock && !isWire(one));
  const box = around(items.map((one) => one.box));
  if (!box) return null;
  const ids = new Set(items.map(({ id }) => id));
  const others = kit.store.doc.query(kit.engine.seen()).filter(({ id, kind }) => !ids.has(id) && kind !== 'connector' && kind !== 'group');
  const sizing: Sizing = { items, box, others: others.map((one) => one.box), handle };
  let boxes = new Map<string, Box>();
  const stop = (): void => {
    kit.engine.nodes.settle();
    kit.ui.setState({ guides: [], isBusy: false });
  };
  return {
    move: (event) => {
      boxes = scaled(sizing, stretched(kit, sizing, event, from));
      kit.ui.setState({ isBusy: true });
      kit.engine.nodes.preview(boxes);
    },
    end: () => {
      stop();
      // What was stretched by hand no longer follows its words.
      const autos = items.flatMap((one) => (one.kind === 'text' && one.props.auto && boxes.has(one.id) ? [{ op: 'patch' as const, id: one.id, set: { props: { auto: null } } }] : []));
      kit.store.commit([...boxOps(kit, boxes), ...autos]);
    },
    cancel: stop,
  };
}
