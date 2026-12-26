// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The page globals of views/files/install.ts (files-view.js's and note-panel.js's names), for the tests that drive a
// page by them (testing/page-names/README.md). files-list.js's names were never published.
import { withReveal } from '../../../../src/renderer/views/sidebar/reveal';
import {
  applyFilesViewFileAction, loadFiles, openDroppedFiles, openFileHere, openFileInWindow, renderFiles,
  restoreFilesEditor,
} from '../../../../src/renderer/views/files/files-view';
import { openProjectNote, renderNoteWindow } from '../../../../src/renderer/views/files/note-panel';
import { pageWindow } from '../../publish';

type Target = Record<string, unknown>;

/** The Files tab's globals. */
export function installFiles(target: Target = pageWindow()): void {
  target.loadFiles = loadFiles;
  target.renderFiles = renderFiles;
  target.restoreFilesEditor = restoreFilesEditor;
  target.openFileHere = withReveal('openFileHere', openFileHere);
  target.openFileInWindow = openFileInWindow;
  target.openDroppedFiles = openDroppedFiles;
  target.applyFilesViewFileAction = applyFilesViewFileAction;
}

/** The project note panel's globals. */
export function installNotePanel(target: Target = pageWindow()): void {
  target.openProjectNote = openProjectNote;
  target.renderNoteWindow = renderNoteWindow;
}
