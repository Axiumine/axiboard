// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Queue tab: renderMergeQueueTab(project, body), which the project page calls when the tab shows (through lazy,
// in shell-page.ts). Each call draws the tab anew in `body` (app/tab-drawer.ts).
import { tabDrawer } from '../../app/tab-drawer';
import type { PProject } from '../projects/types';
import { QueueTab } from './QueueTab';

const draw = tabDrawer();

export function renderMergeQueueTab(project: PProject, body: HTMLElement): void {
  draw(project.id, body, (key) => <QueueTab key={key} project={project} body={body} />);
}
