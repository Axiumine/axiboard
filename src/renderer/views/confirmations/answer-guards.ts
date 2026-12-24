// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// When Allow is not to be taken yet: just after the questions moved, and while
// part of what one says has never been in sight. A spoken yes waits for the same
// in the main process, which is told here when all of a question was in sight.

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { RefObject } from 'react';
import { optionalApi } from '../../state/optional-api';
import { useGlobalEvent } from '../sidebar/owner-document';

const SETTLE_MS = 1000;

/** False for a moment after `layout` changes: what is under the pointer may have just got there. */
export function useSettled(layout: string): boolean {
  const [state, setState] = useState({ layout, settled: false });
  // Before anything is drawn, also when the layout is one it was before.
  if (state.layout !== layout) setState({ layout, settled: false });
  useLayoutEffect(() => {
    if (!layout) return undefined; // No question is open.
    const timer = setTimeout(() => { setState({ layout, settled: true }); }, SETTLE_MS);
    return () => { clearTimeout(timer); };
  }, [layout]);
  return state.layout === layout && state.settled;
}

/** Whether a scrolled box, while `shown`, has an end that was never in sight; `look` on every scroll. `read`: whether its end was in sight. */
export function useUnread(box: RefObject<HTMLElement | null>, shown: boolean): { unread: boolean; look: () => void; read: RefObject<boolean> } {
  const read = useRef(false);
  const [unread, setUnread] = useState(false);
  const look = useCallback((): void => {
    const element = box.current;
    if (!element) return;
    read.current ||= element.scrollHeight - element.scrollTop - element.clientHeight < 2;
    setUnread(!read.current);
  }, [box]);
  useLayoutEffect(look, [look, shown]);
  useGlobalEvent('window', 'resize', look);
  return { unread, look, read };
}

/** Says to the main process, once, that all of a question was in sight, in a window the user can see. */
export function useInSight(id: string, read: RefObject<boolean>): void {
  const told = useRef(false);
  const tell = (): void => {
    if (told.current || !read.current || document.visibilityState !== 'visible') return;
    told.current = true;
    void optionalApi()?.confirmationInSight?.(id);
  };
  useEffect(tell); // After every drawing: a scroll to the end draws the card again.
  useGlobalEvent('document', 'visibilitychange', tell);
}

/** The milliseconds until `expiresAt`, followed second by second. */
export function useTimeLeft(expiresAt: number): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => { setNow(Date.now()); }, 1000);
    return () => { clearInterval(timer); };
  }, []);
  return Math.max(0, expiresAt - now);
}
