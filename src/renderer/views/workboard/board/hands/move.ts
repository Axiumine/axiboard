// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// move.ts — dragging the chosen elements: what moves with them moves too, they line up with their neighbours, and only their
// nodes are written until the release.
import { around, moved } from '../../../../../../shared/src/workboard/geometry';
import { movingWith } from '../../../../../../shared/src/workboard/members';
import { isWire } from '../../../../../../shared/src/workboard/removal';
import { snap } from '../../../../../../shared/src/workboard/snap';
import type { BoardElement, Box, Point } from '../../../../../../shared/src/workboard/types';
import { boxOps, duplicate, moveWire } from '../commands/edit';
import type { Kit } from '../kit';
import { select } from '../session/select';
import type { Gesture } from './gesture';

const SNAP_PX = 6;

interface Dragged {
  elements: BoardElement[];
  box: Box | null;
  others: Box[];
}

function gather(kit: Kit): Dragged {
  const ids = movingWith(kit.store.doc.all(), kit.ui.getState().selection);
  const elements = kit.store.doc.all().filter(({ id }) => ids.has(id));
  const box = around(elements.flatMap((one) => (isWire(one) ? [] : [one.box])));
  const others = kit.store.doc.query(kit.engine.seen()).filter(({ id, kind, hidden }) => !ids.has(id) && !hidden && kind !== 'connector' && kind !== 'group');
  return { elements, box, others: others.map((one) => one.box) };
}

/** How far the drag goes, in the board: with Shift along one way, and on to the nearest line unless Cmd or Ctrl is held. */
function travel(kit: Kit, event: PointerEvent, from: PointerEvent, dragged: Dragged): Point {
  const z = kit.engine.view.z;
  let dx = (event.clientX - from.clientX) / z;
  let dy = (event.clientY - from.clientY) / z;
  if (event.shiftKey) {
    if (Math.abs(dx) > Math.abs(dy)) dy = 0;
    else dx = 0;
  }
  if (event.metaKey || event.ctrlKey || !dragged.box) {
    kit.ui.setState({ guides: [] });
    return [dx, dy];
  }
  const found = snap(moved(dragged.box, dx, dy), dragged.others, SNAP_PX / z);
  kit.ui.setState({ guides: found.guides });
  return [dx + found.dx, dy + found.dy];
}

const boxesAt = (elements: readonly BoardElement[], [dx, dy]: Point): Map<string, Box> => new Map(elements.filter((one) => !isWire(one)).map((one) => [one.id, moved(one.box, dx, dy)]));

const stop = (kit: Kit): void => {
  kit.engine.nodes.settle();
  kit.ui.setState({ guides: [], isBusy: false });
};

/** `only` is chosen alone when the press on one of many was no drag. */
export function move(kit: Kit, from: PointerEvent, only: string | null): Gesture {
  let dragged: Dragged | null = null;
  let by: Point = [0, 0];
  return {
    move: (event) => {
      if (!dragged) {
        if (from.altKey) duplicate(kit, 0, 0);
        dragged = gather(kit);
        kit.ui.setState({ isBusy: true });
      }
      by = travel(kit, event, from, dragged);
      kit.engine.nodes.preview(boxesAt(dragged.elements, by));
    },
    end: (_event, isMoved) => {
      stop(kit);
      if (!isMoved && only) select(kit, [only]);
      if (!dragged) return;
      const [dx, dy] = [Math.round(by[0]), Math.round(by[1])];
      // A connector follows its elements: only its own free ends are moved.
      const wires = dragged.elements.filter(isWire).flatMap((wire) => moveWire(wire, dx, dy));
      kit.store.commit([...boxOps(kit, boxesAt(dragged.elements, [dx, dy])), ...wires]);
    },
    cancel: () => stop(kit),
  };
}
