// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The session file panel (legacy file-panel.js): the collapsible panel to the
// right of the terminal that shows the files a session has open (tabs, one
// EditorTabs per session, each tab a ViewerPanel), the diffs the MCP bridge
// sends (its own merge view with accept and reject, in the files' place until
// it is answered or closed), and the session's project browser. It also owns
// the resize handle (the drag math is ui/Splitter's) and the IDE Emulation
// indicator and the browser button of the terminal header.
//
// What it reaches outside itself (EditorTabs, ViewerPanel, the file entry helpers, the
// diff views, the session maps) goes through file-panel-page.ts, imported, used when called.
// Nothing is looked up at load: initFilePanel() finds the page's elements.
import type { MouseEvent as ReactMouseEvent } from 'react';
import { createPortal } from 'react-dom';
import { mountIsland } from '../../app/mount';
import { dragSize } from '../../ui/Splitter';
import { ICONS } from '../../ui/icons';
import type { BrowserMessage, BrowserTreeHandlers } from './FilePanelBrowserTree';
import { FilePanelShell, HeaderControls, SessionSlot } from './FilePanelShell';
import type { HeaderModel, SessionHost, ShellHooks, ShellModel } from './FilePanelShell';
import { page } from './file-panel-page';
import type { DiffView } from './file-panel-page';
import type { EditorTab, EditorTabPanel, EditorTabs } from '../viewer/editor-tabs';
import type { FileActionChange, FileEntry } from '../viewer/file-actions';
import type { ViewerHistory } from '../viewer/viewer-panel';
import { alertOnTarget } from '../../ui/overlay-target';
import { listenOnBothWindows } from '../sidebar/owner-document';

// ── Types ──────────────────────────────────────────────────────────

/** A file read for the panel, or the data of the CLI's openFile (which has no `ok`). */
export interface PanelFileData {
  ok?: boolean;
  error?: string;
  content?: string;
  filePath?: string;
  line?: number;
  column?: number;
  missing?: boolean;
  code?: string;
  [key: string]: unknown;
}

/** A tab of a session's files, with what the panel keeps on it. */
type FileTab = EditorTab & { pending?: PanelFileData | null; loading?: Promise<void> | null };

/** The viewer of a tab, as the panel drives it. */
type FileViewer = EditorTabPanel & {
  goToLocation(line: number, column?: number): void;
  editorView?: { requestMeasure?: () => void; focus?: () => void; scrollDOM?: HTMLElement } | null;
};

/** The file shown: its tab is in the session's EditorTabs. */
interface FileCurrent { type: 'file'; filePath: string }

/** A diff shown, in the files' place. */
interface DiffCurrent {
  type: 'diff';
  label: string;
  filePath: string;
  diffId: string;
  oldContent: string;
  newContent: string;
  resolved: boolean;
  editorView: DiffView | null;
  _diffMode?: 'inline' | 'side-by-side';
}

type CurrentTab = FileCurrent | DiffCurrent;

/** What a session keeps in the panel. */
export interface SessionState {
  currentTab: CurrentTab | null;
  panelVisible: boolean;
  panelWidth: number;
  mcpActive: boolean;
  explorerVisible: boolean;
  projectPath: string;
  expandedPaths: Set<string>;
  directoryCache: Map<string, FileEntry[]>;
  loadingDirectories: Set<string>;
  selectedPath: string;
  browserError: string;
  browserGeneration: number;
  /** The session's file tabs, made when first needed. */
  editors: EditorTabs | null;
  editorHost: HTMLElement | null;
  revealPath?: string;
  fileOpenRequest?: number;
}

/** The members of window.api this file calls (window.api is typed loosely: see common/ipc/types.ts). */
interface PanelApi {
  platform: string;
  mcpDiffResponse(sessionId: string, diffId: string, action: string, content: string | null): Promise<boolean | undefined> | boolean | undefined;
  saveFileForPanel(filePath: string, content: string, options?: { create: boolean }): Promise<{ ok?: boolean; error?: string }>;
  readFileForPanel(filePath: string): Promise<PanelFileData>;
  readProjectFile(root: string, relativePath: string): Promise<PanelFileData>;
  listProjectDirectory(root: string, relativePath: string): Promise<{ ok?: boolean; error?: string; entries?: FileEntry[] }>;
  getDraft?(filePath: string): { base?: string; content?: string } | null | undefined;
  onMcpOpenDiff(callback: (sessionId: string, diffId: string, data: McpDiffData) => void): unknown;
  onMcpOpenFile(callback: (sessionId: string, data: PanelFileData & { filePath: string }) => void): unknown;
  onMcpCloseAllDiffs(callback: (sessionId: string) => void): unknown;
  onMcpCloseTab(callback: (sessionId: string, diffId: string) => void): unknown;
  onMcpDiffResolved(callback: (sessionId: string, diffId: string) => void): unknown;
}

interface McpDiffData {
  tabName?: string;
  oldFilePath: string;
  oldContent: string;
  newContent: string;
}

const api = (): PanelApi => window.api as unknown as PanelApi;

// ── Module state (the legacy file's top-level lets) ─────────────────

export let filePanelState = new Map<string, SessionState>();

