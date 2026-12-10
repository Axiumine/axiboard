// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// views/files/page.ts as the goldens' worlds give it (R23e): before R23 the module read the page's
// globals by their bare names; now it imports the modules that define them. The goldens stub those
// globals on window (PAGE_NAMES, PAGE_STUBS), so their page is this one, which reads window.
import type { EditorTabsHandle, EditorTabsOptions, FilePanel, MenuItem, MenuPosition, PanelOptions, StoredTab } from '../../../src/renderer/views/files/page';
import type { FilesProject } from '../../../src/renderer/views/files/files-list';

type Rec = Record<string, unknown>;
/** The page's globals: the jsdom window's, else the test realm's (where a bare name found them). */
const w = (): Rec => new Proxy({}, {
  get: (_t, name: string) => (window as unknown as Rec)[name] ?? (globalThis as unknown as Rec)[name],
}) as Rec;
const fn = <F,>(name: string): F => {
  const value = w()[name];
  if (typeof value !== 'function') throw new ReferenceError(`${name} is not defined`);
  return value as F;
};

export const page = {
  activeTab: (): string | undefined => w().activeTab as string | undefined,
  projects: (): FilesProject[] => (w().cachedProjectTreeAll as { projects?: FilesProject[] } | undefined)?.projects || [],
  sessionIds: (): string[] => [...((w().openSessions as Map<string, unknown> | undefined)?.keys() ?? [])],
  filePanelIds: (): string[] => [...((w().filePanelState as Map<string, unknown> | undefined)?.keys() ?? [])],
  searchValue: (): string => (w().searchInput as HTMLInputElement | undefined)?.value ?? '',
  inProjectWindow: (): boolean => !!w().PROJECT_WINDOW,
  icons: (): Record<string, (size: number) => string> => w().ICONS as Record<string, (size: number) => string>,
  starIconSvg: (on: boolean, size: number): string => fn<(on: boolean, size: number) => string>('starIconSvg')(on, size),
  fileIconHtml: (name: string): string => (typeof w().fileIconHtml === 'function' ? fn<(name: string) => string>('fileIconHtml')(name) : ''),
  formatDate: (date: Date): string => fn<(date: Date) => string>('formatDate')(date),
  projectEditorStorageKey: (projectId: string | number, inWindow: boolean): string => fn<(id: string | number, inWindow: boolean) => string>('projectEditorStorageKey')(projectId, inWindow),
  fileTabsKey: (sessionId: string): string => fn<(id: string) => string>('fileTabsKey')(sessionId),
  storedEditorTabs: (key: string): StoredTab[] => fn<(key: string) => StoredTab[]>('storedEditorTabs')(key),
  closeFileInEditors: (filePath: string, keys: string[]): Promise<boolean> => fn<(p: string, k: string[]) => Promise<boolean>>('closeFileInEditors')(filePath, keys),
  showContextMenu: (items: MenuItem[], position: MenuPosition): unknown => fn<(i: MenuItem[], p: MenuPosition) => unknown>('showContextMenu')(items, position),
  openUnsupportedFile: (result: unknown, filePath: string): Promise<boolean> => fn<(r: unknown, p: string) => Promise<boolean>>('openUnsupportedFile')(result, filePath),
  remapFileActionPath: (value: string, change: unknown): string | null => fn<(v: string, c: unknown) => string | null>('remapFileActionPath')(value, change),
  editorProjectName: (filePath: string): string => fn<(p: string) => string>('editorProjectName')(filePath),
  hideProjectChrome: (): void => { if (typeof w().hideProjectChrome === 'function') fn<() => void>('hideProjectChrome')(); },
  newEditorTabs: (host: HTMLElement, options: EditorTabsOptions): EditorTabsHandle => new (fn<new (h: HTMLElement, o: EditorTabsOptions) => EditorTabsHandle>('EditorTabs'))(host, options),
  newViewerPanel: (host: HTMLElement, options: PanelOptions): FilePanel => new (fn<new (h: HTMLElement, o: PanelOptions) => FilePanel>('ViewerPanel'))(host, options),
  el: (id: string): HTMLElement => document.getElementById(id) as HTMLElement,
};
