// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// marquee.ts — a rectangle drawn over the board takes what it encloses; with Alt, what it touches; with Shift, it adds.
import { encloses, touches } from '../../../../../../shared/src/workboard/geometry';
import type { Box, Point } from '../../../../../../shared/src/workboard/types';
import type { Kit } from '../kit';
import { clearSelection, select } from '../session/select';
import type { Gesture } from './gesture';

export const between = ([x1, y1]: Point, [x2, y2]: Point): Box => [Math.min(x1, x2), Math.min(y1, y2), Math.abs(x2 - x1), Math.abs(y2 - y1)];

/** `clicked` is chosen when nothing was drawn: the frame on whose ground the press was. */
export function marquee(kit: Kit, from: PointerEvent, clicked: string | null): Gesture {
  const start = kit.engine.pointAt(from.clientX, from.clientY);
  const before = from.shiftKey ? [...kit.ui.getState().selection] : [];
  const restore = (): void => {
    kit.ui.setState({ marquee: null, isBusy: false });
  };
  if (!from.shiftKey) clearSelection(kit);
  return {
    move: (event) => {
      const box = between(start, kit.engine.pointAt(event.clientX, event.clientY));
      const takes = event.altKey ? touches : encloses;
      const taken = kit.store.doc.query(box).filter(({ id, hidden, lock, layer }) => !hidden && !lock && layer !== 'bg' && takes(box, kit.store.doc.boxOf(id) ?? box));
      kit.ui.setState({ marquee: box, isBusy: true });
      select(kit, [...before, ...taken.map(({ id }) => id)]);
    },
    end: (_event, isMoved) => {
      restore();
      if (!isMoved && clicked) select(kit, [clicked], { add: from.shiftKey });
    },
    cancel: () => {
      restore();
      select(kit, before);
    },
  };
}
