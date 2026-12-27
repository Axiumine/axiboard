// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The sessions set aside until later (src/main/app/session-later-wiring.ts),
// kept in the page so that the lists can leave them out as they are drawn. The
// main process says when one is back: nothing here looks at the clock.
import { useSyncExternalStore } from 'react';
import type { SetAside } from '../../common/ipc/session-later-api';
import { ObservableValue } from './observable';

export const sessionsLater = new ObservableValue<{ isOn: boolean; bySession: Partial<Record<string, SetAside>> }>({ isOn: false, bySession: {} });

/** Until when a session is set aside, and why; undefined for one that is not. */
export function laterOf(sessionId: string): SetAside | undefined {
  return sessionsLater.get().bySession[sessionId];
}

export const isSetAside = ({ sessionId }: { sessionId: string }): boolean => laterOf(sessionId) !== undefined;

/** The sessions of a list that are set aside, the first to come back first. */
export function setAsideIn<S extends { sessionId: string }>(sessions: readonly S[]): S[] {
  const aside = sessions.flatMap((session) => {
    const later = laterOf(session.sessionId);
    return later ? [{ session, until: later.until }] : [];
  });
  return aside.toSorted((a, b) => a.until.localeCompare(b.until)).map(({ session }) => session);
}

/** `sessionId`: a mark drawn once (an Overview card's) gives a function, asked each time for the id its session has then. */
export function useLater(sessionId: string | (() => string)): SetAside | undefined {
  const read = (): SetAside | undefined => laterOf(typeof sessionId === 'function' ? sessionId() : sessionId);
  return useSyncExternalStore((listener) => sessionsLater.subscribe(listener), read, read);
}

/** Reads them now and at each change, and calls `redraw` once they are here. */
export function followSessionsLater(redraw: () => void): void {
  const load = async (): Promise<void> => {
    try {
      const { isOn, bySession } = await window.api.getSessionsLater();
      sessionsLater.set({ isOn, bySession });
      redraw();
    } catch {
      /* what there is stays */
    }
  };
  window.api.onSessionsLaterChanged(() => {
    void load();
  });
  void load();
}
