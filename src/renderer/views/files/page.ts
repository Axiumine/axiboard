// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the Files tab and the note panel read from the rest of the page: the app
// shell's state, the editor tabs, the viewer, the menus... imported from the
// modules that define them, always read at call time, so a test can stand in
// for one. They run in index.html only (the main window, the
// project, session and note windows), where every one of them is there.
import { listTab } from '../../app/shell/list-in-sight';
import { fileIconHtml } from '../../ui/file-icons';
import { projectChrome } from './project-chrome';
import { app, el as appEl, openSessions, projectWindow } from '../../app/shell/state';
import { showContextMenu } from '../../ui/context-menu';
import { ICONS } from '../../ui/icons';
import { formatDate } from '../../ui/utils';
import { projectEditorStorageKey } from '../project-files/files-tab';
import { starIconSvg } from '../../ui/star-icon';
import { byIdInPage } from '../sidebar/page-lookups';
import { EditorTabs, closeFileInEditors, editorProjectName, storedEditorTabs } from '../viewer/editor-tabs';
import { openUnsupportedFile, remapFileActionPath } from '../viewer/file-actions';
import { ViewerPanel } from '../viewer/viewer-panel';
import { fileTabsKey, getFilePanelState } from './file-panel';
import type { FilesProject } from './files-list';
import type { FileActionChange } from '../viewer/file-actions';
import { present } from '../../../common/present';
import type { FileReadAnswer } from '../../../common/ipc/types';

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
export type FileRead = FileReadAnswer;

/** The editor of the main area, as files-view.ts drives it. */
export interface EditorTabsHandle {
  tabs: EditorTab[];
  find(filePath: string): EditorTab | undefined;
  add(filePath: string): EditorTab;
  fill(tab: EditorTab, content: unknown, read: FileRead | { missing: true }): void;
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
  onSave?: (filePath: string, content: string, options?: { create?: boolean; expectedVersion?: string; eolChosen?: boolean }) => unknown;
  /** The viewer ignores what these two answer. */
  onClose?: () => unknown;
  onPopOut?: () => unknown;
  openFile?: (filePath: string, at?: { line?: number; column?: number }) => unknown;
  openLinked?: (filePath: string) => unknown;
  [key: string]: unknown;
}

/** An editor's remembered tab (editor-tabs.ts storedEditorTabs). */
export interface StoredTab {
  path: string;
  data?: { projectId?: string | number | null } | null;
}

/**
 * A real EditorTabs as the Files tab's own handle sees it: the same members, where `find` says none with undefined and
 * a tab's viewer is the one `createPanel` made (the overload says so; Reflect.construct makes it).
 */
function editorTabs(host: HTMLElement, options: EditorTabsOptions): EditorTabsHandle;
function editorTabs(host: HTMLElement, options: EditorTabsOptions): unknown {
  return Reflect.construct(EditorTabs, [host, options]) as unknown;
}

/** A real ViewerPanel as the Files tab's narrow panel sees it (its options say more than the tab gives: the overload says so). */
function viewerPanel(host: HTMLElement, options: PanelOptions): FilePanel;
function viewerPanel(host: HTMLElement, options: PanelOptions): unknown {
  return Reflect.construct(ViewerPanel, [host, options]) as unknown;
}

/** The project tree as the Files tab reads it (none before the first one is read). */
const projectTree = (): { projects?: FilesProject[] } | undefined => app.cachedProjectTreeAll;

export const page = {
  activeTab: (): string | undefined => listTab(),
  projects: (): FilesProject[] => projectTree()?.projects || [],
  sessionIds: (): string[] => [...openSessions.keys()],
  filePanelIds: (): string[] => [...getFilePanelState().keys()],
  searchValue: (): string => (appEl('searchInput') as HTMLInputElement | null)?.value ?? '',
  inProjectWindow: (): boolean => !!projectWindow(),
  icons: (): typeof ICONS => ICONS,
  starIconSvg: (on: boolean, size: number): string => starIconSvg(on, size),
  /** The file's icon markup. */
  fileIconHtml: (name: string): string => fileIconHtml(name),
  formatDate: (date: Date): string => formatDate(date),
  projectEditorStorageKey: (projectId: string | number, inWindow: boolean): string => projectEditorStorageKey(String(projectId), inWindow),
  fileTabsKey: (sessionId: string): string => fileTabsKey(sessionId),
  storedEditorTabs: (key: string): StoredTab[] => storedEditorTabs(key),
  closeFileInEditors: (filePath: string, keys: string[]): Promise<boolean> => closeFileInEditors(filePath, keys),
  showContextMenu: (items: MenuItem[], position: MenuPosition): unknown => showContextMenu(items, position),
  openUnsupportedFile: (result: { code?: string } | null | undefined, filePath: string): Promise<boolean> => openUnsupportedFile(result, filePath),
  remapFileActionPath: (path: string, change: FileActionChange): string | null | undefined => remapFileActionPath(path, change),
  editorProjectName: (filePath: string): string => editorProjectName(filePath),
  hideProjectChrome: (): void => projectChrome.hideProjectChrome(),
  newEditorTabs: (host: HTMLElement, options: EditorTabsOptions): EditorTabsHandle => editorTabs(host, options),
  newViewerPanel: (host: HTMLElement, options: PanelOptions): FilePanel => viewerPanel(host, options),
  /** An element of the page by id (the shell's element table in app/shell/state.ts names the same ones). */
  el: (id: string): HTMLElement => present(byIdInPage(id), `#${id}`),
};