// The skeleton (FilePanelShell.tsx) is drawn from `shell` into the split, the
// header's two controls from `header` into the page's controls: change the
// model, then paintShell() / paintHeader().
let shell: ShellModel = initialShell();
let header: HeaderModel = { mcpDisplay: 'none', explorerOn: false };
/** The split beside the terminals, where the skeleton is drawn; null before initFilePanel(). */
let terminalSplitEl: HTMLElement | null = null;
/** The page's #terminal-area, where the split is drawn (through a portal); null before initFilePanel(). */
let terminalAreaEl: HTMLElement | null = null;
/** The React root's element of the split, outside the page. */
let splitRootEl: HTMLElement | null = null;
/** The elements the skeleton gives back, driven by this file (their width, drag, merge view). */
let filePanelEl: HTMLElement | null = null;
let filePanelResizeHandle: HTMLElement | null = null;
let diffToolbarEl: HTMLElement | null = null;
let diffBodyEl: (HTMLElement & { _cmSearchBar?: unknown; _cmGotoLine?: unknown }) | null = null;
/** Each session's slot for its file tabs, by its element. */
const sessionHosts = new Map<HTMLElement, SessionHost>();
let sessionHostCount = 0;

let currentSessionId: string | null = null;

/** The terminal header's controls (the page's element), where the indicator and the browser button go. */
let headerControlsEl: HTMLElement | null = null;
let headerStageEl: HTMLElement | null = null;
let mcpIndicatorEl: HTMLElement | null = null;
let projectBrowserToggleEl: HTMLElement | null = null;
/** Counts the draws of the browser: each one mounts a new tree, as the legacy one was emptied and rebuilt. */
let browserGeneration = 0;

const PANEL_WIDTH_KEY = 'filePanelWidth';
const MIN_PANEL_WIDTH = 280;
const DEFAULT_BROWSER_PANEL_WIDTH = 620;
const DIFF_MODE_KEY = 'filePanelDiffMode';

// The legacy file read both from localStorage when it loaded; here the first
// time they are needed (always before the first drag or toggle), and again
// after resetFilePanel().
let defaultPanelWidthValue: number | null = null;
let diffModeValue: string | null = null;

const defaultPanelWidth = (): number => (defaultPanelWidthValue ??= (parseInt(localStorage.getItem(PANEL_WIDTH_KEY) ?? '', 10) || 450));
const diffMode = (): string => (diffModeValue ??= (localStorage.getItem(DIFF_MODE_KEY) || 'side-by-side'));

/** The session whose panel is shown (the page reads it by the name currentPanelSessionId). */
export const currentPanel = {
  get sessionId(): string | null { return currentSessionId; },
  set sessionId(value: string | null) { currentSessionId = value; },
};

/** Forget the panel and what it kept (a new page, or a test's new window). */
export function resetFilePanel(): void {
  filePanelState = new Map();
  filePanelEl = filePanelResizeHandle = terminalSplitEl = terminalAreaEl = splitRootEl = diffToolbarEl = diffBodyEl = null;
  headerControlsEl = headerStageEl = mcpIndicatorEl = projectBrowserToggleEl = null;
  sessionHosts.clear();
  shell = initialShell();
  header = { mcpDisplay: 'none', explorerOn: false };
  currentSessionId = null;
  browserGeneration = 0;
  defaultPanelWidthValue = null;
  diffModeValue = null;
}

/** The map of the sessions' panels (the page reads it by the name filePanelState). */
export const getFilePanelState = (): Map<string, SessionState> => filePanelState;

// ── The skeleton ───────────────────────────────────────────────────

function initialShell(): ShellModel {
  return {
    open: false,
    handleDisplay: undefined,
    browserOnly: false,
    workspaceDisplay: undefined,
    viewerDisplay: 'none',
    diffDisplay: 'none',
    browser: { display: 'none', root: '', rootTitle: undefined, tree: null },
    diff: { title: '', path: '', toggleText: '', toggleTitle: '', answers: null, actionsDisplay: 'none' },
    hosts: [],
  };
}

/** What the elements the skeleton gives back are called for (stable: React calls them only when they change). */
const shellHooks: ShellHooks = {
  panel: (el) => { filePanelEl = el; },
  handle: (el) => { filePanelResizeHandle = el; },
  diffBody: (el) => { diffBodyEl = el; },
  diffToolbar: (el) => { diffToolbarEl = el; },
  host: (host, el) => {
    for (const [known, record] of sessionHosts) if (record === host && known !== el) sessionHosts.delete(known);
    if (el) sessionHosts.set(el, host);
  },
  onResizeDown: (event) => startPanelResize(event.nativeEvent),
  onRefresh: refreshProjectBrowser,
  onToggleDiffMode: handleDiffModeToggle,
  onSaveDiff: () => { void handleDiffSave(); },
  onCloseDiff: handleClose,
};

/** Draw the skeleton as the model says (nothing before initFilePanel). */
function paintShell(): void {
  if (!terminalAreaEl || !splitRootEl) return;
  // The diff mode button says what it switches to.
  const inline = diffMode() === 'inline';
  shell.diff.toggleText = inline ? 'Side-by-Side' : 'Inline';
  shell.diff.toggleTitle = inline ? 'Switch to side-by-side diff' : 'Switch to inline diff';
  // The split is drawn at the end of #terminal-area; the terminals are put first in it (initFilePanel).
  mountIsland(splitRootEl, createPortal((
    <div id="terminal-split" ref={(el) => { if (el) terminalSplitEl = el; }}>
      <FilePanelShell model={shell} hooks={shellHooks} />
    </div>
  ), terminalAreaEl), { sync: true });
}

/** Draw the header's two controls (nothing without the header). */
function paintHeader(): void {
  if (!headerControlsEl || !headerStageEl) return;
  const controls = headerControlsEl;
  mountIsland(headerStageEl, (
    <HeaderControls
      controls={controls}
      model={header}
      // A folder opened in the app (action-icons.js: folderSearch).
      icon={ICONS.folderSearch(16)}
      onToggle={toggleProjectBrowser}
      refs={{ toggle: (el) => { projectBrowserToggleEl = el; }, mcp: (el) => { mcpIndicatorEl = el; } }}
    />
  ), { sync: true });
}

