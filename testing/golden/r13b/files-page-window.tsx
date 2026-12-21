// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// views/files/page.ts as the goldens' worlds give it (R23e): before R23 the module read the page's
// globals by their bare names; now it imports the modules that define them. The goldens stub those
// globals on window (PAGE_NAMES, PAGE_STUBS), so their page is this one, which reads window.
import type { EditorTabsHandle, EditorTabsOptions, FilePanel, MenuItem, MenuPosition, PanelOptions, StoredTab } from '../../../src/renderer/views/files/page';
import type { FilesProject } from '../../../src/renderer/views/files/files-list';
import { need } from '../../need-value';
import { element } from '../read';

/** The page's globals the Files tab reads, as the goldens' worlds set them. */
interface FilesWorld {
  activeTab?: string;
  cachedProjectTreeAll?: { projects?: FilesProject[] };
  openSessions?: Map<string, unknown>;
  filePanelState?: Map<string, unknown>;
  searchInput?: HTMLInputElement;
  PROJECT_WINDOW?: unknown;
  ICONS?: Record<string, (size: number) => string>;
  starIconSvg?(on: boolean, size: number): string;
  fileIconHtml?(name: string): string;
  formatDate?(date: Date): string;
  projectEditorStorageKey?(projectId: string | number, inWindow: boolean): string;
  fileTabsKey?(sessionId: string): string;
  storedEditorTabs?(key: string): StoredTab[];
  closeFileInEditors?(filePath: string, keys: string[]): Promise<boolean>;
  showContextMenu?(items: MenuItem[], position: MenuPosition): unknown;
  openUnsupportedFile?(result: unknown, filePath: string): Promise<boolean>;
  remapFileActionPath?(value: string, change: unknown): string | null;
  editorProjectName?(filePath: string): string;
  hideProjectChrome?(): void;
  EditorTabs?: new (host: HTMLElement, options: EditorTabsOptions) => EditorTabsHandle;
  ViewerPanel?: new (host: HTMLElement, options: PanelOptions) => FilePanel;
}

/** The page's global of a name: the jsdom window's, else the test realm's (where a bare name found them). */
function read(name: string | symbol): unknown {
  const own: unknown = Reflect.get(window, name);
  if (own !== undefined && own !== null) return own;
  const realm: unknown = Reflect.get(globalThis, name);
  return realm;
}
const world: FilesWorld = new Proxy({}, { get: (_t, name) => read(name) });

/** A function the world must have. */
function needed<K extends keyof FilesWorld>(name: K): NonNullable<FilesWorld[K]> {
  const value = world[name];
  if (typeof value !== 'function') throw new ReferenceError(`${name} is not defined`);
  return value;
}

export const page = {
  activeTab: (): string | undefined => world.activeTab,
  projects: (): FilesProject[] => world.cachedProjectTreeAll?.projects || [],
  sessionIds: (): string[] => [...(world.openSessions?.keys() ?? [])],
  filePanelIds: (): string[] => [...(world.filePanelState?.keys() ?? [])],
  searchValue: (): string => world.searchInput?.value ?? '',
  inProjectWindow: (): boolean => !!world.PROJECT_WINDOW,
  icons: (): Record<string, (size: number) => string> => need(world.ICONS, 'ICONS'),
  starIconSvg: (on: boolean, size: number): string => needed('starIconSvg')(on, size),
  fileIconHtml: (name: string): string => (typeof world.fileIconHtml === 'function' ? needed('fileIconHtml')(name) : ''),
  formatDate: (date: Date): string => needed('formatDate')(date),
  projectEditorStorageKey: (projectId: string | number, inWindow: boolean): string => needed('projectEditorStorageKey')(projectId, inWindow),
  fileTabsKey: (sessionId: string): string => needed('fileTabsKey')(sessionId),
  storedEditorTabs: (key: string): StoredTab[] => needed('storedEditorTabs')(key),
  closeFileInEditors: (filePath: string, keys: string[]): Promise<boolean> => needed('closeFileInEditors')(filePath, keys),
  showContextMenu: (items: MenuItem[], position: MenuPosition): unknown => needed('showContextMenu')(items, position),
  openUnsupportedFile: (result: unknown, filePath: string): Promise<boolean> => needed('openUnsupportedFile')(result, filePath),
  remapFileActionPath: (value: string, change: unknown): string | null => needed('remapFileActionPath')(value, change),
  editorProjectName: (filePath: string): string => needed('editorProjectName')(filePath),
  hideProjectChrome: (): void => { if (typeof world.hideProjectChrome === 'function') needed('hideProjectChrome')(); },
  newEditorTabs: (host: HTMLElement, options: EditorTabsOptions): EditorTabsHandle => new (needed('EditorTabs'))(host, options),
  newViewerPanel: (host: HTMLElement, options: PanelOptions): FilePanel => new (needed('ViewerPanel'))(host, options),
  el: (id: string): HTMLElement => element(document.getElementById(id)),
};
