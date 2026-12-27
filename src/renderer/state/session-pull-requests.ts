// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The pull requests of the sessions (src/main/app/session-pull-requests-wiring.ts),
// kept in the page so that a row's mark, its menu and the groups of "Next step"
// can be drawn without waiting.
import { useSyncExternalStore } from 'react';
import type { SessionPullRequest } from '../../../shared/src/session-next-step';
import { ObservableValue } from './observable';

export const sessionPullRequests = new ObservableValue<Partial<Record<string, SessionPullRequest[]>>>({});

const NONE: readonly SessionPullRequest[] = [];

export function pullRequestsOf(sessionId: string): readonly SessionPullRequest[] {
  return sessionPullRequests.get()[sessionId] ?? NONE;
}

/** `sessionId`: a mark drawn once (an Overview card's) gives a function, asked each time for the id its session has then. */
export function useSessionPullRequests(sessionId: string | (() => string)): readonly SessionPullRequest[] {
  const read = (): readonly SessionPullRequest[] => pullRequestsOf(typeof sessionId === 'function' ? sessionId() : sessionId);
  return useSyncExternalStore((listener) => sessionPullRequests.subscribe(listener), read, read);
}

/** The lists as they were when nothing of a session changed: a mark is then not drawn again. */
function keepingSame(next: Record<string, SessionPullRequest[]>): Record<string, SessionPullRequest[]> {
  const before = sessionPullRequests.get();
  return Object.fromEntries(
    Object.entries(next).map(([id, list]) => {
      const old = before[id];
      return [id, old && JSON.stringify(old) === JSON.stringify(list) ? old : list];
    }),
  );
}

/** Reads them now and at each change, and calls `redraw` once they are here: a list may group by them. */
export function followSessionPullRequests(redraw: () => void): void {
  const load = async (): Promise<void> => {
    try {
      const answer = await window.api.getSessionPullRequests();
      if ('error' in answer) return;
      sessionPullRequests.set(keepingSame(answer.bySession));
      redraw();
    } catch {
      /* what there is stays */
    }
  };
  window.api.onSessionPullRequestsChanged(() => {
    void load();
  });
  void load();
}
