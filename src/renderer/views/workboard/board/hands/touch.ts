// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// touch.ts — two fingers zoom and move the board together; the wheel moves it, and with Cmd or Ctrl zooms around the pointer
// (a pinch on a trackpad is such a wheel).
import type { Point } from '../../../../../../shared/src/workboard/types';
import { zoomedAt } from '../engine/camera';
import type { Kit } from '../kit';
import type { Gesture } from './gesture';

export type Finger = Point;

const spread = (fingers: ReadonlyMap<number, Finger>): { middle: Point; apart: number } => {
  const [a = [0, 0] as Point, b = a] = [...fingers.values()];
  return { middle: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], apart: Math.max(1, Math.hypot(b[0] - a[0], b[1] - a[1])) };
};

export function pinch(kit: Kit, fingers: ReadonlyMap<number, Finger>): Gesture {
  const start = spread(fingers);
  const view = kit.engine.view;
  const anchor = kit.engine.localAt(...start.middle);
  return {
    move: () => {
      const now = spread(fingers);
      const zoomed = zoomedAt(view, (view.z * now.apart) / start.apart, anchor);
      kit.engine.show({ ...zoomed, x: zoomed.x + now.middle[0] - start.middle[0], y: zoomed.y + now.middle[1] - start.middle[1] });
    },
    end: () => {},
    cancel: () => kit.engine.show(view),
  };
}

export function wheel(kit: Kit, event: WheelEvent): void {
  const isZoom = event.ctrlKey || event.metaKey;
  if (!isZoom && event.target instanceof Element && event.target.closest('[data-scrolls]')) return;
  event.preventDefault();
  if (!isZoom) {
    kit.engine.panBy(-event.deltaX, -event.deltaY);
    return;
  }
  // A trackpad's pinch comes in small steps, a mouse's wheel in large ones.
  const rate = Math.abs(event.deltaY) < 40 ? 0.01 : 0.002;
  kit.engine.zoomTo(kit.engine.view.z * Math.exp(-event.deltaY * rate), kit.engine.localAt(event.clientX, event.clientY));
}
