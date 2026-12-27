// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { useCallback, useEffect, useState } from 'react';
import { Alert } from 'react-native';
import { create } from 'zustand';

import { titleOf } from '@/sessions/titles';
import { openWindow } from './open';

// Sessions in windows of their own (SessionWindow), one window each.

export const OPEN_ALL = 'Open the sessions shown here, each in a window of its own';

/** More windows than this at once are asked about first, as on the desktop. */
const ASK_OVER = 6;

// The sessions that have a window. On Android every window is this app, and
// opening one again makes another; on a computer each is a page apart, so this
// stays empty, and the shell brings the window there is to the front.
const useOpened = create<{ ids: readonly string[] }>(() => ({ ids: [] }));

/** This window shows `sessionId`. */
export function useSessionInWindow(sessionId: string): void {
  useEffect(() => {
    useOpened.setState(({ ids }) => ({ ids: [...ids, sessionId] }));
    return () =>
      useOpened.setState(({ ids }) => {
        const at = ids.indexOf(sessionId);
        return { ids: ids.filter((_, index) => index !== at) };
      });
  }, [sessionId]);
}

export function openSessionWindow(sessionId: string): void {
  openWindow({ kind: 'session', sessionId }, titleOf(sessionId));
}

/** Each of these sessions in a window of its own. */
export function openSessionWindows(ids: readonly string[]): void {
  const open = () => {
    for (const id of ids) openSessionWindow(id);
  };
  if (ids.length <= ASK_OVER) {
    open();
    return;
  }
  Alert.alert(`Open ${ids.length} sessions, each in a window of its own?`, undefined, [
    { text: 'Cancel', style: 'cancel' },
    { text: 'Open', onPress: open },
  ]);
}

const same = (a: readonly string[], b: readonly string[]) => a.length === b.length && a.every((id, index) => id === b[index]);

/** The sessions a list shows, for the button beside it: what the list tells, and those with no window yet. */
export function useShownSessions(): { toOpen: string[]; onShown: (ids: readonly string[]) => void } {
  const [shown, setShown] = useState<readonly string[]>([]);
  const opened = useOpened((s) => s.ids);
  const onShown = useCallback((ids: readonly string[]) => setShown((now) => (same(now, ids) ? now : ids)), []);
  return { toOpen: shown.filter((id) => !opened.includes(id)), onShown };
}
