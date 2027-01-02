// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Workboard tab: renderWorkboardTab(project, body), which the project page calls when the tab shows (through lazy, in
// shell-page.ts). It stays as it is when the page is drawn again around it: where the board is looked at, and what is being
// written on it, would be lost.
import { mountIsland, unmountIsland } from '../../app/mount';
import type { PProject } from '../projects/types';
import { WorkboardTab } from './WorkboardTab';

let shownIn: HTMLElement | null = null;

/** Called once the page is drawn: the page of another tab, or project, has a body of its own. */
export function leaveWorkboardTab(): void {
  if (!shownIn || shownIn.isConnected) return;
  unmountIsland(shownIn);
  shownIn = null;
}

export function renderWorkboardTab(project: PProject, body: HTMLElement): void {
  shownIn = body;
  mountIsland(body, <WorkboardTab key={project.id} project={project} body={body} />);
}
