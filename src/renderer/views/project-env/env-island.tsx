// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Preload tab: renderEnvTab(project, body), which the project page calls when the tab shows (imported by it). Each
// call draws the tab anew in `body` (the legacy innerHTML): a root left from before, whose DOM another tab may have
// replaced since, is dropped first. (Its name on a test page is testing/page-names/views/project-env/env-island.ts.)
import * as React from 'react';
import { isMounted, mountIsland, unmountIsland } from '../../app/mount';
import { EnvTab } from './EnvTab';
import type { Project } from './EnvTab';

let draws = 0;

export function renderEnvTab(project: Project, body: HTMLElement): void {
  if (isMounted(body)) {
    try { unmountIsland(body, { sync: true }); } catch { /* its DOM was replaced by another tab */ }
  }
  body.replaceChildren();
  mountIsland(body, <EnvTab key={++draws} project={project} body={body} />, { sync: true });
}

export function installEnvTab(): void {
  // Nothing to start: the entry of the page keeps the call.
}
