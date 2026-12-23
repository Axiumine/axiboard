// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// When Allow is not to be taken yet: just after the questions moved, and while
// part of what one says has never been in sight.

import { useCallback, useLayoutEffect, useRef, useState } from 'react';
import type { RefObject } from 'react';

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

/** Whether a scrolled box, while `shown`, has an end that was never in sight; `look` on every scroll. */
export function useUnread(box: RefObject<HTMLElement | null>, shown: boolean): { unread: boolean; look: () => void } {
  const read = useRef(false);
  const [unread, setUnread] = useState(false);
  const look = useCallback((): void => {
    const element = box.current;
    if (!element) return;
    read.current ||= element.scrollHeight - element.scrollTop - element.clientHeight < 2;
    setUnread(!read.current);
  }, [box]);
  useLayoutEffect(() => {
    look();
    window.addEventListener('resize', look);
    return () => { window.removeEventListener('resize', look); };
  }, [look, shown]);
  return { unread, look };
}
