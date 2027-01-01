// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the session file panel (file-panel.tsx) keeps for each session: the tab shown, and the panel's own state.
import type { EditorTabs } from '../viewer/editor-tabs';
import type { ViewerPanel } from '../viewer/viewer-panel';
import type { FileEntry } from '../viewer/file-actions';
import type { DiffView } from './file-panel-page';

/** The file shown: its tab is in the session's EditorTabs. */
export interface FileCurrent {
  type: 'file';
  filePath: string;
}

/** A diff shown, in the files' place. */
export interface DiffCurrent {
  type: 'diff';
  label: string;
  filePath: string;
  diffId: string;
  oldContent: string;
  /** The version of the file a save writes over unasked: the one read, then the one last saved. */
  version?: string | undefined;
  newContent: string;
  resolved: boolean;
  editorView: DiffView | null;
  _diffMode?: 'inline' | 'side-by-side';
}

export type CurrentTab = FileCurrent | DiffCurrent;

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
  editors: EditorTabs<ViewerPanel> | null;
  editorHost: HTMLElement | null;
  revealPath?: string;
  fileOpenRequest?: number;
}
