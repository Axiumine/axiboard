// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The page boundary of the session file panel (src/renderer/views/files/file-panel-page.ts) for the coverage tests of
// the panel: a stand-in for the session's EditorTabs and its viewers, the diff views, and a mock for each other member.
import { vi } from 'vitest';
import type { Mock } from 'vitest';
import type { PanelFileData } from '../../src/renderer/views/files/file-panel';

/** A viewer of a tab: what the panel asks of it. */
export interface FakeViewer {
  options: Record<string, unknown>;
  dirty: boolean;
  isDirty(): boolean;
  goToLocation: Mock;
  editorView: { requestMeasure: Mock; focus: Mock };
}

/** A tab of the session's EditorTabs. */
export interface FakeTab {
  path: string;
  loaded: boolean;
  panel: FakeViewer | null;
  pending?: PanelFileData | null;
  loading?: Promise<void> | null;
}

export const viewers: FakeViewer[] = [];

export class FakeViewerPanel implements FakeViewer {
  dirty = false;
  goToLocation = vi.fn();
  editorView = { requestMeasure: vi.fn(), focus: vi.fn() };
  options: Record<string, unknown>;
  constructor(_host: HTMLElement, options: Record<string, unknown>) {
    this.options = options;
    viewers.push(this);
  }
  isDirty(): boolean {
    return this.dirty;
  }
}

/** What the panel gives the session's EditorTabs to call back. */
export interface TabsCallbacks {
  storageKey: string;
  createPanel(host: HTMLElement, tab: FakeTab, shared: object): FakeViewer;
  onSelect(tab: FakeTab): Promise<void>;
  projectName(tab: FakeTab): string;
  rootFor(tab: FakeTab): string | null;
  treeReveal(tab: FakeTab): (() => void) | null;
  onActivate(tab: FakeTab | null): void;
  onRemove(tab: FakeTab): void;
  onEmpty(): void;
}

/** The session's EditorTabs, as far as the panel drives it. */
export class FakeEditorTabs {
  static readonly all: FakeEditorTabs[] = [];
  tabs: FakeTab[] = [];
  active: FakeTab | null = null;
  last: FakeTab | null = null;
  host: HTMLElement;
  options: TabsCallbacks;
  constructor(host: HTMLElement, options: TabsCallbacks) {
    this.host = host;
    this.options = options;
    FakeEditorTabs.all.push(this);
  }
  find(path: string): FakeTab | null {
    return this.tabs.find((tab) => tab.path === path) ?? null;
  }
  lastUsed(): FakeTab | null {
    return this.last;
  }
  add(path: string): FakeTab {
    const known = this.find(path);
    if (known) return known;
    const tab: FakeTab = { path, loaded: false, panel: null };
    this.tabs.push(tab);
    return tab;
  }
  fill = vi.fn<(tab: FakeTab, content: unknown, data: unknown) => void>((tab) => {
    tab.loaded = true;
    tab.panel ??= new FakeViewerPanel(this.host, {});
  });
  activate = vi.fn((tab: FakeTab) => {
    this.active = tab;
    this.options.onActivate(tab);
  });
  select = vi.fn((tab: FakeTab) => {
    this.activate(tab);
    return Promise.resolve();
  });
  remove = vi.fn<(tab: FakeTab, options?: unknown) => void>((tab) => {
    this.tabs.splice(this.tabs.indexOf(tab), 1);
    if (this.active === tab) this.active = null;
    this.options.onRemove(tab);
    if (!this.tabs.length) this.options.onEmpty();
  });
  close = vi.fn((tab: FakeTab) => {
    this.remove(tab);
    return Promise.resolve(true);
  });
  openInWindow = vi.fn<(tab: FakeTab) => Promise<boolean>>(() => Promise.resolve(true));
  relocate = vi.fn((tab: FakeTab, path: string) => {
    tab.path = path;
    return Promise.resolve();
  });
  destroy = vi.fn();
  setStorageKey = vi.fn();
}

/** A diff view of the editor bundle. */
export interface FakeDiff {
  dom: HTMLElement;
  destroy: Mock;
  state: { doc: { toString(): string } };
  b?: FakeDiff;
}
/** A diff view put in its parent, as the editor bundle's are; a side by side one has its editable side. */
const diffView = (parent: HTMLElement, text: string, withB: boolean): FakeDiff => {
  const view: FakeDiff = {
    dom: document.createElement('div'),
    destroy: vi.fn(),
    state: { doc: { toString: () => text } },
    ...(withB ? { b: { dom: document.createElement('div'), destroy: vi.fn(), state: { doc: { toString: () => text } } } } : {}),
  };
  parent.append(view.dom);
  return view;
};

const sessions = new Map<string, { projectPath?: string }>();
const fits = new Map<string, { fit: Mock }>();
export const world = { sessions, fits };

/** The page boundary of the panel, with a plain default for each member. */
export const panelPage = {
  indexHooks: vi.fn(),
  editorTabs: vi.fn(() => FakeEditorTabs),
  viewerPanel: vi.fn(() => FakeViewerPanel),
  projectEntryPath: vi.fn((root: string, relativePath?: string): string => `${root}/${relativePath ?? ''}`),
  remapFileActionPath: vi.fn<(value: string | null | undefined, change: unknown) => string | null | undefined>((value) => value),
  remapFileActionRelative: vi.fn<(root: string, relativePath: string | null | undefined, change: unknown) => string | null | undefined>((_root, relativePath) => relativePath),
  openUnsupportedFile: vi.fn<(result: unknown, filePath: string, root?: string) => Promise<boolean>>(() => Promise.resolve(false)),
  bindFileEntryMenu: vi.fn(),
  editorProjectName: vi.fn((filePath: string): string => filePath.split('/').pop() ?? filePath),
  editorProjectRoot: vi.fn<(filePath: string) => { root: string } | null>(() => null),
  editorRelativePath: vi.fn((root: string | null | undefined, filePath: string): string | null => (root && filePath.startsWith(`${root}/`) ? filePath.slice(root.length + 1) : null)),
  flashButtonText: vi.fn(),
  flushViewerDrafts: vi.fn(() => true),
  projectTreeReveal: vi.fn<(tab: unknown) => (() => void) | null>(() => null),
  createMergeViewer: vi.fn<(parent: HTMLElement, old: string, next: string, path: string) => FakeDiff>((parent, _old, next) => diffView(parent, next, true)),
  createUnifiedMergeViewer: vi.fn<(parent: HTMLElement, old: string, next: string, path: string) => FakeDiff>((parent, _old, next) => diffView(parent, next, false)),
  diffEditorText: vi.fn((view: FakeDiff): string => view.state.doc.toString()),
  session: vi.fn((sessionId: string) => sessions.get(sessionId) ?? null),
  terminalOf: vi.fn((sessionId: string) => fits.get(sessionId) ?? null),
};
