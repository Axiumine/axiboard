// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { useEffect, useRef, type RefObject } from 'react';
import type { ScrollViewInstance } from 'react-native';
import { useReducedMotion } from 'react-native-reanimated';

import { GAP } from '../fit';

/** The part of the editor in sight, in dp: where it starts in its content, and how high both are. It is kept up to date in place. */
export type Viewport = { offset: number; height: number; content: number };

export const newViewport = (): Viewport => ({ offset: 0, height: 0, content: 0 });

/** The widget to bring in sight: the one of the last step, or one chosen in the catalogue. A new object asks again. */
export type Aim = { id: string | null };

type Place = { top: number; height: number };

/** Where to scroll for a place to be in sight; null when it is. One higher than the screen shows its top. */
function offsetFor({ top, height }: Place, view: Viewport): number | null {
  const isOver = top < view.offset + GAP;
  if (!isOver && top + height <= view.offset + view.height - GAP) return null;
  return Math.max(0, isOver ? top - GAP : Math.min(top - GAP, top + height - view.height + GAP));
}

/** The place may still be on its way to the screen, and a scroll does not go past what is drawn. */
const DRAWN_MS = 60;

/** Scrolls until the widget of `aim` is in sight, each time it is another one or asked for again. */
export function useKeepInSight(scroll: RefObject<ScrollViewInstance | null>, view: RefObject<Viewport>, aim: Aim, placeOf: (id: string) => Place | null): void {
  const isStill = useReducedMotion();
  const latest = useRef(placeOf);
  useEffect(() => {
    latest.current = placeOf;
  });
  const shown = useRef(aim);
  useEffect(() => {
    if (shown.current === aim) return undefined;
    shown.current = aim;
    const { id } = aim;
    if (id === null) return undefined;
    const timer = setTimeout(() => {
      const place = latest.current(id);
      const to = place && offsetFor(place, view.current);
      if (to !== null) scroll.current?.scrollTo({ y: to, animated: !isStill });
    }, DRAWN_MS);
    return () => clearTimeout(timer);
  }, [aim, isStill, scroll, view]);
}
