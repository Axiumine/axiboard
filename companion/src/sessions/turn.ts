// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { useCallback, useEffect, useRef } from 'react';
import { create } from 'zustand';

import { useWindowWidth } from '@/layout/size';
import type { SessionView } from '@/projects/tabs';
import type { Session } from './model';

// What is on show outlives a turn of the phone, which can build the page again (AppStack changes its stack). The page
// that goes leaves it, for a moment, to the one that comes. Nobody takes it when the page was left, so none of it is
// remembered.

/** Far more than building the page takes, less than leaving a page and opening it again. */
const TURN_MS = 1000;

const views = new Map<string, { view: SessionView; width: number; timer: ReturnType<typeof setTimeout> }>();

function leaveView(key: string, view: SessionView, width: number): void {
  clearTimeout(views.get(key)?.timer);
  views.set(key, { view, width, timer: setTimeout(() => views.delete(key), TURN_MS) });
}

/** Once: what a page of another width left a moment ago. A page opened again at the same width is no turn. */
function takeView(key: string, width: number): SessionView | null {
  const left = views.get(key);
  if (!left) return null;
  clearTimeout(left.timer);
  views.delete(key);
  return left.width === width ? null : left.view;
}

/**
 * Chat or terminal across a turn. `show`, which keeps its identity, gets what the page before this one had on show.
 * `key` is the session's id, or null where this view is not on the screen.
 */
export function useViewOverTurn(key: string | null, view: SessionView, show: (view: SessionView) => void): void {
  const width = useWindowWidth();
  const latest = useRef({ view, width });
  useEffect(() => {
    latest.current = { view, width };
  }, [view, width]);
  useEffect(() => {
    if (key === null) return undefined;
    const before = takeView(key, latest.current.width);
    if (before) show(before);
    return () => leaveView(key, latest.current.view, latest.current.width);
  }, [key, show]);
}

// The card whose terminal has the whole page, by page: a project's id, or '' for all the sessions.
const useWholeCards = create<Record<string, Session | null>>(() => ({}));
const forgetting = new Map<string, ReturnType<typeof setTimeout>>();
// How many mounted pages show each: a project's page can be on the stack twice.
const showing = new Map<string, number>();

/** The card enlarged on a page, and the way to enlarge one or give the page back. */
export function useWholeCard(page: string): [Session | null, (card: Session | null) => void] {
  const card = useWholeCards((cards) => cards[page] ?? null);
  const setCard = useCallback((next: Session | null) => useWholeCards.setState({ [page]: next }), [page]);
  // Kept while a page shows it, and a moment longer for the page a turn builds.
  useEffect(() => {
    clearTimeout(forgetting.get(page));
    showing.set(page, (showing.get(page) ?? 0) + 1);
    return () => {
      const others = (showing.get(page) ?? 1) - 1;
      showing.set(page, others);
      if (others) return;
      forgetting.set(
        page,
        setTimeout(() => setCard(null), TURN_MS),
      );
    };
  }, [page, setCard]);
  return [card, setCard];
}

/** Whether a page has a card enlarged: it stays the cards' page then, even in a window a turn made narrow. */
export const useHasWholeCard = (page: string): boolean => useWholeCards((cards) => !!cards[page]);
