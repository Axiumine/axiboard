// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// pan.ts — dragging the board itself.
import type { Kit } from '../kit';
import type { Gesture } from './gesture';

export function pan(kit: Kit, from: PointerEvent): Gesture {
  const start = kit.engine.view;
  return {
    move: (event) => kit.engine.show({ ...start, x: start.x + event.clientX - from.clientX, y: start.y + event.clientY - from.clientY }),
    end: () => {},
    cancel: () => kit.engine.show(start),
  };
}
