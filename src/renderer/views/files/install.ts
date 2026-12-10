// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Files tab's and the note panel's installation (R13b), run by islands/index.tsx in place of files-view.js,
// files-list.js and note-panel.js: the tab's controls bind once the body is parsed (nothing is looked up at
// load). (The names those scripts declared, as page globals, are the
// tests': testing/page-names/views/files/install.ts.)
import { initFilesView } from './files-view';

/** Start the Files tab's controls. */
export function installFiles(): void {
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', initFilesView, { once: true });
  else initFilesView();
}

/** The note panel has nothing to start: the entry of the page keeps the call where note-panel.js was. */
export function installNotePanel(): void {}
