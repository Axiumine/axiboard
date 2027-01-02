// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// create.ts — placing a note, a text, a shape or a frame: a click drops it at its size, a drag draws it.
import type { Box, Point } from '../../../../../../shared/src/workboard/types';
import { add, SIZES, starting } from '../commands/make';
import type { Kit } from '../kit';
import { startWriting } from '../session/writing';
import type { Gesture } from './gesture';
import { between } from './marquee';

export type Placed = 'sticky' | 'text' | 'shape' | 'frame';

/** The box of what is dropped with a click: a note around the point, the others from it. */
function dropped(kind: Placed, [x, y]: Point): Box {
  const [w, h] = SIZES[kind];
  if (kind === 'sticky') return [x - w / 2, y - h / 2, w, h];
  return kind === 'text' ? [x, y - h / 2, w, h] : [x, y, w, h];
}

export function place(kit: Kit, kind: Placed, box: Box, isDrawn = false): void {
  const made = starting(kit, kind, box);
  // A text drawn with a width keeps it; one that was clicked is as wide as its words.
  const sized = made.kind === 'text' && isDrawn ? { ...made, props: { ...made.props, auto: undefined } } : made;
  add(kit, [JSON.parse(JSON.stringify(sized)) as typeof made]);
  if (!kit.ui.getState().isToolLocked) kit.ui.setState({ tool: 'select' });
  if (kind !== 'frame') startWriting(kit, made.id);
}

export function create(kit: Kit, from: PointerEvent, kind: Placed): Gesture {
  const start = kit.engine.pointAt(from.clientX, from.clientY);
  let box: Box | null = null;
  const clear = (): void => {
    kit.ui.setState({ draft: null, isBusy: false });
  };
  return {
    move: (event) => {
      let to = kit.engine.pointAt(event.clientX, event.clientY);
      if (event.shiftKey) {
        const side = Math.max(Math.abs(to[0] - start[0]), Math.abs(to[1] - start[1]));
        to = [start[0] + Math.sign(to[0] - start[0]) * side, start[1] + Math.sign(to[1] - start[1]) * side];
      }
      box = between(event.altKey ? [start[0] * 2 - to[0], start[1] * 2 - to[1]] : start, to);
      kit.ui.setState({ draft: { box }, isBusy: true });
    },
    end: (_event, isMoved) => {
      clear();
      const isDrawn = isMoved && box !== null && kind !== 'sticky' && box[2] >= 8 && box[3] >= 8;
      place(kit, kind, isDrawn && box ? box : dropped(kind, start), isDrawn);
    },
    cancel: clear,
  };
}
