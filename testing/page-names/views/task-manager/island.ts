// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The page globals of views/task-manager/island.tsx: openProcessViewer (with the sidebar's reveal) and
// closeProcessViewer, which app.js, nav-back.js and the status bar called by name, for the tests that drive a page by
// them (testing/page-names/README.md).
import { processViewerMain } from '../../../../src/renderer/views/task-manager/island';
import { pageWindow } from '../../publish';

export function installProcessViewerIsland(target: Record<string, unknown> = pageWindow()): void {
  const viewer = processViewerMain();
  if (!viewer) return;
  target.openProcessViewer = viewer.open;
  target.closeProcessViewer = viewer.close;
}
