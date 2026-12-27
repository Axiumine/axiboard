// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The session file panel (legacy file-panel.js): the collapsible panel to the
// right of the terminal that shows the files a session has open (tabs, one
// EditorTabs per session, each tab a ViewerPanel), the diffs the MCP bridge
// sends (its own merge view with accept and reject, in the files' place until
// it is answered or closed), and the session's project browser. It also owns
// the resize handle (the drag math is ui/Splitter's) and the IDE Emulation
// indicator and the browser button of the terminal header. Its parts are the
// file-panel-*.ts modules beside it; this one puts them together.
//
// What it reaches outside itself (EditorTabs, ViewerPanel, the file entry helpers, the
// diff views, the session maps) goes through file-panel-page.ts, imported, used when called.
// Nothing is looked up at load: initFilePanel() finds the page's elements.
import type { FileActionChange } from '../viewer/file-actions';
import { refreshProjectBrowser, renderProjectBrowser, toggleProjectBrowser } from './file-panel-browser';
import { closeAllDiffs, closeDiffByDiffId, destroyCurrentTab, handleDiffModeToggle, handleDiffSave, leaveDiffTab, openDiffTab, renderDiffContent } from './file-panel-diff';
import { openFileInPanel, openFileTab, openProjectFile } from './file-panel-open';
import { page } from './file-panel-page';
import { addHeaderControls, buildSplit, hidePanel, paintShell, removeSessionHost, resetSkeleton, setHostDisplay, showPanel, updateMcpIndicator, updateProjectBrowserToggle, view } from './file-panel-skeleton';
import { api, basename, bindPanelCalls, currentPanel, filePanelState, fileTabsKey, getSessionState, resetPanelStore } from './file-panel-store';
import { closeEmptyPanel, restoreFileTabs, showFileTab } from './file-panel-tabs';
import type { FileTab } from './file-panel-tabs';
import type { CurrentTab, SessionState } from './file-panel-types';

export type { SessionState };
export type { PanelFileData } from './file-panel-store';
export { toggleProjectBrowser, getProjectPathForSession } from './file-panel-browser';
export { closeAllDiffs, handleDiffAction, handleDiffSave, openDiffTab } from './file-panel-diff';
// Used here too, so exported from the import above.
export { closeDiffByDiffId };
export { openFileInPanel, openFileTab } from './file-panel-open';
export { basename, currentPanel, filePanelState, fileTabsKey, getSessionState } from './file-panel-store';

/** Forget the panel and what it kept (a new page, or a test's new window). */
export function resetFilePanel(): void {
  resetPanelStore();
  resetSkeleton();
}

/** The map of the sessions' panels (the page reads it by the name filePanelState). */
export const getFilePanelState = (): Map<string, SessionState> => filePanelState;

// ── Initialization ─────────────────────────────────────────────────

/** Build the panel beside the terminals, and wire it. */
export function initFilePanel(): void {
  const terminalArea = document.getElementById('terminal-area');
  const terminalsEl = document.getElementById('terminals');
  if (!terminalArea || !terminalsEl) return;

  buildSplit(terminalArea, terminalsEl);
  wireIpcListeners();
  addHeaderControls();
}

// ── Handlers ───────────────────────────────────────────────────────

/** The x of the diff shown, or of the file shown (its tab). */
export function handleClose(): void {
  const current = currentPanel.sessionId;
  if (!current) return;
  const state = getSessionState(current);
  const tab = state.currentTab;

  if (tab?.type === 'diff') {
    if (!tab.resolved) void api().mcpDiffResponse(current, tab.diffId, 'reject', null);
    leaveDiffTab(current, state);
    return;
  }
  const file = tab && state.editors?.find(tab.filePath);
  if (file) {
    void state.editors?.close(file);
    return;
  }
  closeEmptyPanel(current, state);
}

// ── IPC wiring ─────────────────────────────────────────────────────

