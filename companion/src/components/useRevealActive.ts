// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { useEffect, useRef, useState } from 'react';
import type { LayoutChangeEvent, NativeScrollEvent, NativeSyntheticEvent, ScrollViewInstance } from 'react-native';

/**
 * A row of tabs that scrolls sideways when it does not fit: the active one is scrolled into view when it is selected or
 * restored, with `peek` of its neighbour showing, so there is something to scroll towards. `more` says there are tabs
 * past the right edge.
 */
export function useRevealActive<K extends string>(active: K, peek: number) {
  const scroller = useRef<ScrollViewInstance>(null);
  const spans = useRef<Partial<Record<K, { x: number; width: number }>>>({});
  const [width, setWidth] = useState(0);
  const [content, setContent] = useState(0);
  const [atEnd, setAtEnd] = useState(false);
  const offsetRef = useRef(0);
  const sizes = useRef({ width: 0, content: 0 });
  const revealed = useRef(false);

  const reveal = () => {
    const span = spans.current[active];
    if (!span || !width) return;
    const left = offsetRef.current;
    // The first reveal (opening the page) jumps; later ones, from a tap, animate.
    const animated = revealed.current;
    revealed.current = true;
    if (span.x - peek < left) scroller.current?.scrollTo({ x: Math.max(0, span.x - peek), animated });
    else if (span.x + span.width + peek > left + width) scroller.current?.scrollTo({ x: span.x + span.width + peek - width, animated });
  };
  useEffect(reveal, [active, width, content, peek]);

  // Only whether there is more is state, so scrolling the row re-renders nothing unless that flips.
  const updateEnd = () => setAtEnd(offsetRef.current + sizes.current.width >= sizes.current.content - 1);

  return {
    more: content > width + 1 && !atEnd,
    onBarLayout: (e: LayoutChangeEvent) => {
      const w = e.nativeEvent.layout.width;
      sizes.current.width = w;
      setWidth(w);
      updateEnd();
    },
    onTabLayout: (key: K) => (e: LayoutChangeEvent) => {
      spans.current[key] = { x: e.nativeEvent.layout.x, width: e.nativeEvent.layout.width };
    },
    scroll: {
      ref: scroller,
      horizontal: true,
      showsHorizontalScrollIndicator: false,
      scrollEventThrottle: 32,
      onScroll: (e: NativeSyntheticEvent<NativeScrollEvent>) => {
        offsetRef.current = e.nativeEvent.contentOffset.x;
        updateEnd();
      },
      onContentSizeChange: (w: number) => {
        sizes.current.content = w;
        setContent(w);
        updateEnd();
      },
    },
  };
}
