// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The file tabs of a session in the panel: one EditorTabs per session, each tab
// a ViewerPanel, made when first needed and filled when first shown.
import { alertOnTarget } from '../../ui/overlay-target';
import { present } from '../../../common/present';
import type { EditorTab as ViewerTab, EditorTabs as ViewerTabs } from '../viewer/editor-tabs';
import type { ViewerPanel } from '../viewer/viewer-panel';
import { getProjectPathForSession, loadProjectDirectory, renderProjectBrowser, selectBrowserFile, syncProjectPath, toggleProjectBrowser } from './file-panel-browser';
import { hidePanel, newSessionHost, showPanel, view } from './file-panel-skeleton';
import { api, calls, currentPanel, fileTabsKey, readPanelFile, sessionIdForState } from './file-panel-store';
import type { PanelFileData } from './file-panel-store';
import type { SessionState } from './file-panel-types';

/** A tab of the panel, and its tabs: the viewer of each is a ViewerPanel. */
type EditorTab = ViewerTab<ViewerPanel>;
type EditorTabs = ViewerTabs<ViewerPanel>;

/** A tab of a session's files, with what the panel keeps on it. */
export type FileTab = EditorTab & { pending?: PanelFileData | null; loading?: Promise<void> | null };

/** `currentTab` is the file at `filePath`; the same object while it stays that one. */
export function showingFile(state: SessionState, filePath: string): void {
  if (state.currentTab?.type !== 'file' || state.currentTab.filePath !== filePath) {
    state.currentTab = { type: 'file', filePath };
  }
}

/** The session's file tabs, with those it had open when the app last closed. */
export function fileEditors(sessionId: string, state: SessionState): EditorTabs {
  if (state.editors) return state.editors;
  const idNow = (): string => String(sessionIdForState(state, sessionId));
  const host = newSessionHost();
  state.editorHost = host;
  const { page } = calls();
  const Tabs = page.editorTabs();
  const Viewer = page.viewerPanel();
  const editors: EditorTabs = new Tabs(host, {
    storageKey: fileTabsKey(sessionId),
    createPanel: (element, tab, shared) =>
      new Viewer(element, {
        ...shared,
        history: shared.history,
        copyPath: true,
        language: 'auto',
        storageKey: 'markdownPreviewMode',
        previewByDefault: true,
        onSave: (filePath, content, options) => api().saveFileForPanel(filePath, content, options),
        onPopOut: () => {
          void state.editors?.openInWindow(tab);
        },
        onClose: () => {
          void state.editors?.close(tab);
        },
        // Go to Definition into another file: in a tab of its own.
        openFile: (filePath, at) => calls().openFileInPanel(idNow(), filePath, at),
      }),
    onSelect: (tab) => selectFileTab(state, tab),
    projectName: (tab) => page.editorProjectName(tab.path),
    // A file of no project's folders is relative to the session's.
    rootFor: (tab) => page.editorProjectRoot(tab.path)?.root || getProjectPathForSession(idNow()) || null,
    treeReveal: (tab) => sessionTreeReveal(state, tab),
    onActivate: (tab) => {
      tabActivated(state, idNow, tab);
    },
    onRemove: (tab) => {
      tabRemoved(state, idNow, tab);
    },
    // The last file closed: the explorer stays, if it is open.
    onEmpty: () => {
      if (state.currentTab?.type !== 'diff') closeEmptyPanel(idNow(), state);
    },
  });
  state.editors = editors;
  return editors;
}

function tabActivated(state: SessionState, idNow: () => string, tab: EditorTab | null): void {
  if (!tab || state.currentTab?.type === 'diff') return;
  showingFile(state, tab.path);
  selectBrowserFile(idNow(), state, tab.path);
}

/** The explorer's mark goes with the tab of the file it marks. */
function tabRemoved(state: SessionState, idNow: () => string, tab: EditorTab): void {
  if (state.selectedPath && calls().page.projectEntryPath(state.projectPath, state.selectedPath) === tab.path) {
    state.selectedPath = '';
    renderProjectBrowser(idNow());
  }
}

/**
 * Reveal in Explorer View for a session's tab: its file browser when the file
 * is in the session's folder, else the project's Files tab; null for neither.
 */
