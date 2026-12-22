// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The page globals of views/new-project/island.ts (legacy projects-view.js: showNewProjectDialog and slugifyClient), for
// the tests that drive a page by them (testing/page-names/README.md).
import { showNewProjectDialog } from '../../../../src/renderer/views/new-project/NewProjectDialog';
import { slugifyClient } from '../../../../src/renderer/views/new-project/new-project-controller';
import { pageWindow } from '../../publish';

export function installNewProjectDialog(target: Record<string, unknown> = pageWindow()): void {
  target.showNewProjectDialog = showNewProjectDialog;
  target.slugifyClient = slugifyClient;
}
