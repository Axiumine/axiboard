// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The root of a project page's tab that is drawn anew at each show (Activity, Factory). A root left from before, whose DOM
// another tab may have replaced since, is dropped first; so is the root of the body the page left behind when it drew its
// body anew: the page gives a new one at a full redraw, and the old root would keep working in it.
import type { ReactElement } from 'react';
import { isMounted, mountIsland, unmountIsland } from './mount';

/** Draws in `body` what `tab` makes; `key` is new at every call, so nothing of the last draw stays. */
type DrawTab = (projectId: string, body: HTMLElement, tab: (key: number) => ReactElement) => void;

/** One tab's own drawer: it remembers the body each project's tab was last drawn in. */
export function tabDrawer(): DrawTab {
  let draws = 0;
  const lastBody = new Map<string, HTMLElement>();
  return (projectId, body, tab) => {
    const old = lastBody.get(projectId);
    if (old && old !== body && !old.isConnected && isMounted(old)) unmountIsland(old);
    lastBody.set(projectId, body);
    if (isMounted(body)) {
      try {
        unmountIsland(body, { sync: true });
      } catch {
        /* its DOM was replaced by another tab */
      }
    }
    body.replaceChildren();
    mountIsland(body, tab(++draws), { sync: true });
  };
}
