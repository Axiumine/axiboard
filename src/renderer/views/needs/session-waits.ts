// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Whether a session waits for the user, as “Needs you” in the sidebar reads it (use-every-need.ts): from the source
// `waiting` of all the projects. The attention mark goes as soon as the session is looked at; the request stays.
import { useEffect, useSyncExternalStore } from 'react';
import { EVERYWHERE } from '../../../../shared/src/overview/everywhere';
import { tickOf } from '../../../../shared/src/overview/source-store';
import type { WaitingItem } from '../../../../shared/src/overview/sources-sessions';
import { valueOf } from '../../../../shared/src/overview/view-state';
import { optionalApi } from '../../state/optional-api';
import { sourcesOf } from '../overview/source-store';

/** How often a Chat reads again: a request answered in the terminal may be followed by another. */
const LOOK_MS = 2000;

const store = () => sourcesOf(EVERYWHERE);

/** What a session waits for, as last read; a permission first, as it can be answered here. */
export function waitOf(sessionId: string): WaitingItem | undefined {
  const mine = (valueOf(store().answers().waiting)?.value.items ?? []).filter((item) => item.sessionId === sessionId);
  return mine.find((item) => item.kind === 'permission') ?? mine[0];
}

/** Reads it again now. */
export function lookAtWaits(): void {
  store().changed(['waiting']);
}

/** Keeps what the sessions wait for up to date and tells `listener` of each change, until the function it gives back. */
export function watchWaits(listener: () => void): () => void {
  const viewer = Symbol('waits');
  const unsubscribe = store().subscribe(listener);
  store().show(viewer, ['waiting']);
  const tick = setInterval(() => store().tick(), tickOf(['waiting']));
  const unheard = optionalApi()?.onOverviewSourceChanged?.((_project, sources) => store().changed(sources));
  const onVisibility = (): void => {
    if (document.visibilityState === 'visible') store().back();
  };
  document.addEventListener('visibilitychange', onVisibility);
  return () => {
    clearInterval(tick);
    document.removeEventListener('visibilitychange', onVisibility);
    unheard?.();
    unsubscribe();
    store().leave(viewer);
  };
}

/** What the session of a Chat waits for, read often while the Chat is there. */
export function useSessionWait(sessionId: string): WaitingItem | undefined {
  useEffect(() => {
    const timer = window.setInterval(lookAtWaits, LOOK_MS);
    return () => window.clearInterval(timer);
  }, []);
  return useSyncExternalStore(watchWaits, () => waitOf(sessionId));
}
