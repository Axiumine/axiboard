// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The panel beside a terminal (file-panel.tsx) gives each file's viewer a window of its own: the
// toolbar shows "Open in a window of its own" for a viewer that has onPopOut (viewer-panel.ts).
import { describe, expect, test, vi } from 'vitest';

const made = vi.hoisted(() => ({ tabs: [] as FakeTabs[], viewer: null as ViewerOptions | null }));

/** What the test reads of the options the panel gives a tab's viewer. */
interface ViewerOptions {
  onPopOut(): unknown;
  onClose(): unknown;
}
interface FakeTabs {
  opts: { createPanel(el: HTMLElement, tab: { path: string }, shared: object): unknown };
  calls: string[][];
}

vi.mock('./file-panel-page', () => ({
  page: {
    // The panel's tabs (EditorTabs) and each tab's viewer (ViewerPanel), as the page gives them.
    editorTabs: () =>
      class {
        opts: FakeTabs['opts'];
        calls: string[][] = [];
        constructor(_host: HTMLElement, opts: FakeTabs['opts']) {
          this.opts = opts;
          made.tabs.push(this);
        }
        add(path: string) {
          return { path, loaded: false };
        }
        openInWindow(tab: { path: string }) {
          this.calls.push(['window', tab.path]);
          return Promise.resolve(true);
        }
        close(tab: { path: string }) {
          this.calls.push(['close', tab.path]);
          return Promise.resolve();
        }
      },
    viewerPanel: () =>
      function FakeViewer(_host: HTMLElement, opts: ViewerOptions) {
        made.viewer = opts;
      },
  },
}));

import { openFileTab } from './file-panel';

describe('the panel beside a terminal', () => {
  test("opens a tab's file in a window of its own through its tabs, which keep the tab and what is typed", () => {
    openFileTab('s1', { filePath: '/p/README.md', content: '# Read me' });
    const tabs = made.tabs.at(0);
    if (!tabs) throw new Error('the panel made no tabs');
    tabs.opts.createPanel(document.createElement('div'), { path: '/p/README.md' }, { history: { back: [], forward: [] } });
    const viewer = made.viewer;
    if (!viewer) throw new Error('the panel made no viewer');
    expect(typeof viewer.onPopOut).toBe('function');
    viewer.onPopOut();
    viewer.onClose();
    expect(tabs.calls).toEqual([
      ['window', '/p/README.md'],
      ['close', '/p/README.md'],
    ]);
  });
});