/** A session's slot for its file tabs, put in the skeleton (a slot of its own before there is one). */
function newSessionHost(): HTMLElement {
  const record: SessionHost = { id: ++sessionHostCount, display: 'none' };
  if (terminalSplitEl) {
    shell.hosts = [...shell.hosts, record];
    paintShell();
    for (const [el, known] of sessionHosts) if (known === record) return el;
  }
  let host: HTMLElement | null = null;
  mountIsland(document.createElement('div'), <SessionSlot onEl={(el) => { if (el) host = el; }} />, { sync: true });
  if (!host) throw new Error('file panel: a session slot did not render');
  return host;
}

/** What shows a session's slot, drawn at the next paint. */
function setHostDisplay(host: HTMLElement | null, display: 'flex' | 'none'): void {
  const record = host ? sessionHosts.get(host) : undefined;
  if (record) record.display = display;
}

/** The slot goes with its session. */
function removeSessionHost(host: HTMLElement | null): void {
  const record = host ? sessionHosts.get(host) : undefined;
  if (!host || !record) return;
  shell.hosts = shell.hosts.filter(known => known !== record);
  paintShell();
}

// ── Initialization ─────────────────────────────────────────────────

/** Build the panel beside the terminals, and wire it. */
export function initFilePanel(): void {
  const terminalArea = document.getElementById('terminal-area');
  const terminalsEl = document.getElementById('terminals');
  if (!terminalArea || !terminalsEl) return;

  // The split holds the terminals, then what the skeleton draws.
  shell = initialShell();
  sessionHosts.clear();
  terminalAreaEl = terminalArea;
  splitRootEl = document.createElement('div');
  paintShell();
  terminalArea.removeChild(terminalsEl);
  (terminalSplitEl as HTMLElement | null)?.prepend(terminalsEl);

  wireIpcListeners();
  addHeaderControls();
}

/** The IDE Emulation indicator and the browser button go in the terminal header, before its stop button. */
function addHeaderControls(): void {
  const controls = document.getElementById('terminal-header-controls');
  if (!controls) return;
  headerControlsEl = controls;
  headerStageEl = document.createElement('div');
  header = { mcpDisplay: 'none', explorerOn: false };
  paintHeader();

  const stopBtn = document.getElementById('terminal-stop-btn');
  if (mcpIndicatorEl) {
    if (stopBtn) controls.insertBefore(mcpIndicatorEl, stopBtn);
    else controls.appendChild(mcpIndicatorEl);
  }
  if (projectBrowserToggleEl) controls.insertBefore(projectBrowserToggleEl, mcpIndicatorEl || stopBtn || null);
}

// ── Handlers ───────────────────────────────────────────────────────

/** The x of the diff shown, or of the file shown (its tab). */
export function handleClose(): void {
  if (!currentSessionId) return;
  const state = getSessionState(currentSessionId);
  const tab = state.currentTab;

  if (tab?.type === 'diff') {
    if (!tab.resolved) void api().mcpDiffResponse(currentSessionId, tab.diffId, 'reject', null);
    leaveDiffTab(currentSessionId, state);
    return;
  }
  const file = tab && state.editors?.find(tab.filePath);
  if (file) {
    void state.editors?.close(file);
    return;
  }
  closeEmptyPanel(currentSessionId, state);
}

/** The text of a diff the way the user edited it: the editable side of a side by side view, or the unified one. */
function editedDiffText(tab: DiffCurrent): string | null {
  if (!tab.editorView) return null;
  if (tab._diffMode === 'inline') return page.diffEditorText(tab.editorView);
  if (tab.editorView.b) return page.diffEditorText(tab.editorView.b);
  return null;
}

export async function handleDiffSave(): Promise<void> {
  const state = currentSessionId ? getSessionState(currentSessionId) : null;
  const tab = state?.currentTab;
  if (!tab || tab.type !== 'diff' || !tab.editorView || !tab.filePath) return;

  let content: string | null | undefined;
  if (tab._diffMode === 'inline') {
    content = page.diffEditorText(tab.editorView);
  } else if (tab.editorView.b) {
    content = page.diffEditorText(tab.editorView.b);
  }
  if (content == null) return;

  const result = await api().saveFileForPanel(tab.filePath, content);
  if (result.ok) {
    const btn = diffToolbarEl?.querySelector<HTMLElement>('.fp-save-btn');
    if (btn) page.flashButtonText(btn, 'Saved!');
  }
}

