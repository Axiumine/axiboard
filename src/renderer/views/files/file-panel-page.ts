// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the session file panel (file-panel.tsx) reaches outside itself, always when it is called,
// never at load: the viewers (EditorTabs, ViewerPanel, the file entry helpers, flashButtonText), the
// Files tab's reveal, the editor bundle's diff views, and the app's session maps. By import, since
// R23: this module is index.html's (the panel runs only there). `page` is the panel's one boundary:
// the tests that stub the page's globals on a vm window or a jsdom page replace its members with the
// window-reading twin (testing/golden/r13b/file-panel-page-window.ts: Object.assign(page, windowPage)).
import { EditorTabs, editorProjectName, editorProjectRoot, editorRelativePath } from '../viewer/editor-tabs';
import { bindFileEntryMenu, openUnsupportedFile, projectEntryPath, remapFileActionPath, remapFileActionRelative } from '../viewer/file-actions';
import type { FileActionChange, FileEntry } from '../viewer/file-actions';
import { ViewerPanel, flushViewerDrafts } from '../viewer/viewer-panel';
import { flashButtonText } from '../viewer/viewer-toolbar';
import { applyProjectFileAction, projectTreeReveal } from '../project-files/files-tab';
import { gitChangesConfirm } from '../git-workspace/workspace';
import type { ViewerPageHooks } from '../viewer/page-hooks';
import { editor, editorGlobal } from '../../editor/factories';
import { openSessions, pendingSessions, sessionMap } from '../../app/shell/state';

/** A diff view of the editor bundle (a merge view, or the unified one), as the panel uses it. */
export interface DiffView {
  dom: HTMLElement;
  destroy(): void;
  state: { doc: { toString(): string } };
  /** The editable side of a side by side view. */
  b?: DiffView;
}

/** A session as the shell keeps it, as far as the panel reads it. */
interface SessionLike { projectPath?: string }
interface OpenSessionLike { session?: SessionLike; fitAddon?: { fit(): void } }

export const page = {
  /** What the viewers call that only index.html has and the Files tab and the git tab define (installFilePanel hands it to them). */
  indexHooks: (): ViewerPageHooks => ({
    applyProjectFileAction,
    projectTreeReveal: projectTreeReveal as ViewerPageHooks['projectTreeReveal'],
    gitChangesConfirm,
  }),
  editorTabs: (): typeof EditorTabs => EditorTabs,
  viewerPanel: (): typeof ViewerPanel => ViewerPanel,
  projectEntryPath: (root: string, relativePath?: string): string => projectEntryPath(root, relativePath),
  remapFileActionPath: (value: string | null | undefined, change: FileActionChange): string | null | undefined => remapFileActionPath(value, change),
  remapFileActionRelative: (root: string, relativePath: string | null | undefined, change: FileActionChange): string | null | undefined => remapFileActionRelative(root, relativePath, change),
  openUnsupportedFile: (result: { code?: string } | null | undefined, filePath: string, projectRoot?: string): Promise<boolean> => openUnsupportedFile(result, filePath, projectRoot),
  bindFileEntryMenu: (row: HTMLElement, root: string, entry: FileEntry, open?: () => unknown): void => bindFileEntryMenu(row, root, entry, open),
  editorProjectName: (filePath: string): string => editorProjectName(filePath),
  editorProjectRoot: (filePath: string): { root: string } | null => editorProjectRoot(filePath),
  editorRelativePath: (root: string | null | undefined, filePath: string): string | null => editorRelativePath(root, filePath),
  flashButtonText: (button: HTMLElement, text: string): void => flashButtonText(button, text),
  /** What is typed in every viewer goes into the drafts now; false when one could not be written. */
  flushViewerDrafts: (): boolean => flushViewerDrafts(),
  /** Reveal in Explorer View of the project's Files tab (a session window has none: it answers null). */
  projectTreeReveal: (tab: { path: string; data?: unknown }): (() => void) | null => projectTreeReveal(tab as Parameters<typeof projectTreeReveal>[0]) as (() => void) | null,
  // The diff views are the editor bundle's (a classic script: importing them would put a second CodeMirror in the page).
  createMergeViewer: (parent: HTMLElement, oldContent: string, newContent: string, filePath: string): DiffView => editor.createMergeViewer(parent, oldContent, newContent, filePath) as unknown as DiffView,
  createUnifiedMergeViewer: (parent: HTMLElement, oldContent: string, newContent: string, filePath: string): DiffView => editor.createUnifiedMergeViewer(parent, oldContent, newContent, filePath) as unknown as DiffView,
  /** A diff editor's text with its file's line breaks (CRLF stays CRLF). */
  diffEditorText: (view: DiffView): string => {
    const getText = editorGlobal('cmGetText');
    return getText ? getText(view as unknown as Parameters<typeof getText>[0]) : view.state.doc.toString();
  },
  /** The session as the shell knows it: open, listed or pending. */
  session(sessionId: string): SessionLike | null {
    let session: SessionLike | null | undefined = (openSessions.get(sessionId) as OpenSessionLike | undefined)?.session;
    if (!session) session = sessionMap().get(sessionId) as SessionLike | undefined;
    if (!session) session = (pendingSessions.get(sessionId) as OpenSessionLike | undefined)?.session;
    return session || null;
  },
  /** The terminal of an open session, to refit. */
  terminalOf(sessionId: string): { fit(): void } | null {
    return (openSessions.get(sessionId) as OpenSessionLike | undefined)?.fitAddon || null;
  },
};
