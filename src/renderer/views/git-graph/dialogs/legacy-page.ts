// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// For golden tests that load a legacy page (testing/golden): git-graph-dialogs.js
// is gone from the page, so the dialogs the other views open by name
// (gitGraphOpenDialog, gitGraphConfirmDestructive...) are dialogs.ts's. The
// functions run in the Node realm and read `window`, `document` and
// window.api at call time, which renderReact points at the page's env.
import { GIT_GRAPH_DIALOGS_GLOBALS, GIT_GRAPH_DIALOGS_VALUES } from '../../../../../testing/page-names/views/git-graph/dialogs/island';

/** Publishes the dialogs in `win` (a window of testing/golden), as installGitGraphDialogs does in the app. */
export function installGitGraphDialogsIn(win: object): void {
  Object.assign(win, GIT_GRAPH_DIALOGS_GLOBALS, GIT_GRAPH_DIALOGS_VALUES);
}