export function wireIpcListeners(): void {
  api().onMcpOpenDiff((sessionId, diffId, data) => {
    openDiffTab(sessionId, diffId, data);
  });

  api().onMcpOpenFile((sessionId, data) => {
    openFileTab(sessionId, data);
  });

  api().onMcpCloseAllDiffs((sessionId) => {
    closeAllDiffs(sessionId);
  });

  api().onMcpCloseTab((sessionId, diffId) => {
    closeDiffByDiffId(sessionId, diffId);
  });

  // Answered on a paired phone: nothing is left to decide here. A diff the
  // window answered itself is already resolved and stays as it is.
  api().onMcpDiffResolved((sessionId, diffId) => {
    const tab = filePanelState.get(sessionId)?.currentTab;
    if (tab && !(tab.type === 'diff' && tab.resolved)) closeDiffByDiffId(sessionId, diffId);
  });
}

// ── Session state ──────────────────────────────────────────────────

export function setSessionMcpActive(sessionId: string, active: boolean): void {
  const state = getSessionState(sessionId);
  state.mcpActive = active;
  if (currentPanel.sessionId === sessionId) updateMcpIndicator();
}

export function rekeyFilePanelState(oldId: string, newId: string): void {
  const state = filePanelState.get(oldId);
  if (state) {
    const replaced = filePanelState.get(newId);
    if (replaced && replaced !== state) disposeState(replaced);
    filePanelState.delete(oldId);
    filePanelState.set(newId, state);
    state.editors?.setStorageKey(fileTabsKey(newId));
  }
  if (currentPanel.sessionId === newId) {
    updateProjectBrowserToggle();
    const currentState = getSessionState(newId);
    if (currentState.panelVisible && (currentState.currentTab || currentState.explorerVisible)) {
      showPanel(currentState);
      renderPanel(newId);
    }
  }
}

/** A state that goes: its diff, its file tabs (what is unsaved in them stays in the drafts) and their slot. */
function disposeState(state: SessionState): void {
  destroyCurrentTab(state);
  state.editors?.destroy();
  removeSessionHost(state.editorHost);
}

/**
 * A session was closed: its panel's state goes with its tabs and diff, which kept them in memory for good. Not while
 * text typed in a tab could not be written to its draft: that text is not thrown away.
 */
export function forgetFilePanelState(sessionId: string): void {
  const state = filePanelState.get(sessionId);
  if (!state || !page.flushViewerDrafts()) return;
  disposeState(state);
  filePanelState.delete(sessionId);
}

export function switchPanel(sessionId: string | null): void {
  currentPanel.sessionId = sessionId;
  updateMcpIndicator();
  updateProjectBrowserToggle();

  if (!sessionId) {
    hidePanel();
    return;
  }

  const state = getSessionState(sessionId);
  restoreFileTabs(sessionId, state);

  if (state.panelVisible && (state.currentTab || state.explorerVisible)) {
    showPanel(state);
    renderPanel(sessionId);
  } else {
    hidePanel();
  }
}

// ── Panel rendering ────────────────────────────────────────────────

function renderPanel(sessionId: string): void {
  if (!view.panel || currentPanel.sessionId !== sessionId) return;

  const state = getSessionState(sessionId);

  renderProjectBrowser(sessionId);
  renderTabContent(sessionId, state.currentTab);
}

/** The explorer alone, with no file or diff to show. */
function showBrowserOnly(): void {
  view.shell.browserOnly = true;
  view.shell.workspaceDisplay = 'none';
  view.shell.viewerDisplay = 'none';
  view.shell.diffDisplay = 'none';
  paintShell();
}

function renderTabContent(sessionId: string, tab: CurrentTab | null): void {
  const state = getSessionState(sessionId);

  for (const other of filePanelState.values()) {
    setHostDisplay(other.editorHost, other === state && tab?.type === 'file' ? 'flex' : 'none');
  }

  if (!tab) {
    showBrowserOnly();
    return;
  }

  view.shell.browserOnly = false;
  view.shell.workspaceDisplay = 'flex';

  if (tab.type === 'file') {
    view.shell.diffDisplay = 'none';
    view.shell.viewerDisplay = 'flex';
    paintShell();
    showFileTab(sessionId, state);
    // Made above when it was not there yet.
    setHostDisplay(state.editorHost, 'flex');
    paintShell();
  } else {
    // Diff mode
    view.shell.viewerDisplay = 'none';
    view.shell.diffDisplay = 'flex';
    paintShell();
    renderDiffContent(sessionId, tab);
  }
}

