// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The session file panel's installation (R13b), run by islands/index.tsx in place of file-panel.js: the panel's
// state is reset and the viewers get the hooks only index.html has. (The names the script declared, as page globals,
// are the tests': testing/page-names/views/files/file-panel-install.ts.) Nothing is looked up in the page here:
// the shell (app/shell/status-bar.ts) calls initFilePanel() once the body is parsed.
import { setViewerPageHooks } from '../viewer/page-hooks';
import { page } from './file-panel-page';
import { applyBrowserFileAction, canManageBrowserEntry, forgetFilePanelState, resetFilePanel } from './file-panel';
import { onSessionForgotten } from '../projects/helpers-island';

/** Reset the panel and give the viewers the index page's hooks. */
export function installFilePanel(): void {
  resetFilePanel();
  // What the viewers call that only index.html has (the file window never runs this install).
  setViewerPageHooks({ ...page.indexHooks(), applyBrowserFileAction, canManageBrowserEntry });
  // A session whose terminal is destroyed takes its panel's tabs with it.
  onSessionForgotten(forgetFilePanelState);
}
