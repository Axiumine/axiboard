// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Activity tab: renderActivityTab(project, body, onLeave), which the project page calls when the tab shows (through lazy, in
// shell-page.ts). Each call draws the tab anew in `body`: a root left from before, whose DOM another tab may have replaced since,
// is dropped first; so is the root of the body the page left behind when it drew its body anew.
import { isMounted, mountIsland, unmountIsland } from '../../app/mount';
import type { PProject } from '../projects/types';
import { ActivityTab } from './ActivityTab';

let draws = 0;
/** The body each project's tab was last drawn in: the page gives a new one at a full redraw, and the old root would keep reading in it. */
const lastBody = new Map<string, HTMLElement>();

export function renderActivityTab(project: PProject, body: HTMLElement, onLeave: () => void): void {
  const old = lastBody.get(project.id);
  if (old && old !== body && !old.isConnected && isMounted(old)) unmountIsland(old);
  lastBody.set(project.id, body);
  if (isMounted(body)) {
    try { unmountIsland(body, { sync: true }); } catch { /* its DOM was replaced by another tab */ }
  }
  body.replaceChildren();
  mountIsland(body, <ActivityTab key={++draws} project={project} body={body} onLeave={onLeave} />, { sync: true });
}