// ── File actions of the browser ────────────────────────────────────

/** False while a diff waiting for an answer is of a file this change would move or delete. */
export function canManageBrowserEntry(root: string, relativePath: string): boolean {
  const change: FileActionChange = { projectPath: root, relativePath, filePath: page.projectEntryPath(root, relativePath) };
  return ![...filePanelState.values()].some((state) => state.currentTab?.type === 'diff' && !state.currentTab.resolved && page.remapFileActionPath(state.currentTab.filePath, change) === null);
}

/** The folders are read again, and what is selected and open follows the change. */
function followInBrowser(state: SessionState, change: FileActionChange): void {
  state.directoryCache.clear();
  state.loadingDirectories.clear();
  state.browserError = '';
  state.browserGeneration++;
  const remap = (rel: string): string | null | undefined => page.remapFileActionRelative(state.projectPath, rel, change);
  state.selectedPath = page.remapFileActionRelative(state.projectPath, state.selectedPath, change) || '';
  state.expandedPaths = new Set([...state.expandedPaths].map(remap).filter((rel): rel is string => !!rel));
}

/** A tab follows its file to `next`; with none, it went to the Trash. */
async function followTab(state: SessionState, tab: FileTab, next: string | null | undefined): Promise<void> {
  // To the Trash: the tab goes, and its unsaved edits with it, as the question said.
  if (!next) {
    state.editors?.remove(tab, { discard: true });
    return;
  }
  if (state.currentTab?.type === 'file' && state.currentTab.filePath === tab.path) {
    state.currentTab = { type: 'file', filePath: next };
  }
  tab.pending = null;
  await state.editors?.relocate(tab, next);
}

async function followInTabs(state: SessionState, change: FileActionChange): Promise<void> {
  const tabs: FileTab[] = [...(state.editors?.tabs || [])];
  for (const tab of tabs) {
    const next = page.remapFileActionPath(tab.path, change);
    if (next !== tab.path) await followTab(state, tab, next);
  }
}

function followInDiff(sessionId: string, state: SessionState, change: FileActionChange): void {
  const diff = state.currentTab;
  if (diff?.type !== 'diff') return;
  const next = page.remapFileActionPath(diff.filePath, change);
  if (next === diff.filePath) return;
  if (!next) {
    leaveDiffTab(sessionId, state);
    return;
  }
  diff.filePath = next;
  diff.label = basename(next);
  if (sessionId === currentPanel.sessionId) renderDiffContent(sessionId, diff);
}

/** The panel shown, drawn again after a file action. */
function redrawCurrent(): void {
  const current = currentPanel.sessionId;
  if (!current) return;
  renderProjectBrowser(current);
  const state = filePanelState.get(current);
  if (state?.currentTab) return;
  renderTabContent(current, null);
  if (!state?.panelVisible) hidePanel();
}

export async function applyBrowserFileAction(change: FileActionChange): Promise<void> {
  for (const [sessionId, state] of filePanelState) {
    followInBrowser(state, change);
    await followInTabs(state, change);
    followInDiff(sessionId, state, change);
  }
  redrawCurrent();
}

bindPanelCalls({
  // Read when asked for: file-panel-page.ts is in an import cycle with this module, which may load first.
  get page() {
    return page;
  },
  renderPanel,
  renderTabContent,
  openFileInPanel,
  openProjectFile,
  refreshBrowser: refreshProjectBrowser,
  toggleBrowser: toggleProjectBrowser,
  toggleDiffMode: handleDiffModeToggle,
  saveDiff: handleDiffSave,
  close: handleClose,
});
