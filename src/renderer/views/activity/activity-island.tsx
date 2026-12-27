// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Activity tab: renderActivityTab(project, body, onLeave), which the project page calls when the tab shows (through lazy, in
// shell-page.ts). Each call draws the tab anew in `body` (app/tab-drawer.ts).
import { tabDrawer } from '../../app/tab-drawer';
import type { PProject } from '../projects/types';
import { ActivityTab } from './ActivityTab';

const draw = tabDrawer();

export function renderActivityTab(project: PProject, body: HTMLElement, onLeave: () => void): void {
  draw(project.id, body, (key) => <ActivityTab key={key} project={project} body={body} onLeave={onLeave} />);
}
