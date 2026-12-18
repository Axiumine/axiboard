// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Factory tab: renderFactoryTab(project, body), which the project page calls when the tab shows (through lazy, in
// shell-page.ts). Each call draws the tab anew in `body`: a root left from before, whose DOM another tab may have
// replaced since, is dropped first.
import { isMounted, mountIsland, unmountIsland } from '../../app/mount';
import type { PProject } from '../projects/types';
import { FactoryTab } from './FactoryTab';

let draws = 0;

export function renderFactoryTab(project: PProject, body: HTMLElement): void {
  if (isMounted(body)) {
    try { unmountIsland(body, { sync: true }); } catch { /* its DOM was replaced by another tab */ }
  }
  body.replaceChildren();
  mountIsland(body, <FactoryTab key={++draws} project={project} body={body} />, { sync: true });
}