function handleDiffModeToggle(): void {
  diffModeValue = diffMode() === 'inline' ? 'side-by-side' : 'inline';
  localStorage.setItem(DIFF_MODE_KEY, diffModeValue);
  paintShell();

  if (currentSessionId) {
    const state = getSessionState(currentSessionId);
    const tab = state.currentTab;
    if (tab && tab.type === 'diff') {
      if (tab.editorView) { tab.editorView.destroy(); tab.editorView = null; }
      renderTabContent(currentSessionId, tab);
    }
  }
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

// ── Session state helpers ──────────────────────────────────────────

export function getSessionState(sessionId: string): SessionState {
  let state = filePanelState.get(sessionId);
  if (!state) {
    state = {
      currentTab: null,
      panelVisible: false,
      panelWidth: defaultPanelWidth(),
      mcpActive: false,
      explorerVisible: false,
      projectPath: '',
      expandedPaths: new Set(),
      directoryCache: new Map(),
      loadingDirectories: new Set(),
      selectedPath: '',
      browserError: '',
      browserGeneration: 0,
      editors: null,
      editorHost: null,
    };
    filePanelState.set(sessionId, state);
  }
  return state;
}

export function setSessionMcpActive(sessionId: string, active: boolean): void {
  const state = getSessionState(sessionId);
  state.mcpActive = active;
  if (currentSessionId === sessionId) updateMcpIndicator();
}

export function rekeyFilePanelState(oldId: string, newId: string): void {
  const state = filePanelState.get(oldId);
  if (state) {
    const replaced = filePanelState.get(newId);
    if (replaced && replaced !== state) {
      replaced.editors?.destroy();
      removeSessionHost(replaced.editorHost);
    }
    filePanelState.delete(oldId);
    filePanelState.set(newId, state);
    state.editors?.setStorageKey(fileTabsKey(newId));
  }
  if (currentSessionId === newId) {
    updateProjectBrowserToggle();
    const currentState = getSessionState(newId);
    if (currentState.panelVisible && (currentState.currentTab || currentState.explorerVisible)) {
      showPanel(currentState);
      renderPanel(newId);
    }
  }
}

function sessionIdForState(state: SessionState, fallbackId: string | null): string | null {
  if (fallbackId !== null && filePanelState.get(fallbackId) === state) return fallbackId;
  for (const [sessionId, candidate] of filePanelState) {
    if (candidate === state) return sessionId;
  }
  return null;
}

// ── Tab operations ─────────────────────────────────────────────────

export function openDiffTab(sessionId: string, diffId: string, data: McpDiffData): void {
  const state = getSessionState(sessionId);

  // A diff shown before goes; the files stay open behind this one.
  destroyCurrentTab(state);

  state.currentTab = {
    type: 'diff',
    label: data.tabName || basename(data.oldFilePath),
    filePath: data.oldFilePath,
    diffId,
    oldContent: data.oldContent,
    newContent: data.newContent,
    resolved: false,
    editorView: null,
  };

  state.panelVisible = true;

  if (currentSessionId === sessionId) {
    showPanel(state);
    renderPanel(sessionId);
  }
}

/** Show a file just read, in its tab. Unsaved changes in that tab stay. */
export function openFileTab(sessionId: string, data: PanelFileData & { filePath: string }): void {
  const state = getSessionState(sessionId);

  destroyCurrentTab(state);

  const editors = fileEditors(sessionId, state);
  const tab = editors.add(data.filePath) as FileTab;
  showingFile(state, tab.path);
  state.panelVisible = true;

  if (!tab.loaded) {
    // Put in the editor when the session is shown.
    tab.pending = data;
  } else if (!tab.panel?.isDirty()) {
    editors.fill(tab, data.content, data);
  } else if (data.line) {
    (tab.panel as FileViewer).goToLocation(data.line, data.column);
  }

  if (currentSessionId === sessionId) {
    showPanel(state);
    renderPanel(sessionId);
  }
}

// ── File tabs ──────────────────────────────────────────────────────

export function fileTabsKey(sessionId: string): string {
  return `filePanelTabs:${sessionId}`;
}

/** `currentTab` is the file at `filePath`; the same object while it stays that one. */
function showingFile(state: SessionState, filePath: string): void {
  if (state.currentTab?.type !== 'file' || state.currentTab.filePath !== filePath) {
    state.currentTab = { type: 'file', filePath };
  }
}

/** The session's file tabs, with those it had open when the app last closed. */
function fileEditors(sessionId: string, state: SessionState): EditorTabs {
  if (state.editors) return state.editors;
  const idNow = (): string | null => sessionIdForState(state, sessionId);
  const host = newSessionHost();
  state.editorHost = host;
  const Tabs = page.editorTabs();
  const Viewer = page.viewerPanel();
  const editors: EditorTabs = new Tabs(host, {
    storageKey: fileTabsKey(sessionId),
    createPanel: (element, tab, shared) => new Viewer(element, {
      ...shared,
      history: shared.history as ViewerHistory,
      copyPath: true, language: 'auto',
      storageKey: 'markdownPreviewMode', previewByDefault: true,
      onSave: (filePath, content, options) => api().saveFileForPanel(filePath, content, options),
      onPopOut: () => { void state.editors?.openInWindow(tab); }, onClose: () => { void state.editors?.close(tab); },
      // Go to Definition into another file: in a tab of its own.
      openFile: (filePath, at) => openFileInPanel(idNow() as string, filePath, at) as Promise<void | false | InstanceType<typeof Viewer>>,
    }) as unknown as EditorTabPanel,
    onSelect: (tab) => selectFileTab(state, tab as FileTab),
    projectName: (tab) => page.editorProjectName(tab.path),
    // A file of no project's folders is relative to the session's.
    rootFor: (tab) => page.editorProjectRoot(tab.path)?.root || getProjectPathForSession(idNow() as string) || null,
    treeReveal: (tab) => sessionTreeReveal(state, tab),
    onActivate: (tab) => {
      if (!tab || state.currentTab?.type === 'diff') return;
      showingFile(state, tab.path);
      selectBrowserFile(idNow() as string, state, tab.path);
    },
    onRemove: (tab) => {
      if (state.selectedPath && page.projectEntryPath(state.projectPath, state.selectedPath) === tab.path) {
        state.selectedPath = '';
        renderProjectBrowser(idNow() as string);
      }
    },
    // The last file closed: the explorer stays, if it is open.
    onEmpty: () => {
      if (state.currentTab?.type !== 'diff') closeEmptyPanel(idNow() as string, state);
    },
  });
  state.editors = editors;
  return editors;
}

/** The explorer marks the file shown, when it is one of the session's project. */
function selectBrowserFile(sessionId: string, state: SessionState, filePath: string): void {
  const root = state.projectPath;
  if (!root || !(filePath.startsWith(`${root}/`) || filePath.startsWith(`${root}\\`))) return;
  const relativePath = filePath.slice(root.length + 1).split('\\').join('/');
  if (state.selectedPath === relativePath) return;
  state.selectedPath = relativePath;
  renderProjectBrowser(sessionId);
}

/**
 * Reveal in Explorer View for a session's tab: its file browser when the file
 * is in the session's folder, else the project's Files tab; null for neither.
 */
function sessionTreeReveal(state: SessionState, tab: EditorTab): (() => void) | null {
  const sessionId = sessionIdForState(state, currentSessionId);
  const root = sessionId ? getProjectPathForSession(sessionId) : '';
  const rel = root ? page.editorRelativePath(root, tab.path) : null;
  if (rel === null) return page.projectTreeReveal(tab);
  return () => { void revealInSessionBrowser(state, tab, rel); };
}

/** The session's file browser, open, with the file's folders open, its row selected and in sight. */
async function revealInSessionBrowser(state: SessionState, tab: EditorTab, relativePath: string): Promise<void> {
  await state.editors?.select(tab);
  const sessionId = sessionIdForState(state, currentSessionId);
  if (!sessionId || currentSessionId !== sessionId) return;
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

function closeEmptyPanel(sessionId: string, state: SessionState): void {
  state.currentTab = null;
  state.panelVisible = state.explorerVisible;
  if (currentSessionId !== sessionId) return;
  if (state.panelVisible) {
    showPanel(state);
    renderPanel(sessionId);
  } else {
    hidePanel();
  }
}

/** The files open when the app last closed come back with their session. */
function restoreFileTabs(sessionId: string, state: SessionState): void {
  if (state.editors || !terminalSplitEl || !localStorage.getItem(fileTabsKey(sessionId))) return;
  const tab = fileEditors(sessionId, state).lastUsed();
  if (!tab || state.currentTab) return;
  showingFile(state, tab.path);
  state.panelVisible = true;
}

/** Read a tab's file into it. One that cannot be read, with nothing unsaved kept, goes. */
async function loadFileTab(editors: EditorTabs, tab: FileTab, { quiet = false }: { quiet?: boolean } = {}): Promise<void> {
  let result: PanelFileData | null | undefined = tab.pending;
  if (!result) {
    try { result = await api().readFileForPanel(tab.path); } catch (err) { result = { ok: false, error: (err as Error).message }; }
  }
  if (!editors.tabs.includes(tab) || tab.loaded) return;
  // A newer read may have come while this one ran (openFileTab).
  result = tab.pending || result;
  tab.pending = null;
  // `pending` data (the CLI's openFile) has no `ok`.
  if (result && result.ok !== false) {
    editors.fill(tab, result.content, { ...result, filePath: tab.path });
    return;
  }
  // Unsaved text of a file that is gone is still shown, to be saved again.
  const draft = api().getDraft?.(tab.path);
  if (draft) {
    editors.fill(tab, draft.base, { missing: true });
    return;
  }
  editors.remove(tab);
  if (!quiet) alertOnTarget(result?.error || 'Unable to open the file.');
}

/** A tab picked, or brought back after a restart: read when needed, then shown. */
async function selectFileTab(state: SessionState, tab: FileTab, options?: { quiet?: boolean }): Promise<void> {
  const editors = state.editors as EditorTabs;
  if (state.currentTab?.type !== 'diff') showingFile(state, tab.path);
  if (!tab.loaded) {
    tab.loading ||= loadFileTab(editors, tab, options).finally(() => { tab.loading = null; });
    await tab.loading;
  }
  // Another file was asked for while this one was read.
  if (!tab.loaded || (state.currentTab?.type === 'file' && state.currentTab.filePath !== tab.path)) return;
  editors.activate(tab);
}

function showFileTab(sessionId: string, state: SessionState): void {
  const editors = fileEditors(sessionId, state);
  const tab = editors.find((state.currentTab as FileCurrent).filePath) as FileTab | null;
  if (!tab) return;
  if (!tab.loaded) void selectFileTab(state, tab, { quiet: true });
  else if (editors.active !== tab) editors.activate(tab);
  else (tab.panel as FileViewer | null)?.editorView?.requestMeasure?.();
}

function destroyCurrentTab(state: SessionState): void {
  const tab = state.currentTab;
  if (tab?.type !== 'diff' || !tab.editorView) return;
  tab.editorView.destroy();
  tab.editorView = null;
  // Clear stale search/goto-line bar references
  if (diffBodyEl) {
    delete diffBodyEl._cmSearchBar;
    delete diffBodyEl._cmGotoLine;
  }
}

export async function openFileInPanel(sessionId: string, filePath: string, location: { line?: number; column?: number } = {}): Promise<EditorTabPanel | null> {
  const state = getSessionState(sessionId);
  if (state.currentTab?.type === 'diff' && !state.currentTab.resolved) {
    alertOnTarget('Resolve or close the current diff before opening a file.');
    return null;
  }
  const request = state.fileOpenRequest = (state.fileOpenRequest || 0) + 1;
  // A file already open keeps its tab, with whatever is typed in it.
  const open = state.editors?.find(filePath);
  if (open?.loaded) {
    destroyCurrentTab(state);
    showingFile(state, filePath);
    state.panelVisible = true;
    state.editors?.activate(open);
    if (currentSessionId === sessionId) {
      showPanel(state);
      renderPanel(sessionId);
    }
    const viewer = open.panel as FileViewer;
    if (location.line) viewer.goToLocation(location.line, location.column);
    viewer.editorView?.focus?.();
    return open.panel;
  }
  const previousTab = state.currentTab;
  let result: PanelFileData | null | undefined;
  try { result = await api().readFileForPanel(filePath); } catch (err) { result = { ok: false, error: (err as Error).message }; }
  const effectiveSessionId = sessionIdForState(state, sessionId);
  if (!effectiveSessionId || currentSessionId !== effectiveSessionId || state.fileOpenRequest !== request || state.currentTab !== previousTab) return null;
  const draft = result?.ok ? null : api().getDraft?.(filePath);
  if (draft) {
    result = { ok: true, content: draft.base, missing: true };
  } else {
    if (await page.openUnsupportedFile(result, filePath)) return null;
    if (!result?.ok) { alertOnTarget(result?.error || 'Unable to open the file.'); return null; }
  }
  openFileTab(effectiveSessionId, { ...result, filePath, line: location.line, column: location.column });
  const tab = state.editors?.find(filePath) as FileTab | null | undefined;
  if (!tab) return null;
  await selectFileTab(state, tab);
  return tab.panel;
}

async function openProjectFile(sessionId: string, relativePath: string): Promise<void> {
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
  const open = state.editors?.find(page.projectEntryPath(requestedRoot, relativePath));
  if (open?.loaded) {
    await openFileInPanel(sessionId, open.path);
    return;
  }

  const result = await api().readProjectFile(requestedRoot, relativePath);
  if (state.projectPath !== requestedRoot || state.selectedPath !== relativePath) return;
  const effectiveSessionId = sessionIdForState(state, sessionId);
  if (!effectiveSessionId) return;
  if (await page.openUnsupportedFile(result, page.projectEntryPath(requestedRoot, relativePath), requestedRoot)) return;
  if (!result.ok) {
    state.selectedPath = '';
    state.browserError = result.error || 'Unable to preview file';
    if (currentSessionId === effectiveSessionId) renderProjectBrowser(effectiveSessionId);
    return;
  }

  openFileTab(effectiveSessionId, result as PanelFileData & { filePath: string });
}

export function closeAllDiffs(sessionId: string): void {
  const state = filePanelState.get(sessionId);
  if (state?.currentTab?.type === 'diff') leaveDiffTab(sessionId, state);
}

export function closeDiffByDiffId(sessionId: string, diffId: string): void {
  const state = filePanelState.get(sessionId);
  if (!state || !state.currentTab) return;
  if (state.currentTab.type !== 'diff' || state.currentTab.diffId !== diffId) return;

  state.currentTab.resolved = true;
  leaveDiffTab(sessionId, state);
}

/** The diff goes; the file shown before it, if any, is back. */
function leaveDiffTab(sessionId: string, state: SessionState): void {
  destroyCurrentTab(state);
  const file = state.editors?.active || state.editors?.lastUsed();
  state.currentTab = file ? { type: 'file', filePath: file.path } : null;
  state.panelVisible = state.explorerVisible || !!state.currentTab;
  if (currentSessionId === sessionId) {
    if (state.panelVisible) renderPanel(sessionId);
    else hidePanel();
  }
}

// ── Panel show/hide ────────────────────────────────────────────────

function showPanel(state: SessionState): void {
  if (!filePanelEl) return;
  shell.open = true;
  shell.handleDisplay = 'block';
  paintShell();
  // The width is the element's own: the resize drag writes it too.
  (filePanelEl as HTMLElement).style.width = (state.panelWidth || defaultPanelWidth()) + 'px';
  refitActiveTerminal();
}

function hidePanel(): void {
  if (!filePanelEl) return;
  shell.open = false;
  shell.handleDisplay = 'none';
  paintShell();
  (filePanelEl as HTMLElement).style.width = '0';
  refitActiveTerminal();
}

export function switchPanel(sessionId: string | null): void {
  currentSessionId = sessionId;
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

function updateMcpIndicator(): void {
  if (!headerControlsEl) return;
  const state = currentSessionId ? filePanelState.get(currentSessionId) : undefined;
  header.mcpDisplay = (currentSessionId && state && state.mcpActive) ? '' : 'none';
  paintHeader();
}

function updateProjectBrowserToggle(): void {
  if (!headerControlsEl) return;
  const state = currentSessionId ? filePanelState.get(currentSessionId) : null;
  header.explorerOn = !!state?.explorerVisible;
  paintHeader();
}

// ── Panel rendering ────────────────────────────────────────────────

function renderPanel(sessionId: string): void {
  if (!filePanelEl || currentSessionId !== sessionId) return;

  const state = getSessionState(sessionId);
  if (!state) return;

  renderProjectBrowser(sessionId);
  renderTabContent(sessionId, state.currentTab);
}

function renderTabContent(sessionId: string, tab: CurrentTab | null): void {
  const state = getSessionState(sessionId);

  for (const other of filePanelState.values()) {
    setHostDisplay(other.editorHost, other === state && tab?.type === 'file' ? 'flex' : 'none');
  }

  if (!tab) {
    shell.browserOnly = true;
    shell.workspaceDisplay = 'none';
    shell.viewerDisplay = 'none';
    shell.diffDisplay = 'none';
    paintShell();
    return;
  }

  shell.browserOnly = false;
  shell.workspaceDisplay = 'flex';

  if (tab.type === 'file') {
    shell.diffDisplay = 'none';
    shell.viewerDisplay = 'flex';
    paintShell();
    showFileTab(sessionId, state);
    // Made above when it was not there yet.
    setHostDisplay(state.editorHost, 'flex');
    paintShell();
  } else {
    // Diff mode
    shell.viewerDisplay = 'none';
    shell.diffDisplay = 'flex';
    paintShell();
    renderDiffContent(sessionId, tab);
  }
}

function renderDiffContent(sessionId: string, tab: DiffCurrent): void {
  const body = diffBodyEl as HTMLElement;
  body.replaceChildren();

  // Update diff toolbar info
  shell.diff.title = tab.label;
  shell.diff.path = tab.filePath || '';

  if (!tab.editorView) {
    if (diffMode() === 'inline') {
      tab.editorView = page.createUnifiedMergeViewer(body, tab.oldContent, tab.newContent, tab.filePath);
      tab._diffMode = 'inline';
    } else {
      tab.editorView = page.createMergeViewer(body, tab.oldContent, tab.newContent, tab.filePath);
      tab._diffMode = 'side-by-side';
    }
    const view = tab.editorView;
    view.dom.addEventListener('click', () => view.dom.focus());
  } else {
    body.appendChild(tab.editorView.dom);
  }

  // Accept/reject buttons
  if (!tab.resolved) {
    shell.diff.actionsDisplay = 'flex';
    shell.diff.answers = {
      accept: () => { void handleDiffAction(sessionId, tab, 'accept'); },
      reject: () => { void handleDiffAction(sessionId, tab, 'reject'); },
    };
  } else {
    shell.diff.actionsDisplay = 'none';
  }
  paintShell();
}

// ── Diff actions ───────────────────────────────────────────────────

export async function handleDiffAction(sessionId: string, tab: DiffCurrent, action: 'accept' | 'reject'): Promise<void> {
  if (tab.resolved) return;
  tab.resolved = true;

  let answered: Promise<boolean | undefined> | boolean | undefined;
  if (action === 'accept') {
    const editedContent = editedDiffText(tab);

    if (editedContent && editedContent !== tab.newContent) {
      answered = api().mcpDiffResponse(sessionId, tab.diffId, 'accept-edited', editedContent);
    } else {
      answered = api().mcpDiffResponse(sessionId, tab.diffId, 'accept', null);
    }
  } else {
    answered = api().mcpDiffResponse(sessionId, tab.diffId, 'reject', null);
  }

  shell.diff.actionsDisplay = 'none';
  paintShell();
  // The first answer wins; a paired phone may have given it a moment earlier.
  if (await answered === false) {
    closeDiffByDiffId(sessionId, tab.diffId);
    alertOnTarget('This change was already answered on a paired phone, so your answer was not used.');
  }
}

// ── IDE Emulation indicator and the browser button ─────────────────

export function toggleProjectBrowser(): void {
  if (!currentSessionId) return;
  const state = getSessionState(currentSessionId);
  state.explorerVisible = !state.explorerVisible;

  if (state.explorerVisible) {
    state.panelVisible = true;
    state.panelWidth = Math.max(state.panelWidth || 0, DEFAULT_BROWSER_PANEL_WIDTH);
    syncProjectPath(currentSessionId, state);
    showPanel(state);
    if (state.currentTab) renderProjectBrowser(currentSessionId);
    else renderPanel(currentSessionId);
  } else if (!state.currentTab) {
    state.panelVisible = false;
    hidePanel();
  } else {
    renderProjectBrowser(currentSessionId);
  }

  updateProjectBrowserToggle();
}

// ── The project browser ────────────────────────────────────────────

/** The refresh button: the folders are read again. */
function refreshProjectBrowser(): void {
  if (!currentSessionId) return;
  const state = getSessionState(currentSessionId);
  state.directoryCache.clear();
  state.loadingDirectories.clear();
  state.browserError = '';
  state.browserGeneration++;
  renderProjectBrowser(currentSessionId);
}

export function getProjectPathForSession(sessionId: string): string {
  return page.session(sessionId)?.projectPath || '';
}

function syncProjectPath(sessionId: string, state: SessionState): void {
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

function renderProjectBrowser(sessionId: string): void {
  if (!terminalSplitEl || currentSessionId !== sessionId) return;
  const state = getSessionState(sessionId);
  syncProjectPath(sessionId, state);

  shell.browser.display = state.explorerVisible ? 'flex' : 'none';
  if (!state.explorerVisible) {
    paintShell();
    return;
  }

  shell.browser.root = state.projectPath ? basename(state.projectPath) : 'Project files';
  shell.browser.rootTitle = state.projectPath || 'No project folder is available for this session';

  const messages: BrowserMessage[] = [];
  let entries: FileEntry[] | null = null;
  let load = false;
  if (!state.projectPath) {
    messages.push({ text: 'No project folder available', kind: 'empty' });
  } else {
    if (state.browserError) messages.push({ text: state.browserError, kind: 'error' });
    const rootEntries = state.directoryCache.get('');
    if (!rootEntries) {
      messages.push({ text: 'Loading files…', kind: 'loading' });
      load = true;
    } else if (!rootEntries.length) {
      messages.push({ text: 'This project folder is empty', kind: 'empty' });
    } else {
      entries = rootEntries;
    }
  }

  const root = state.projectPath;
  const handlers: BrowserTreeHandlers = {
    onToggleFolder: (entry, expanded) => {
      if (expanded) state.expandedPaths.delete(entry.relativePath);
      else state.expandedPaths.add(entry.relativePath);
      renderProjectBrowser(sessionId);
      if (!expanded && !state.directoryCache.has(entry.relativePath)) {
        loadProjectDirectory(sessionId, state, entry.relativePath);
      }
    },
    onOpenFile: (entry) => { void openProjectFile(sessionId, entry.relativePath); },
    bindRow: (row, entry) => page.bindFileEntryMenu(row, root, entry, () => openProjectFile(sessionId, entry.relativePath)),
  };
  shell.browser.tree = {
    key: ++browserGeneration,
    model: { messages, entries, expandedPaths: state.expandedPaths, directoryCache: state.directoryCache, selectedPath: state.selectedPath },
    handlers,
  };
  paintShell();

  if (load) {
    loadProjectDirectory(sessionId, state, '');
    return;
  }
  if (!entries) return;
  // Reveal in Explorer View: once the folders on the way are read, the row is brought in sight.
  if (!state.revealPath) return;
  const row = [...terminalSplitEl.querySelectorAll<HTMLElement>('#project-file-browser-tree .project-file-tree-row')].find(el => el.dataset.path === state.revealPath);
  if (!row) return;
  state.revealPath = '';
  row.scrollIntoView({ block: 'center' });
}

function loadProjectDirectory(sessionId: string, state: SessionState, relativePath: string): void {
  if (state.loadingDirectories.has(relativePath)) return;
  const requestedRoot = state.projectPath;
  const requestedGeneration = state.browserGeneration;
  state.loadingDirectories.add(relativePath);

  api().listProjectDirectory(requestedRoot, relativePath).then(result => {
    if (state.projectPath !== requestedRoot || state.browserGeneration !== requestedGeneration) return;
    if (result.ok) {
      state.directoryCache.set(relativePath, result.entries || []);
    } else {
      state.browserError = result.error || 'Unable to list project files';
      state.expandedPaths.delete(relativePath);
    }
  }).catch((err: unknown) => {
    if (state.projectPath !== requestedRoot || state.browserGeneration !== requestedGeneration) return;
    state.browserError = (err as Error | undefined)?.message || 'Unable to list project files';
    state.expandedPaths.delete(relativePath);
  }).finally(() => {
    if (state.projectPath !== requestedRoot || state.browserGeneration !== requestedGeneration) return;
    state.loadingDirectories.delete(relativePath);
    const effectiveSessionId = sessionIdForState(state, sessionId);
    if (effectiveSessionId && currentSessionId === effectiveSessionId) {
      renderProjectBrowser(effectiveSessionId);
    }
  });
}

/** False while a diff waiting for an answer is of a file this change would move or delete. */
export function canManageBrowserEntry(root: string, relativePath: string): boolean {
  const change: FileActionChange = { projectPath: root, relativePath, filePath: page.projectEntryPath(root, relativePath) };
  return ![...filePanelState.values()].some(state => state.currentTab?.type === 'diff'
    && !state.currentTab.resolved && page.remapFileActionPath(state.currentTab.filePath, change) === null);
}

export async function applyBrowserFileAction(change: FileActionChange): Promise<void> {
  for (const [sessionId, state] of filePanelState) {
    state.directoryCache.clear();
    state.loadingDirectories.clear();
    state.browserError = '';
    state.browserGeneration++;
    state.selectedPath = page.remapFileActionRelative(state.projectPath, state.selectedPath, change) || '';
    state.expandedPaths = new Set([...state.expandedPaths].map(rel => page.remapFileActionRelative(state.projectPath, rel, change)).filter((rel): rel is string => !!rel));

    for (const tab of [...(state.editors?.tabs || [])] as FileTab[]) {
      const next = page.remapFileActionPath(tab.path, change);
      if (next === tab.path) continue;
      // To the Trash: the tab goes, and its unsaved edits with it, as the question said.
      if (!next) { state.editors?.remove(tab, { discard: true }); continue; }
      if (state.currentTab?.type === 'file' && state.currentTab.filePath === tab.path) {
        state.currentTab = { type: 'file', filePath: next };
      }
      tab.pending = null;
      await state.editors?.relocate(tab, next);
    }

    const diff = state.currentTab;
    if (diff?.type !== 'diff') continue;
    const next = page.remapFileActionPath(diff.filePath, change);
    if (next === diff.filePath) continue;
    if (!next) {
      leaveDiffTab(sessionId, state);
    } else {
      diff.filePath = next;
      diff.label = basename(next);
      if (sessionId === currentSessionId) renderDiffContent(sessionId, diff);
    }
  }
  if (currentSessionId) {
    renderProjectBrowser(currentSessionId);
    const state = filePanelState.get(currentSessionId);
    if (!state?.currentTab) {
      renderTabContent(currentSessionId, null);
      if (!state?.panelVisible) hidePanel();
    }
  }
}

// ── Resize handle ──────────────────────────────────────────────────

/** The resize handle pressed: the panel follows the pointer until it is released. */
function startPanelResize(e: MouseEvent): void {
  const handle = filePanelResizeHandle;
  if (!handle) return;
  e.preventDefault();
  const startX = e.clientX;
  const startWidth = (filePanelEl as HTMLElement).offsetWidth;

  const onMouseMove = (move: MouseEvent): void => {
    // The panel is after the handle: it grows as the pointer goes left (ui/Splitter's math).
    (filePanelEl as HTMLElement).style.width = dragSize(startWidth, startX, move.clientX, MIN_PANEL_WIDTH, 'end') + 'px';
  };

  let stopMove: () => void = () => {};
  let stopUp: () => void = () => {};
  const onMouseUp = (): void => {
    handle.classList.remove('dragging');
    document.body.style.cursor = '';
    document.body.style.userSelect = '';
    stopMove();
    stopUp();

    const w = (filePanelEl as HTMLElement).offsetWidth;
    localStorage.setItem(PANEL_WIDTH_KEY, String(w));
    if (currentSessionId) {
      const state = getSessionState(currentSessionId);
      state.panelWidth = w;
    }

    refitActiveTerminal();
  };

  handle.classList.add('dragging');
  document.body.style.cursor = 'col-resize';
  document.body.style.userSelect = 'none';
  stopMove = listenOnBothWindows('document', 'mousemove', (event) => onMouseMove(event as MouseEvent));
  stopUp = listenOnBothWindows('document', 'mouseup', () => onMouseUp());
}

// ── Terminal refit ─────────────────────────────────────────────────

function refitActiveTerminal(): void {
  requestAnimationFrame(() => {
    if (currentSessionId) {
      const fitAddon = page.terminalOf(currentSessionId);
      if (fitAddon) {
        try { fitAddon.fit(); } catch { /* a terminal that is not shown cannot be fitted */ }
      }
    }
  });
}

// ── Utility ────────────────────────────────────────────────────────

export function basename(filePath: string | null | undefined): string {
  if (!filePath) return 'untitled';
  const parts = filePath.replace(/\\/g, '/').split('/');
  return parts[parts.length - 1] || 'untitled';
}
