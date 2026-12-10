// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the Files tab and the note panel read from the rest of the page: the app
// shell's state, the editor tabs, the viewer, the menus... imported from the
// modules that define them, always read at call time (modules import each
// other in a cycle). They run in index.html only (the main window, the
// project, session and note windows), where every one of them is there.
import { fileIconHtml } from '../../ui/file-icons';
import { app, el as appEl, openSessions, projectWindow } from '../../app/shell/state';
import { showContextMenu } from '../../ui/context-menu';
import { ICONS } from '../../ui/icons';
import type { MenuEntry } from '../../ui/menu-model';
import { formatDate } from '../../ui/utils';
import { projectEditorStorageKey } from '../project-files/files-tab';
import { hideProjectChrome } from '../project-page/routing';
import { starIconSvg } from '../sidebar/sessions/model';
import { byIdInPage } from '../sidebar/page-lookups';
import { EditorTabs, closeFileInEditors, editorProjectName, storedEditorTabs } from '../viewer/editor-tabs';
import { openUnsupportedFile, remapFileActionPath } from '../viewer/file-actions';
import { ViewerPanel } from '../viewer/viewer-panel';
import { fileTabsKey, getFilePanelState } from './file-panel';
import type { FilesProject } from './files-list';

/** An item of the context menu (projects-view.js showContextMenu). */
export interface MenuItem {
  label?: string;
  icon?: string;
  disabled?: boolean;
  danger?: boolean;
  sep?: boolean;
  onClick?: () => unknown;
}

export interface MenuPosition {
  x: number;
  y: number;
}

/** The viewer of a tab or of the note (ViewerPanel), as the Files tab and the note use it. */
export interface FilePanel {
  filePath?: string;
  previewMode?: boolean;
  toolbar: { el: HTMLElement };
  editorView?: { focus(): void; requestMeasure(): void } | null;
  open(title: string, filePath: string, content: string, read?: unknown): unknown;
  goToLocation(line: number, column?: number): void;
  isDirty(): boolean;
  flush(): Promise<unknown>;
  destroy(): void;
}

/** A tab of the main area's editor (EditorTabs). */
export interface EditorTab {
  path: string;
  loaded: boolean;
  panel: FilePanel;
}

/** The result of a file read for the panel (main.js read-file-for-panel). */
export interface FileRead {
  ok?: boolean;
  error?: string;
  content?: string;
  [key: string]: unknown;
}

/** The editor of the main area, as files-view.ts drives it. */
export interface EditorTabsHandle {
  tabs: EditorTab[];
  find(filePath: string): EditorTab | undefined;
  add(filePath: string): EditorTab;
  fill(tab: EditorTab, content: string, read: FileRead | { missing: true }): void;
  activate(tab: EditorTab): void;
  remove(tab: EditorTab, options?: { discard?: boolean }): void;
  lastUsed(): { path: string } | null | undefined;
  relocate(tab: EditorTab, filePath: string): Promise<unknown>;
}

export interface EditorTabsOptions {
  storageKey: string;
  createPanel: (element: HTMLElement, tab: EditorTab, shared: object) => unknown;
  onSelect: (tab: EditorTab) => unknown;
  projectName: (tab: EditorTab) => string;
  onActivate: (tab: EditorTab | null) => void;
  onEmpty: () => void;
}

/** The options a ViewerPanel is made with here (viewer-panel.ts ViewerPanelOptions, the ones used). */
export interface PanelOptions {
  copyPath?: boolean;
  copyContent?: boolean;
  language?: string;
  storageKey?: string;
  autosaveMs?: number;
  onSave?: (filePath: string, content: string, options?: { create?: boolean }) => unknown;
  onClose?: () => void;
  onPopOut?: () => void;
  openFile?: (filePath: string, at?: { line?: number; column?: number }) => unknown;
  openLinked?: (filePath: string) => unknown;
  [key: string]: unknown;
}

/** An editor's remembered tab (editor-tabs.ts storedEditorTabs). */
export interface StoredTab {
  path: string;
  data?: { projectId?: string | number | null } | null;
}

type EditorTabsClass = new (host: HTMLElement, options: EditorTabsOptions) => EditorTabsHandle;
type ViewerPanelClass = new (host: HTMLElement, options: PanelOptions) => FilePanel;

export const page = {
  activeTab: (): string | undefined => app.activeTab,
  projects: (): FilesProject[] => (app.cachedProjectTreeAll as unknown as { projects?: FilesProject[] } | undefined)?.projects || [],
  sessionIds: (): string[] => [...openSessions.keys()],
  filePanelIds: (): string[] => [...getFilePanelState().keys()],
  searchValue: (): string => (appEl('searchInput') as HTMLInputElement | null)?.value ?? '',
  inProjectWindow: (): boolean => !!projectWindow(),
  icons: (): Record<string, (size: number) => string> => ICONS as unknown as Record<string, (size: number) => string>,
  starIconSvg: (on: boolean, size: number): string => starIconSvg(on, size),
  /** The file's icon markup. */
  fileIconHtml: (name: string): string => fileIconHtml(name),
  formatDate: (date: Date): string => formatDate(date),
  projectEditorStorageKey: (projectId: string | number, inWindow: boolean): string => projectEditorStorageKey(String(projectId), inWindow),
  fileTabsKey: (sessionId: string): string => fileTabsKey(sessionId),
  storedEditorTabs: (key: string): StoredTab[] => storedEditorTabs(key) as unknown as StoredTab[],
  closeFileInEditors: (filePath: string, keys: string[]): Promise<boolean> => closeFileInEditors(filePath, keys),
  showContextMenu: (items: MenuItem[], position: MenuPosition): unknown => showContextMenu(items as MenuEntry[], position),
  openUnsupportedFile: (result: unknown, filePath: string): Promise<boolean> => openUnsupportedFile(result as { code?: string } | null, filePath),
  remapFileActionPath: (path: string, change: unknown): string | null => remapFileActionPath(path, change as Parameters<typeof remapFileActionPath>[1]) as string | null,
  editorProjectName: (filePath: string): string => editorProjectName(filePath),
  hideProjectChrome: (): void => hideProjectChrome(),
  newEditorTabs: (host: HTMLElement, options: EditorTabsOptions): EditorTabsHandle => new (EditorTabs as unknown as EditorTabsClass)(host, options),
  newViewerPanel: (host: HTMLElement, options: PanelOptions): FilePanel => new (ViewerPanel as unknown as ViewerPanelClass)(host, options),
  /** An element of the page by id (the shell's element table in app/shell/state.ts names the same ones). */
  el: (id: string): HTMLElement => byIdInPage(id) as HTMLElement,
};
