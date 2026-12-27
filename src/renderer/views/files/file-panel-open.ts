// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Opening a file in the session file panel: one the CLI sends, one a link or
// Go to Definition names, one picked in the project browser.
import { alertOnTarget } from '../../ui/overlay-target';
import { present } from '../../../common/present';
import type { ViewerPanel } from '../viewer/viewer-panel';
import { renderProjectBrowser } from './file-panel-browser';
import { destroyCurrentTab } from './file-panel-diff';
import { showPanel } from './file-panel-skeleton';
import { api, calls, currentPanel, getSessionState, readPanelFile, sessionIdForState } from './file-panel-store';
import type { Location, PanelFileData } from './file-panel-store';
import { fileEditors, selectFileTab, showingFile } from './file-panel-tabs';
import type { FileTab } from './file-panel-tabs';
import type { SessionState } from './file-panel-types';

function showIfCurrent(sessionId: string, state: SessionState): void {
  if (currentPanel.sessionId !== sessionId) return;
  showPanel(state);
  calls().renderPanel(sessionId);
}

/** Show a file just read, in its tab. Unsaved changes in that tab stay. */
export function openFileTab(sessionId: string, data: PanelFileData & { filePath: string }): void {
  const state = getSessionState(sessionId);

  destroyCurrentTab(state);

  const editors = fileEditors(sessionId, state);
  const tab: FileTab = editors.add(data.filePath);
  showingFile(state, tab.path);
  state.panelVisible = true;

  if (!tab.loaded) {
    // Put in the editor when the session is shown.
    tab.pending = data;
  } else if (!tab.panel?.isDirty()) {
    editors.fill(tab, data.content, data);
  } else if (data.line) {
    tab.panel.goToLocation(data.line, data.column);
  }

  showIfCurrent(sessionId, state);
}

/** A file already open keeps its tab, with whatever is typed in it. */
function showOpenTab(sessionId: string, state: SessionState, open: FileTab, location: Location): ViewerPanel {
  destroyCurrentTab(state);
  showingFile(state, open.path);
  state.panelVisible = true;
  state.editors?.activate(open);
  showIfCurrent(sessionId, state);
  const viewer = present(open.panel, 'viewer of the open tab');
  if (location.line) viewer.goToLocation(location.line, location.column);
  viewer.editorView?.focus();
  return viewer;
}

/** What the panel shows of a file read: its unsaved text when it is gone; null when it opens otherwise or not at all. */
async function shownData(filePath: string, result: PanelFileData | null | undefined): Promise<PanelFileData | null> {
  const draft = result?.ok ? null : api().getDraft?.(filePath);
  if (draft) return { ok: true, content: draft.base, missing: true };
  if (await calls().page.openUnsupportedFile(result, filePath)) return null;
  if (!result?.ok) {
    alertOnTarget(result?.error || 'Unable to open the file.');
    return null;
  }
  return result;
}

/** Reads the file into the session's panel; nothing when the session, the tab or the file asked for changed meanwhile. */
async function openRead(sessionId: string, state: SessionState, filePath: string, location: Location): Promise<ViewerPanel | null> {
  const request = (state.fileOpenRequest = (state.fileOpenRequest || 0) + 1);
  const previousTab = state.currentTab;
  const result = await readPanelFile(filePath);
  const effectiveSessionId = sessionIdForState(state, sessionId);
  if (!effectiveSessionId || currentPanel.sessionId !== effectiveSessionId || state.fileOpenRequest !== request || state.currentTab !== previousTab) return null;
  const data = await shownData(filePath, result);
  if (!data) return null;
  openFileTab(effectiveSessionId, { ...data, filePath, line: location.line, column: location.column });
  const tab: FileTab | null | undefined = state.editors?.find(filePath);
  if (!tab) return null;
  await selectFileTab(state, tab);
  return tab.panel;
}

export async function openFileInPanel(sessionId: string, filePath: string, location: Location = {}): Promise<ViewerPanel | null> {
  const state = getSessionState(sessionId);
  if (state.currentTab?.type === 'diff' && !state.currentTab.resolved) {
    alertOnTarget('Resolve or close the current diff before opening a file.');
    return null;
  }
  const open = state.editors?.find(filePath);
  if (!open?.loaded) return openRead(sessionId, state, filePath, location);
  state.fileOpenRequest = (state.fileOpenRequest || 0) + 1;
  return showOpenTab(sessionId, state, open, location);
}

/** Reads a file of the project and shows it, unless another one was picked meanwhile. */
async function previewProjectFile(sessionId: string, state: SessionState, requestedRoot: string, relativePath: string): Promise<void> {
  const { page } = calls();
  const result = await api().readProjectFile(requestedRoot, relativePath);
  if (state.projectPath !== requestedRoot || state.selectedPath !== relativePath) return;
  const effectiveSessionId = sessionIdForState(state, sessionId);
  if (!effectiveSessionId) return;
  if (await page.openUnsupportedFile(result, page.projectEntryPath(requestedRoot, relativePath), requestedRoot)) return;
  if (!result?.ok) {
    state.selectedPath = '';
    state.browserError = result?.error || 'Unable to preview file';
    if (currentPanel.sessionId === effectiveSessionId) renderProjectBrowser(effectiveSessionId);
    return;
  }

  openFileTab(effectiveSessionId, { ...result, filePath: present(result.filePath, 'path of the file read') });
}

export async function openProjectFile(sessionId: string, relativePath: string): Promise<void> {
  const state = getSessionState(sessionId);
  if (!state.projectPath) return;
  if (state.currentTab?.type === 'diff' && !state.currentTab.resolved) {
    state.browserError = 'Resolve or close the current diff before previewing another file';
    renderProjectBrowser(sessionId);
    return;
  }

  const requestedRoot = state.projectPath;

  state.selectedPath = relativePath;
  state.browserError = '';
  renderProjectBrowser(sessionId);

  // A file already open keeps its tab, with whatever is typed in it.
  const open = state.editors?.find(calls().page.projectEntryPath(requestedRoot, relativePath));
  if (open?.loaded) await openFileInPanel(sessionId, open.path);
  else await previewProjectFile(sessionId, state, requestedRoot, relativePath);
}
