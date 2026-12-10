// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The project Files tab (legacy project-files-view.js, now files-tab.ts): installing it binds its listener for the main
// window's view (once for a window). (The names the old file declared, which the tests still drive a page by, are
// testing/page-names/views/project-files/island.ts.)
import * as tab from './files-tab';

/** project-files-view.js's listener for the main window's view (once for a window). */
export function installProjectFilesTab(): void {
  tab.bindProjectWindowStorage();
}
