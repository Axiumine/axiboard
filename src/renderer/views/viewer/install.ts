// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The viewers' installation (R4), run by the islands bundles of index.html and file-window.html in place of
// viewer-panel.js, viewer-toolbar.js, editor-tabs.js, json-reader.js and file-actions.js: the page hooks and the
// keydown listeners those scripts bound when they loaded. (The names they declared, as page globals, are the tests':
// testing/page-names/views/viewer/install.ts.)
import { installViewerPanelEvents, flushViewerDrafts } from './viewer-panel';
import { setViewerPageHooks } from './page-hooks';
import { installViewerToolbarKeys } from './viewer-toolbar';

/** The page hooks, then the keydown listeners viewer-toolbar.js and viewer-panel.js bound when they loaded, in that order. */
export function installViewer(): void {
  // Both windows: the editor tabs flush the drafts before they open a tab in a window of its own.
  setViewerPageHooks({ flushViewerDrafts });
  installViewerToolbarKeys();
  installViewerPanelEvents();
}
