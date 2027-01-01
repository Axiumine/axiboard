// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Whether somebody is at a session's terminal. The computer sends no alert for a session that is seen, so a terminal
// left open with nobody there (tmux or docker detached) must not count.
import { useBlur, useFocus } from '@opentui/react';
import { useEffect, useRef } from 'react';
import type { Link } from '../../link/link';
import { useShell } from '../../ui/hooks';

/** Without a key or the focus this long the session is not seen: for the terminals that say nothing of the focus. */
export const SEEN_MS = 5 * 60_000;

export interface Seen {
  /** A key, or the focus: somebody is there. */
  readonly touch: () => void;
  readonly away: () => void;
}

export function createSeen(link: Link, sessionId: string, idleMs = SEEN_MS): Seen {
  let on = false;
  let timer: NodeJS.Timeout | undefined;
  const tell = (now: boolean): void => {
    if (now === on) return;
    on = now;
    link.request('set-viewing', now ? sessionId : null).catch(() => undefined);
  };
  const away = (): void => {
    clearTimeout(timer);
    tell(false);
  };
  const touch = (): void => {
    clearTimeout(timer);
    timer = setTimeout(away, idleMs);
    // It never keeps the program running by itself.
    timer.unref();
    tell(true);
  };
  return { touch, away };
}

/**
 * Says the session is seen while its terminal is the one in front on screen, and somebody is at it: the computer takes
 * one seen session for each client. Answers what a key calls.
 */
export function useSeen(sessionId: string, front: boolean): () => void {
  const { link } = useShell();
  const seen = useRef<Seen | null>(null);
  useEffect(() => {
    if (!front) return undefined;
    const made = createSeen(link, sessionId);
    seen.current = made;
    made.touch();
    return () => {
      seen.current = null;
      made.away();
    };
  }, [link, sessionId, front]);
  useFocus(() => seen.current?.touch());
  useBlur(() => seen.current?.away());
  return () => seen.current?.touch();
}
