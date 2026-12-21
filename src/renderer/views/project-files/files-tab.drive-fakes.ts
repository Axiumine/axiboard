// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The stand-ins of the golden driver (files-tab.drive.ts) for the viewer and the editor tabs: they record what the Files
// tab asks of them.
import { fieldsIn } from '../../../common/unknown-values';

class FakeViewerPanel {
  filePath: string | null = null;
  host: HTMLElement;
  log: unknown[];
  constructor(host: HTMLElement, options: Record<string, unknown>, log: unknown[]) {
    this.host = host;
    this.log = log;
    this.log.push(['panel:new', Object.keys(options).sort((a, b) => a.localeCompare(b))]);
  }
  open(title: string, filePath: string, content: string, options?: unknown) {
    this.filePath = filePath;
    this.log.push(['panel:open', title, filePath, content, options ?? null]);
    this.host.textContent = `side ${filePath}`;
  }
  confirmLeave() { this.log.push(['panel:confirmLeave', this.filePath]); return Promise.resolve(true); }
  destroy(options?: unknown) { this.log.push(['panel:destroy', this.filePath, options ?? null]); this.filePath = null; }
  relocate(title: string, path: string) { this.log.push(['panel:relocate', title, path]); this.filePath = path; return Promise.resolve(); }
  goToLocation(line: number, column?: number) { this.log.push(['panel:goTo', line, column ?? null]); }
}

interface FakeTab { path: string; data: Record<string, unknown>; loaded: boolean; panel: FakeViewerPanel }
/** What the tab makes its EditorTabs with; a test calls these by hand. */
interface FakeTabsOptions {
  storageKey?: unknown;
  createPanel?(element: HTMLElement, tab: unknown, shared: unknown): unknown;
  onSelect?(tab: unknown): unknown;
  projectName?(tab: unknown): string;
  onActivate?(tab: unknown): void;
  onRemove?(tab: unknown): void;
}

/** The part of EditorTabs the Files tab uses: tabs, find/add/fill/activate/remove/relocate/mirror, recording into `log`. */
export function fakeClasses(log: unknown[]) {
  class FakePanel extends FakeViewerPanel { constructor(host: HTMLElement, options: Record<string, unknown>) { super(host, options, log); } }
  class FakeEditorTabs {
    tabs: FakeTab[] = [];
    active: FakeTab | null = null;
    bar = {};
    host: HTMLElement;
    options: FakeTabsOptions;
    constructor(host: HTMLElement, options: FakeTabsOptions) {
      this.host = host;
      this.options = options;
      log.push(['tabs:new', options.storageKey, Object.keys(options).sort((a, b) => a.localeCompare(b))]);
    }
    find(path: string) { return this.tabs.find(t => t.path === path) || null; }
    add(path: string, data: Record<string, unknown>) {
      const tab: FakeTab = { path, data: { ...data }, loaded: false, panel: new FakePanel(document.createElement('div'), {}) };
      this.tabs.push(tab);
      log.push(['tabs:add', path, data]);
      return tab;
    }
    fill(tab: FakeTab, content: unknown, result: unknown) {
      tab.loaded = true;
      log.push(['tabs:fill', tab.path, content, result && typeof result === 'object' ? fieldsIn(result).missing ?? null : null]);
    }
    activate(tab: FakeTab) {
      this.active = tab;
      this.host.textContent = `editing ${tab.path}`;
      log.push(['tabs:activate', tab.path]);
      this.options.onActivate?.(tab);
    }
    remove(tab: FakeTab, options?: unknown) {
      this.tabs = this.tabs.filter(t => t !== tab);
      if (this.active === tab) this.active = null;
      log.push(['tabs:remove', tab.path, options ?? null]);
      this.options.onRemove?.(tab);
    }
    relocate(tab: FakeTab, next: string, data: Record<string, unknown>) {
      log.push(['tabs:relocate', tab.path, next, data]);
      tab.path = next;
      Object.assign(tab.data, data);
      return Promise.resolve();
    }
    mirror(files: unknown) { log.push(['tabs:mirror', files]); }
    lastUsed() { return this.tabs.at(-1) || null; }
  }
  return { FakePanel, FakeEditorTabs };
}