function sessionTreeReveal(state: SessionState, tab: EditorTab): (() => unknown) | null {
  const sessionId = sessionIdForState(state, currentPanel.sessionId);
  const root = sessionId ? getProjectPathForSession(sessionId) : '';
  const rel = root ? calls().page.editorRelativePath(root, tab.path) : null;
  if (rel === null) return calls().page.projectTreeReveal(tab);
  return () => {
    void revealInSessionBrowser(state, tab, rel);
  };
}

/** The session's file browser, open, with the file's folders open, its row selected and in sight. */
async function revealInSessionBrowser(state: SessionState, tab: EditorTab, relativePath: string): Promise<void> {
  await state.editors?.select(tab);
  const sessionId = sessionIdForState(state, currentPanel.sessionId);
  if (!sessionId || currentPanel.sessionId !== sessionId) return;
  if (!state.explorerVisible) toggleProjectBrowser();
  syncProjectPath(sessionId, state);
  // As the browser's listings spell it (project-files.js).
  const separator = api().platform === 'win32' ? '\\' : '/';
  const parts = relativePath.split(/[\\/]/);
  state.selectedPath = parts.join(separator);
  state.revealPath = state.selectedPath;
  for (let i = 1; i < parts.length; i++) {
    const folder = parts.slice(0, i).join(separator);
    state.expandedPaths.add(folder);
    if (!state.directoryCache.has(folder)) loadProjectDirectory(sessionId, state, folder);
  }
  renderProjectBrowser(sessionId);
}

export function closeEmptyPanel(sessionId: string, state: SessionState): void {
  state.currentTab = null;
  state.panelVisible = state.explorerVisible;
  if (currentPanel.sessionId !== sessionId) return;
  if (state.panelVisible) {
    showPanel(state);
    calls().renderPanel(sessionId);
  } else {
    hidePanel();
  }
}

/** The files open when the app last closed come back with their session. */
export function restoreFileTabs(sessionId: string, state: SessionState): void {
  if (state.editors || !view.split || !localStorage.getItem(fileTabsKey(sessionId))) return;
  const tab = fileEditors(sessionId, state).lastUsed();
  if (!tab || state.currentTab) return;
  showingFile(state, tab.path);
  state.panelVisible = true;
}

/** A file that could not be read: its unsaved text is still shown, to be saved again; with none, the tab goes. */
function dropUnreadable(editors: EditorTabs, tab: FileTab, error: string | undefined, quiet: boolean): void {
  const draft = api().getDraft?.(tab.path);
  if (draft) {
    editors.fill(tab, draft.base, { missing: true });
    return;
  }
  editors.remove(tab);
  if (!quiet) alertOnTarget(error || 'Unable to open the file.');
}

/** Read a tab's file into it. One that cannot be read, with nothing unsaved kept, goes. */
async function loadFileTab(editors: EditorTabs, tab: FileTab, { quiet = false }: { quiet?: boolean } = {}): Promise<void> {
  let result: PanelFileData | null | undefined = tab.pending;
  if (!result) result = await readPanelFile(tab.path);
  if (!editors.tabs.includes(tab) || tab.loaded) return;
  // A newer read may have come while this one ran (openFileTab).
  result = tab.pending || result;
  tab.pending = null;
  // `pending` data (the CLI's openFile) has no `ok`.
  if (result && result.ok !== false) editors.fill(tab, result.content, { ...result, filePath: tab.path });
  else dropUnreadable(editors, tab, result?.error, quiet);
}

/** A tab picked, or brought back after a restart: read when needed, then shown. */
export async function selectFileTab(state: SessionState, tab: FileTab, options?: { quiet?: boolean }): Promise<void> {
  const editors = present(state.editors, 'tabs of the session');
  if (state.currentTab?.type !== 'diff') showingFile(state, tab.path);
  if (!tab.loaded) {
    tab.loading ||= loadFileTab(editors, tab, options).finally(() => {
      tab.loading = null;
    });
    await tab.loading;
  }
  // Another file was asked for while this one was read.
  if (!tab.loaded || (state.currentTab?.type === 'file' && state.currentTab.filePath !== tab.path)) return;
  editors.activate(tab);
}

export function showFileTab(sessionId: string, state: SessionState): void {
  const editors = fileEditors(sessionId, state);
  const tab: FileTab | null | undefined = state.currentTab?.type === 'file' ? editors.find(state.currentTab.filePath) : null;
  if (!tab) return;
  if (!tab.loaded) void selectFileTab(state, tab, { quiet: true });
  else if (editors.active !== tab) editors.activate(tab);
  else tab.panel?.editorView?.requestMeasure();
}
