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
import { present } from '../../../common/present';

/** A diff view of the editor bundle (a merge view, or the unified one), as the panel uses it. */
export interface DiffView {
  dom: HTMLElement;
  destroy(): void;
  /** An editor's text: a side by side view has none of its own. */
  state?: { doc: { toString(): string } };
  /** The editable side of a side by side view. */
  b?: DiffView;
}

/** The editor's cmGetText, given a diff view: it takes every view of its own, which these are. */
type ReadText = { read(view: DiffView | null | undefined): string }['read'];

/** A session as the shell keeps it, as far as the panel reads it. */
interface SessionLike {
  sessionId: string;
  projectPath?: unknown;
}
interface OpenSessionLike {
  session?: SessionLike;
  fitAddon?: { fit(): void };
}
/** The shell's maps, read as far as the panel needs. */
const openEntries = (): Map<string, OpenSessionLike> => openSessions;
const pendingEntries = (): Map<string, OpenSessionLike> => pendingSessions;

export const page = {
  /** What the viewers call that only index.html has and the Files tab and the git tab define (installFilePanel hands it to them). */
  indexHooks: (): ViewerPageHooks => ({
    applyProjectFileAction,
    projectTreeReveal,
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
  projectTreeReveal: (tab: Parameters<typeof projectTreeReveal>[0]): (() => unknown) | null => projectTreeReveal(tab),
  // The diff views are the editor bundle's (a classic script: importing them would put a second CodeMirror in the page).
  createMergeViewer: (parent: HTMLElement, oldContent: string, newContent: string, filePath: string): DiffView => editor.createMergeViewer(parent, oldContent, newContent, filePath),
  createUnifiedMergeViewer: (parent: HTMLElement, oldContent: string, newContent: string, filePath: string): DiffView => editor.createUnifiedMergeViewer(parent, oldContent, newContent, { filename: filePath }),
  /** A diff editor's text with its file's line breaks (CRLF stays CRLF). */
  diffEditorText: (view: DiffView): string => {
    const getText: ReadText | null = editorGlobal('cmGetText');
    return getText ? getText(view) : present(view.state, 'text of the diff').doc.toString();
  },
  /** The session as the shell knows it: open, listed or pending. */
  session(sessionId: string): SessionLike | null {
    let session: SessionLike | null | undefined = openEntries().get(sessionId)?.session;
    if (!session) session = sessionMap().get(sessionId);
    if (!session) session = pendingEntries().get(sessionId)?.session;
    return session || null;
  },
  /** The terminal of an open session, to refit. */
  terminalOf(sessionId: string): { fit(): void } | null {
    return openEntries().get(sessionId)?.fitAddon || null;
  },
};
