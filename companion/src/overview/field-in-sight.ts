// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { useEffect, useRef, type RefObject } from 'react';
import { Platform, TextInput, type ScrollViewInstance } from 'react-native';

import { GAP } from './fit';

/** The page gets shorter a frame at a time while the keyboard opens: this long after the last one it is open. */
const SETTLED_MS = 120;

type Measured = { measureInWindow: (done: (x: number, y: number, width: number, height: number) => void) => void };
type Place = { top: number; height: number };
const placeOf = (view: Measured) =>
  new Promise<Place>((resolve) => {
    view.measureInWindow((_x, top, _width, height) => resolve({ top, height }));
  });

async function bringBack(scroller: ScrollViewInstance | null): Promise<void> {
  const [field, edges, content] = [TextInput.State.currentlyFocusedInput(), scroller?.getNativeScrollRef(), scroller?.getInnerViewRef()];
  if (!field || !edges || !content) return;
  const [used, seen, all] = await Promise.all([placeOf(field), placeOf(edges), placeOf(content)]);
  const bottom = used.top + used.height;
  if (bottom > seen.top + seen.height) scroller?.scrollTo({ y: bottom - all.top + GAP - seen.height, animated: true });
}

/**
 * Keeps the field in use in sight when the page gets shorter, given each height of it. Android does so by itself, but only for a
 * field that was in sight a frame before: where the keyboard opens in few frames, it jumps over one low on the page and covers it.
 */
export function useFieldInSight(page: RefObject<ScrollViewInstance | null>): (height: number) => void {
  const before = useRef(0);
  const settled = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(settled.current), []);
  return (height) => {
    const isShorter = height < before.current;
    before.current = height;
    if (Platform.OS !== 'android' || !isShorter) return;
    clearTimeout(settled.current);
    settled.current = setTimeout(() => {
      void bringBack(page.current);
    }, SETTLED_MS);
  };
}
