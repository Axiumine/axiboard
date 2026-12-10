// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Task Manager's islands: in index.html the body of #process-viewer, and processViewerMain(), which opens and
// closes it for the app shell, nav-back.ts and the status bar (their names on a test page are
// testing/page-names/views/task-manager/island.ts); in task-manager.html the whole window (TaskManagerWindow).
import * as React from 'react';
import { withReveal } from '../sidebar/reveal';
import { mountIsland } from '../../app/mount';
import { ProcessViewerBody, setupProcessViewer } from './ProcessViewer';
import { TaskManagerWindow } from './TaskManager';

let processViewer: { open(): void; close(): void } | null = null;

/** The main window's process viewer (open is openProcessViewer with the sidebar's reveal, as published; close is closeProcessViewer), or null before it is set up. */
export function processViewerMain(): { open(): void; close(): void } | null {
  return processViewer;
}

/** index.html: the viewer set up at once, its body drawn when it is first opened. */
export function installProcessViewerIsland(): void {
  const body = document.getElementById('process-viewer-body');
  if (!body) return;
  const { controller } = setupProcessViewer();
  processViewer = { open: withReveal('openProcessViewer', () => controller.openViewer()), close: () => controller.closeViewer() };
  mountIsland(body, <ProcessViewerBody controller={controller} />, { sync: true });
}

/** task-manager.html: the window, its host and its loop. */
export function installTaskManagerWindow(): void {
  const body = document.getElementById('process-viewer-body');
  if (body) mountIsland(body, <TaskManagerWindow />);
}
