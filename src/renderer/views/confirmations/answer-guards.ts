// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// When Allow is not to be taken yet: just after the questions moved, and while
// part of what one says has never been in sight. A spoken yes waits for the same
// in the main process, which is told here while all of a question is in sight.

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { RefObject } from 'react';
import type { Answers } from '../../../common/ipc/confirmations-api';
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

/** How often it is looked at whether a question is in sight: the main process forgets it after a second and a half (manage/sight.ts). */
const LOOK_MS = 250;
/** Where a card is looked at, as parts of its width and of its height. */
const POINTS = [0.03, 0.25, 0.5, 0.75, 0.97];

/** Whether nothing is over a card, no dialog and no menu, and none of it is outside the window. */
function isUncovered(card: HTMLElement): boolean {
  const { left, top, width, height } = card.getBoundingClientRect();
  return POINTS.every(across => POINTS.every(down => card.contains(card.ownerDocument.elementFromPoint(left + width * across, top + height * down))));
}

/** Says to the main process, for as long as it is so, that the user can see all of a question that a spoken yes may answer; and at once when it no longer is. `read`: whether its end was in sight. */
export function useInSight(card: RefObject<HTMLElement | null>, { id, read, answers }: { id: string; read: RefObject<boolean>; answers: Answers | undefined }): void {
  useEffect(() => {
    if (answers !== 'voice-or-click') return undefined;
    let was = false;
    const tell = (is: boolean): void => {
      if (is || was) void optionalApi()?.confirmationInSight?.(id, is);
      was = is;
    };
    const look = (): void => { tell(read.current && document.visibilityState === 'visible' && !!card.current && isUncovered(card.current)); };
    look();
    const timer = setInterval(look, LOOK_MS);
    return () => {
      clearInterval(timer);
      tell(false);
    };
  }, [card, id, read, answers]);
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
