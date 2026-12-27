// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Where the conversation is scrolled to: on the newest message while it is in view, in place while earlier
// messages come in above, and, scrolled up, with a way back.
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { RefObject } from 'react';

// Within this of the bottom the view follows new messages; further than AWAY it offers the way back.
const STICK = 80;
const AWAY = 400;

type Watched = {
  scroller: RefObject<HTMLDivElement | null>;
  content: RefObject<HTMLDivElement | null>;
  /** What the conversation draws: new rows may need a scroll. */
  rows: readonly unknown[];
  loading: boolean | undefined;
  loadingEarlier: boolean | undefined;
};

/** Whether the view follows the newest message, and the ways to it. */
function useFollow(scroller: Watched['scroller']) {
  const stick = useRef(true);
  // Where toBottom left the view: a scroll event found there is its own, not the user's.
  const put = useRef(-1);
  const [away, setAway] = useState(false);
  // Where leave put the view.
  const left = useRef(-1);

  const toBottom = useCallback((el: HTMLElement) => {
    el.scrollTop = el.scrollHeight;
    put.current = el.scrollTop;
  }, []);

  const onScroll = useCallback(() => {
    const el = scroller.current;
    // The event of leave() itself: near the bottom it would follow again.
    if (!el || el.scrollTop === left.current) return;
    left.current = -1;
    const distance = el.scrollHeight - el.scrollTop - el.clientHeight;
    // An image may have loaded between toBottom and this event: the bottom moved, the user did not.
    stick.current = distance < STICK || (stick.current && el.scrollTop === put.current);
    setAway(!stick.current && distance > AWAY);
  }, [scroller]);

  // How many times the view was sent somewhere: what waits to move it gives way.
  const moves = useRef(0);
  const jump = () => {
    moves.current++;
    stick.current = true;
    const el = scroller.current;
    if (el && typeof el.scrollTo === 'function') el.scrollTo({ top: el.scrollHeight, behavior: 'smooth' });
  };

  /** To a place of the user's choice: no longer following, unless that place is the bottom. */
  const leave = (el: HTMLElement, top: number) => {
    moves.current++;
    el.scrollTop = top;
    put.current = -1;
    left.current = el.scrollTop;
    stick.current = el.scrollHeight - el.scrollTop - el.clientHeight <= 1;
    setAway(!stick.current);
  };

  return { stick, away, toBottom, onScroll, jump, leave, moves };
}

export function useChatScroll({ scroller, content, rows, loading, loadingEarlier }: Watched) {
  const { stick, away, toBottom, onScroll, jump, leave, moves } = useFollow(scroller);
  // Where the view was when earlier messages were asked for: they come in above it.
  const anchor = useRef<{ height: number; top: number } | null>(null);

  useLayoutEffect(() => {
    const el = scroller.current;
    if (!el) return;
    if (anchor.current) {
      el.scrollTop = anchor.current.top + (el.scrollHeight - anchor.current.height);
      anchor.current = null;
    } else if (stick.current) {
      toBottom(el);
    }
  }, [rows, loading, scroller, stick, toBottom]);
  // A layout effect: it runs before the effects that ask for the next messages and take a new anchor.
  useLayoutEffect(() => {
    if (!loadingEarlier) anchor.current = null;
  }, [loadingEarlier]);

  // Images loading and rows opening change the height of the messages, the bars above the box that of the view:
  // stay on the newest message meanwhile.
  useEffect(() => {
    const el = scroller.current;
    if (!el || !content.current || typeof ResizeObserver === 'undefined') return undefined;
    const observer = new ResizeObserver(() => {
      if (stick.current && !anchor.current) toBottom(el);
    });
    observer.observe(content.current);
    observer.observe(el);
    return () => observer.disconnect();
  }, [content, scroller, stick, toBottom, loading]);

  /** Earlier messages were asked for: what is in view stays where it is. */
  const hold = useCallback(() => {
    const el = scroller.current;
    if (el) anchor.current = { height: el.scrollHeight, top: el.scrollTop };
  }, [scroller]);

  // Scrolled while earlier messages are on their way: what is in view now is what stays.
  const scrolled = useCallback(() => {
    if (anchor.current) hold();
    onScroll();
  }, [hold, onScroll]);

  return { away, onScroll: scrolled, hold, jump, leave, moves };
}

export type ChatScroll = ReturnType<typeof useChatScroll>;
