// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What a finger, two fingers, the mouse and the wheel do on the map.
import { useRef, type RefObject } from 'react';
import { usePanGesture, usePinchGesture, useSimultaneousGestures } from 'react-native-gesture-handler';

import { panBy, zoomAt } from '@/session-map/camera';
import { useWheel } from '@/session-map/wheel';
import type { MapCamera } from './useCamera';

/** A press this soon after a drag is its end, not a press. */
const AFTER_DRAG_MS = 100;

export function useCanvasGestures(over: RefObject<unknown>, camera: MapCamera) {
  const draggedAt = useRef(0);
  const last = useRef({ x: 0, y: 0 });
  const pan = usePanGesture({
    runOnJS: true,
    averageTouches: true,
    onActivate: (event) => {
      last.current = { x: event.translationX, y: event.translationY };
    },
    onUpdate: (event) => {
      camera.move(panBy(camera.current(), event.translationX - last.current.x, event.translationY - last.current.y), false);
      last.current = { x: event.translationX, y: event.translationY };
    },
    onDeactivate: () => {
      draggedAt.current = Date.now();
      camera.settle();
    },
  });
  const pinch = usePinchGesture({
    runOnJS: true,
    onUpdate: (event) => camera.move(zoomAt(camera.current(), event.scaleChange, { x: event.focalX, y: event.focalY }), false),
    onDeactivate: () => camera.settle(),
  });
  useWheel(over, {
    pan: (dx, dy) => camera.move(panBy(camera.current(), dx, dy)),
    zoom: (factor, point) => camera.move(zoomAt(camera.current(), factor, point)),
  });
  const gesture = useSimultaneousGestures(pan, pinch);
  /** Whether a press just heard is one. */
  const isPress = () => Date.now() - draggedAt.current > AFTER_DRAG_MS;
  return { gesture, isPress };
}
