// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Pull Requests tab (R10a, R10b): renderProjectPullRequestsTab, the Git workspace's entry, is imported by its
// callers (the golden flows drive it by its name on a test page: testing/page-names/views/pull-requests/island.ts); the
// helpers the Actions tab borrows (prTabState, prRelative...) are imported by views/actions/page-deps.ts.
// The window's focus listener of the legacy view is installed here: a module touches no page global at its top level.
import { installPullRequestsFocus } from './tab';

export function installPullRequestsIsland(): void {
  installPullRequestsFocus();
}
