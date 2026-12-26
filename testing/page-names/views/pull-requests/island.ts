// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The page global of views/pull-requests/island.ts: renderProjectPullRequestsTab, the Git workspace's entry (the golden
// flows drive the tab through it), for the tests that drive a page by it (testing/page-names/README.md).
import { renderProjectPullRequestsTab } from '../../../../src/renderer/views/pull-requests/tab';
import { pageWindow } from '../../publish';

export function installPullRequestsIsland(target: Record<string, unknown> = pageWindow()): void {
  target.renderProjectPullRequestsTab = renderProjectPullRequestsTab;
}
