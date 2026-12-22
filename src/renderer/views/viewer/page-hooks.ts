// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the viewers call that only index.html has. The viewers run in index.html and in the file
// window (islands/file-window.tsx, a bundle of its own: views/viewer/install + file-window +
// terminal-zoom). The project's Files tab, the session file panel and the git tab are not in that
// window, and importing them here would pull them into its bundle. So index.html's installs
// (views/files/file-panel-install.ts, views/viewer/install.ts) fill these hooks with the real
// functions, and the viewers call a hook only when it is set: in the file window none is, as none of
// the old bare names was defined there. Called when used, never at import.
import type { EditorTabData } from './editor-tab-data';
import type { FileEntryAnswer } from '../../../common/ipc/types';

/** What a file action made (main's manageProjectEntry result). */
type FileActionResult = FileEntryAnswer;

export interface ViewerPageHooks {
  /** The project Files tab's refresh after a file action (project-files/files-tab.tsx). */
  applyProjectFileAction?: (result: FileActionResult) => unknown;
  /** The session file browser's refresh after a file action (files/file-panel.tsx). */
  applyBrowserFileAction?: (result: FileActionResult) => unknown;
  /** Whether the browser may rename/trash an entry now (false while a diff of it is open). */
  canManageBrowserEntry?: (root: string, relativePath: string) => boolean;
  /** Reveal in the project's Files tab; the function that undoes it, or null (files-tab.tsx). */
  projectTreeReveal?: (tab: { path: string; data?: EditorTabData }) => (() => unknown) | null;
  /** The git tab's confirm dialog (git-workspace/workspace.ts). */
  gitChangesConfirm?: (options: { title: string; detail: string; confirm: string }) => Promise<boolean>;
  /** Write the pending drafts at once: false when one could not be kept (viewer-panel.ts). */
  flushViewerDrafts?: () => boolean;
}

export const viewerPageHooks: ViewerPageHooks = {};

/** Set the hooks an install of index.html provides. */
export function setViewerPageHooks(hooks: ViewerPageHooks): void {
  Object.assign(viewerPageHooks, hooks);
}
