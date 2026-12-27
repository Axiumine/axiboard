// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the editor tabs' tests share: a stand-in viewer for each tab, a host element, and the window.api members the
// tabs call, with a log of what they were asked.
import { vi } from 'vitest';
import { viewerPageHooks } from './page-hooks';
import type { ViewerPageHooks } from './page-hooks';
import type { EditorSyntax, EditorTab, EditorTabPanel, EditorTabPanelOptions, EditorTabsOptions } from './editor-tabs';

/** A tab's viewer as the tabs use it: what it was asked is in `log`. */
export class FakePanel implements EditorTabPanel {
  dirty = false;
  leave = true;
  syntax: EditorSyntax | null = null;
  log: string[] = [];
  scroller = document.createElement('div');
  editorView: { requestMeasure: () => void; scrollDOM: HTMLElement } | null = {
    requestMeasure: () => {
      this.log.push('measure');
    },
    scrollDOM: this.scroller,
  };
  previewEl: HTMLElement | null = document.createElement('div');

  element: HTMLElement;
  tab: EditorTab;
  panelOptions: EditorTabPanelOptions;

  constructor(element: HTMLElement, tab: EditorTab, panelOptions: EditorTabPanelOptions) {
    this.element = element;
    this.tab = tab;
    this.panelOptions = panelOptions;
  }

  open(title: string, filePath: string, content: unknown, preview?: unknown): void {
    this.log.push(`open:${title}:${filePath}:${String(content)}:${JSON.stringify(preview)}`);
  }
  isDirty(): boolean {
    return this.dirty;
  }
  confirmLeave(): Promise<boolean> {
    this.log.push('confirmLeave');
    return Promise.resolve(this.leave);
  }
  dispose(options?: { discard?: boolean }): void {
    this.log.push(`dispose:${JSON.stringify(options ?? null)}`);
  }
  relocate(title: string, filePath: string): void {
    this.log.push(`relocate:${title}:${filePath}`);
  }
}

/** Take the named hooks of the page away (a page without them). */
export function clearViewerHooks(...names: (keyof ViewerPageHooks)[]): void {
  for (const name of names) Reflect.deleteProperty(viewerPageHooks, name);
}

export interface TabsWorld {
  host: HTMLElement;
  panels: FakePanel[];
  options: EditorTabsOptions;
  api: {
    platform: string;
    revealFile: ReturnType<typeof vi.fn>;
    openFileWindow: ReturnType<typeof vi.fn>;
    writeClipboard: ReturnType<typeof vi.fn>;
    getDraft: ReturnType<typeof vi.fn>;
  };
}

/** A host in the page, the options that make a FakePanel for each tab, and a window.api for the tabs. */
export function makeTabsWorld(extra: EditorTabsOptions = {}): TabsWorld {
  const host = document.createElement('div');
  document.body.append(host);
  const panels: FakePanel[] = [];
  const api = {
    platform: 'linux',
    revealFile: vi.fn().mockResolvedValue({ ok: true }),
    openFileWindow: vi.fn().mockResolvedValue(true),
    writeClipboard: vi.fn(),
    getDraft: vi.fn().mockReturnValue(null),
  };
  Object.defineProperty(window, 'api', { configurable: true, value: api });
  const options: EditorTabsOptions = {
    createPanel: (element, tab, panelOptions) => {
      const panel = new FakePanel(element, tab, panelOptions);
      panels.push(panel);
      return panel;
    },
    ...extra,
  };
  return { host, panels, options, api };
}
