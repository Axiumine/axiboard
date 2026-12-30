// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the parts of the session file panel (file-panel.tsx) share: each session's
// state, the session shown, the panel's saved settings, and the calls a part
// makes to one that imports it.
import { present } from '../../../common/present';
import { messageOf } from '../../../common/unknown-values';
import type { FileReadAnswer, WindowApi } from '../../../common/ipc/types';
import type { ViewerPanel } from '../viewer/viewer-panel';
import type { page } from './file-panel-page';
import type { CurrentTab, SessionState } from './file-panel-types';

/** A file read for the panel, or the data of the CLI's openFile (which has no `ok`), with where to go in it. */
export type PanelFileData = FileReadAnswer & Partial<Record<'line' | 'column', number | undefined>>;

export interface Location {
  line?: number | undefined;
  column?: number | undefined;
}

/** window.api; a preload without drafts reads none. */
type PanelApi = Omit<WindowApi, 'getDraft'> & Partial<Pick<WindowApi, 'getDraft'>>;

export const api = (): PanelApi => window.api;

/** What file-panel.tsx binds when it loads: the page's boundary, and the calls into the parts that import the caller. */
export interface PanelCalls {
  page: typeof page;
  renderPanel: (sessionId: string) => void;
  renderTabContent: (sessionId: string, tab: CurrentTab | null) => void;
  openFileInPanel: (sessionId: string, filePath: string, location?: Location) => Promise<ViewerPanel | null>;
  openProjectFile: (sessionId: string, relativePath: string) => Promise<void>;
  refreshBrowser: () => void;
  toggleBrowser: () => void;
  toggleDiffMode: () => void;
  saveDiff: () => Promise<void>;
  close: () => void;
}

let bound: PanelCalls | null = null;

export function bindPanelCalls(calls: PanelCalls): void {
  bound = calls;
}

export const calls = (): PanelCalls => present(bound, 'file panel calls');

// ── Saved settings ─────────────────────────────────────────────────

export const PANEL_WIDTH_KEY = 'filePanelWidth';
const DIFF_MODE_KEY = 'filePanelDiffMode';

// The legacy file read both from localStorage when it loaded; here the first
// time they are needed (always before the first drag or toggle), and again
// after resetPanelStore().
let defaultPanelWidthValue: number | null = null;
let diffModeValue: string | null = null;

export const defaultPanelWidth = (): number => (defaultPanelWidthValue ??= parseInt(localStorage.getItem(PANEL_WIDTH_KEY) ?? '', 10) || 450);
export const diffMode = (): string => (diffModeValue ??= localStorage.getItem(DIFF_MODE_KEY) || 'side-by-side');

export function switchDiffMode(): void {
  diffModeValue = diffMode() === 'inline' ? 'side-by-side' : 'inline';
  localStorage.setItem(DIFF_MODE_KEY, diffModeValue);
}

// ── The sessions ───────────────────────────────────────────────────

export let filePanelState = new Map<string, SessionState>();

let currentSessionId: string | null = null;

/** The session whose panel is shown (the page reads it by the name currentPanelSessionId). */
export const currentPanel = {
  get sessionId(): string | null {
    return currentSessionId;
  },
  set sessionId(value: string | null) {
    currentSessionId = value;
  },
};

export function resetPanelStore(): void {
  filePanelState = new Map();
  currentSessionId = null;
  defaultPanelWidthValue = null;
  diffModeValue = null;
}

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

export function sessionIdForState(state: SessionState, fallbackId: string | null): string | null {
  if (fallbackId !== null && filePanelState.get(fallbackId) === state) return fallbackId;
  for (const [sessionId, candidate] of filePanelState) {
    if (candidate === state) return sessionId;
  }
  return null;
}

// ── Files ──────────────────────────────────────────────────────────

export function fileTabsKey(sessionId: string): string {
  return `filePanelTabs:${sessionId}`;
}

export async function readPanelFile(filePath: string): Promise<PanelFileData | null | undefined> {
  try {
    return await api().readFileForPanel(filePath);
  } catch (err) {
    return { ok: false, error: messageOf(err) };
  }
}

export function basename(filePath: string | null | undefined): string {
  if (!filePath) return 'untitled';
  const parts = filePath.replace(/\\/g, '/').split('/');
  return parts[parts.length - 1] || 'untitled';
}
