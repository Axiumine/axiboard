// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The camera of the map: moved at once on the screen by the animated style, and told to React, which mounts the cards in
// sight, only when it has gone far enough or a move ends.
import { useCallback, useRef, useState } from 'react';
import { useAnimatedStyle, useSharedValue } from 'react-native-reanimated';

import { START, isFar, type Camera, type Size } from '@/session-map/camera';

export function useCamera() {
  const x = useSharedValue(START.x);
  const y = useSharedValue(START.y);
  const scale = useSharedValue(START.zoom);
  const live = useRef(START);
  const shown = useRef(START);
  // Who follows every move, and not only the drawn ones: the frame of the small map.
  const followers = useRef(new Set<() => void>());
  const subscribe = useCallback((follow: () => void) => {
    followers.current.add(follow);
    return () => void followers.current.delete(follow);
  }, []);
  const current = useCallback(() => live.current, []);
  const [drawn, setDrawn] = useState(START);
  const [view, setView] = useState<Size>({ width: 0, height: 0 });

  /** The camera last drawn for, told to React. */
  const settle = () => {
    shown.current = live.current;
    setDrawn(live.current);
  };
  const move = (next: Camera, isOver = true) => {
    live.current = next;
    for (const follow of followers.current) follow();
    x.set(next.x);
    y.set(next.y);
    scale.set(next.zoom);
    if (isOver || isFar(shown.current, next)) settle();
  };
  const style = useAnimatedStyle(() => ({ transform: [{ translateX: x.get() }, { translateY: y.get() }, { scale: scale.get() }] }));
  return { drawn, view, setView, move, settle, current, subscribe, style };
}

export type MapCamera = ReturnType<typeof useCamera>;
