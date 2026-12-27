// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A stand-in for the page boundary of the sidebar's Files tab (src/renderer/views/files/page.ts) that a test
// drives by hand: every member is a vi.fn with a plain default, the editor of the main area is a list of tabs
// kept in memory, and the elements the tab shows and hides are made when asked for.
import { vi } from 'vitest';
import type { Mock } from 'vitest';
import type { EditorTab, EditorTabsHandle, EditorTabsOptions, FilePanel, MenuItem, PanelOptions, StoredTab } from '../../src/renderer/views/files/page';
import type { FilesProject } from '../../src/renderer/views/files/files-list';
import { callsOf } from '../must';

/** A panel of the editor that remembers how it was made and what it was asked. */
export interface FakePanel extends FilePanel {
  options: PanelOptions;
  dirty: boolean;
}

export interface FakeTabs extends EditorTabsHandle {
  options: EditorTabsOptions;
  stored: { path: string } | null;
}

const stubPanel = (options: PanelOptions): FakePanel => ({
  options,
  dirty: false,
  toolbar: { el: document.createElement('div') },
  open: vi.fn(),
  goToLocation: vi.fn(),
  isDirty() {
    return this.dirty;
  },
  flush: vi.fn(() => Promise.resolve()),
  destroy: vi.fn(),
});

/** The editor of the main area: tabs in a list, `find` and `add` as the real one answers them. */
function fakeTabs(options: EditorTabsOptions): FakeTabs {
  const tabs: EditorTab[] = [];
  const handle: FakeTabs = {
    options,
    stored: null,
    tabs,
    find: (filePath) => tabs.find((tab) => tab.path === filePath),
    add(filePath) {
      const existing = tabs.find((tab) => tab.path === filePath);
      if (existing) return existing;
      const tab: EditorTab = { path: filePath, loaded: false, panel: stubPanel({}) };
      tabs.push(tab);
      return tab;
    },
    fill: vi.fn((tab: EditorTab) => {
      tab.loaded = true;
    }),
    activate: vi.fn(),
    remove: vi.fn((tab: EditorTab) => {
      const at = tabs.indexOf(tab);
      if (at >= 0) tabs.splice(at, 1);
    }),
    lastUsed: () => handle.stored,
    relocate: vi.fn(() => Promise.resolve()),
  };
  return handle;
}

/** The element of the page with this id, made in the body the first time. */
export function pageElement(id: string): HTMLElement {
  let el = document.getElementById(id);
  if (!el) {
    el = document.createElement('div');
    el.id = id;
    document.body.append(el);
  }
  return el;
}

export function makePage() {
  const stored = new Map<string, StoredTab[]>();
  const shown: { items: MenuItem[]; position: { x: number; y: number } }[] = [];
  return {
    stored,
    shown,
    activeTab: vi.fn((): string | undefined => 'memory'),
    projects: vi.fn((): FilesProject[] => []),
    sessionIds: vi.fn((): string[] => []),
    filePanelIds: vi.fn((): string[] => []),
    searchValue: vi.fn((): string => ''),
    inProjectWindow: vi.fn((): boolean => false),
    icons: vi.fn((): Record<string, (size: number) => string> => ({
      schedule: (size) => `<i class="schedule-${size}"></i>`,
      popOut: (size) => `<i class="pop-out-${size}"></i>`,
      folderOpen: (size) => `<i class="folder-open-${size}"></i>`,
    })),
    starIconSvg: vi.fn((on: boolean, size: number): string => `<i class="star-${on}-${size}"></i>`),
    fileIconHtml: vi.fn((name: string): string => `<i class="file-${name}"></i>`),
    formatDate: vi.fn((date: Date): string => `on ${date.getUTCFullYear()}`),
    projectEditorStorageKey: vi.fn((id: string | number, inWindow: boolean): string => `project:${id}:${inWindow}`),
    fileTabsKey: vi.fn((sessionId: string): string => `session:${sessionId}`),
    storedEditorTabs: vi.fn((key: string): StoredTab[] => stored.get(key) ?? []),
    closeFileInEditors: vi.fn((): Promise<boolean> => Promise.resolve(true)),
    showContextMenu: vi.fn((items: MenuItem[], position: { x: number; y: number }): unknown => {
      shown.push({ items, position });
      return null;
    }),
    openUnsupportedFile: vi.fn((): Promise<boolean> => Promise.resolve(false)),
    remapFileActionPath: vi.fn((path: string): string | null => path),
    editorProjectName: vi.fn((filePath: string): string => `project of ${filePath}`),
    hideProjectChrome: vi.fn(),
    newEditorTabs: vi.fn((_host: HTMLElement, options: EditorTabsOptions): EditorTabsHandle => fakeTabs(options)),
    newViewerPanel: vi.fn((_host: HTMLElement, options: PanelOptions): FilePanel => stubPanel(options)),
    el: vi.fn((id: string): HTMLElement => pageElement(id)),
  };
}

export type MockFilesPage = ReturnType<typeof makePage>;

/** The first argument of each call a mock got. */
export function firstArgs(mock: Mock): unknown[] {
  return callsOf(mock).map((call) => call[0]);
}
