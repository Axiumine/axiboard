// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { useEffect, useRef, type RefObject } from 'react';
import type { ViewInstance } from 'react-native';

/** The keys go into a list opened with a press, to its head, and back to where they were when it closes. */
export function useKeysInList(tab: string | null, isPinned: boolean): RefObject<ViewInstance | null> {
  const head = useRef<ViewInstance>(null);
  const before = useRef<Element | null>(null);
  useEffect(() => {
    const element = head.current as unknown as HTMLElement | null;
    const list = element?.parentElement;
    if (tab && isPinned) {
      const { activeElement } = document;
      // Already in it: a press in a list open under the mouse.
      if (list?.contains(activeElement)) return;
      before.current = activeElement;
      element?.focus({ preventScroll: true });
      return;
    }
    if (tab) return;
    const { activeElement } = document;
    // Whoever went somewhere else on purpose stays there.
    if (before.current instanceof HTMLElement && (activeElement === document.body || list?.contains(activeElement))) before.current.focus({ preventScroll: true });
    before.current = null;
  }, [tab, isPinned]);
  return head;
}
