// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The project browser of the session file panel: the session's folder as a tree
// (FilePanelBrowserTree.tsx), its button, and the row of the file shown.
import { saidOr } from '../git-graph/view-values';
import type { FileEntry } from '../viewer/file-actions';
import type { BrowserMessage, BrowserTreeHandlers } from './FilePanelBrowserTree';
import { hidePanel, paintShell, showPanel, updateProjectBrowserToggle, view } from './file-panel-skeleton';
import { api, basename, calls, currentPanel, getSessionState, sessionIdForState } from './file-panel-store';
import type { SessionState } from './file-panel-types';

const DEFAULT_BROWSER_PANEL_WIDTH = 620;

export function getProjectPathForSession(sessionId: string): string {
  const path = calls().page.session(sessionId)?.projectPath;
  return typeof path === 'string' ? path : '';
}

export function syncProjectPath(sessionId: string, state: SessionState): void {
  const projectPath = getProjectPathForSession(sessionId);
  if (state.projectPath === projectPath) return;
  state.projectPath = projectPath;
  state.expandedPaths.clear();
  state.directoryCache.clear();
  state.loadingDirectories.clear();
  state.selectedPath = '';
  state.revealPath = '';
  state.browserError = '';
  state.browserGeneration++;
}

interface Listing {
  messages: BrowserMessage[];
  entries: FileEntry[] | null;
  /** The root folder is still to be read. */
  load: boolean;
}

/** What the tree shows of the root folder. */
function rootListing(state: SessionState): Listing {
  if (!state.projectPath) return { messages: [{ text: 'No project folder available', kind: 'empty' }], entries: null, load: false };
  const messages: BrowserMessage[] = [];
  if (state.browserError) messages.push({ text: state.browserError, kind: 'error' });
  const rootEntries = state.directoryCache.get('');
  if (!rootEntries) {
    messages.push({ text: 'Loading files…', kind: 'loading' });
    return { messages, entries: null, load: true };
  }
  if (!rootEntries.length) {
    messages.push({ text: 'This project folder is empty', kind: 'empty' });
    return { messages, entries: null, load: false };
  }
  return { messages, entries: rootEntries, load: false };
}

function treeHandlers(sessionId: string, state: SessionState): BrowserTreeHandlers {
  const root = state.projectPath;
  const open = (relativePath: string): Promise<void> => calls().openProjectFile(sessionId, relativePath);
  return {
    onToggleFolder: (entry, expanded) => {
      if (expanded) state.expandedPaths.delete(entry.relativePath);
      else state.expandedPaths.add(entry.relativePath);
      renderProjectBrowser(sessionId);
      if (!expanded && !state.directoryCache.has(entry.relativePath)) {
        loadProjectDirectory(sessionId, state, entry.relativePath);
      }
    },
    onOpenFile: (entry) => {
      void open(entry.relativePath);
    },
    bindRow: (row, entry) => {
      calls().page.bindFileEntryMenu(row, root, entry, () => open(entry.relativePath));
    },
  };
}

/** Reveal in Explorer View: once the folders on the way are read, the row is brought in sight. */
function scrollToRevealed(split: HTMLElement, state: SessionState): void {
  if (!state.revealPath) return;
  const rows = [...split.querySelectorAll<HTMLElement>('#project-file-browser-tree .project-file-tree-row')];
  const row = rows.find((el) => el.dataset.path === state.revealPath);
  if (!row) return;
  state.revealPath = '';
  row.scrollIntoView({ block: 'center' });
}

export function renderProjectBrowser(sessionId: string): void {
  const { split, shell } = view;
  if (!split || currentPanel.sessionId !== sessionId) return;
  const state = getSessionState(sessionId);
  syncProjectPath(sessionId, state);

  shell.browser.display = state.explorerVisible ? 'flex' : 'none';
  if (!state.explorerVisible) {
    paintShell();
    return;
  }

  shell.browser.root = state.projectPath ? basename(state.projectPath) : 'Project files';
  shell.browser.rootTitle = state.projectPath || 'No project folder is available for this session';

  const { messages, entries, load } = rootListing(state);
  shell.browser.tree = {
    key: ++view.browserDraws,
    model: { messages, entries, expandedPaths: state.expandedPaths, directoryCache: state.directoryCache, selectedPath: state.selectedPath },
    handlers: treeHandlers(sessionId, state),
  };
  paintShell();

  if (load) loadProjectDirectory(sessionId, state, '');
  else if (entries) scrollToRevealed(split, state);
}

export function loadProjectDirectory(sessionId: string, state: SessionState, relativePath: string): void {
  if (state.loadingDirectories.has(relativePath)) return;
  const requestedRoot = state.projectPath;
  const requestedGeneration = state.browserGeneration;
  const stale = (): boolean => state.projectPath !== requestedRoot || state.browserGeneration !== requestedGeneration;
  const failed = (message: string): void => {
    state.browserError = message;
    state.expandedPaths.delete(relativePath);
  };
  state.loadingDirectories.add(relativePath);

  api()
    .listProjectDirectory(requestedRoot, relativePath)
    .then((result) => {
      if (stale()) return;
      if (result?.ok) state.directoryCache.set(relativePath, result.entries);
      else failed(result?.error || 'Unable to list project files');
    })
    .catch((err: unknown) => {
      if (!stale()) failed(saidOr(err, 'Unable to list project files'));
    })
    .finally(() => {
      if (stale()) return;
      state.loadingDirectories.delete(relativePath);
      const effectiveSessionId = sessionIdForState(state, sessionId);
      if (effectiveSessionId && currentPanel.sessionId === effectiveSessionId) renderProjectBrowser(effectiveSessionId);
    });
}

/** The explorer marks the file shown, when it is one of the session's project. */
export function selectBrowserFile(sessionId: string, state: SessionState, filePath: string): void {
  const root = state.projectPath;
  if (!root || !(filePath.startsWith(`${root}/`) || filePath.startsWith(`${root}\\`))) return;
  const relativePath = filePath
    .slice(root.length + 1)
    .split('\\')
    .join('/');
  if (state.selectedPath === relativePath) return;
  state.selectedPath = relativePath;
  renderProjectBrowser(sessionId);
}

export function toggleProjectBrowser(): void {
  const current = currentPanel.sessionId;
  if (!current) return;
  const state = getSessionState(current);
  state.explorerVisible = !state.explorerVisible;

  if (state.explorerVisible) {
    state.panelVisible = true;
    state.panelWidth = Math.max(state.panelWidth || 0, DEFAULT_BROWSER_PANEL_WIDTH);
    syncProjectPath(current, state);
    showPanel(state);
    if (state.currentTab) renderProjectBrowser(current);
    else calls().renderPanel(current);
  } else if (!state.currentTab) {
    state.panelVisible = false;
    hidePanel();
  } else {
    renderProjectBrowser(current);
  }

  updateProjectBrowserToggle();
}

/** The refresh button: the folders are read again. */
export function refreshProjectBrowser(): void {
  const current = currentPanel.sessionId;
  if (!current) return;
  const state = getSessionState(current);
  state.directoryCache.clear();
  state.loadingDirectories.clear();
  state.browserError = '';
  state.browserGeneration++;
  renderProjectBrowser(current);
}
