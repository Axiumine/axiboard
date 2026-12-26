// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The page global of views/git-changes/island.tsx: renderProjectGitTab (the Changes view of a project's Git tab, React;
// the golden tests drive the tab through it), for the tests that drive a page by it (testing/page-names/README.md).
import { renderProjectGitTab } from '../../../../src/renderer/views/git-changes/GitChangesView';
import { pageWindow } from '../../publish';

export function installGitChanges(target: Record<string, unknown> = pageWindow()): void {
  target.renderProjectGitTab = renderProjectGitTab;
}
