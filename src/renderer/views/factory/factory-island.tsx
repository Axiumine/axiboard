// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Factory tab: renderFactoryTab(project, body), which the project page calls when the tab shows (through lazy, in
// shell-page.ts). Each call draws the tab anew in `body` (app/tab-drawer.ts).
import { tabDrawer } from '../../app/tab-drawer';
import type { PProject } from '../projects/types';
import { FactoryTab } from './FactoryTab';

const draw = tabDrawer();

export function renderFactoryTab(project: PProject, body: HTMLElement): void {
  draw(project.id, body, (key) => <FactoryTab key={key} project={project} body={body} />);
}
