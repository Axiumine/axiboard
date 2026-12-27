// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The bar of editor tabs (EditorTabs in editor-tabs.tsx), part three: what a bar shows of its tabs and keeps of
// them (labels, scroll, storage), mirroring another bar, going away, and following the drafts of the window.
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

const scrolling = vi.hoisted(() => ({ calls: [] as unknown[][] }));

vi.mock('../../ui/scrolling-tabs', () => ({
  bindScrollingTabs: (...args: unknown[]) => {
    scrolling.calls.push(args);
  },
}));
vi.mock('../../ui/context-menu', () => ({ showContextMenu: () => {} }));
vi.mock('../../ui/overlay-target', () => ({ alertOnTarget: () => {} }));

import { makeTabsWorld } from './editor-tabs.scenarios';
import type { TabsWorld } from './editor-tabs.scenarios';
import { exactly, must, nth } from '../../../../testing/test-dom';
import { EditorTabs, editorTabsInstances, storedEditorTabs } from './editor-tabs';
import type { EditorTabsOptions } from './editor-tabs';

let world: TabsWorld;

const make = (extra: EditorTabsOptions = {}): EditorTabs => new EditorTabs(world.host, { ...world.options, ...extra });
const paths = (tabs: EditorTabs): string[] => tabs.tabs.map((tab) => tab.path);
const stored = storedEditorTabs;

beforeEach(() => {
  localStorage.clear();
  scrolling.calls.length = 0;
  world = makeTabsWorld();
});

afterEach(() => {
  for (const tabs of [...editorTabsInstances]) tabs.destroy();
  document.body.replaceChildren();
  vi.restoreAllMocks();
});

describe('render', () => {
  test('labels the tabs with the folders of files of one name and the project of the host', () => {
    const projects: Record<string, string> = { '/one/index.ts': 'One', '/two/index.ts': 'Two' };
    const tabs = make({ projectName: (tab) => projects[tab.path] ?? '' });
    tabs.add('/one/index.ts');
    tabs.add('/two/index.ts');
    tabs.add('/three/other.ts');
    tabs.render();
    expect([...world.host.querySelectorAll('.editor-tab-label')].map((label) => label.textContent)).toEqual(['One · index.ts', 'Two · index.ts', 'other.ts']);
  });

  test('keeps the open tab in sight, with the bar scrolled where it was', () => {
    const tabs = make();
    const a = tabs.add('/a');
    tabs.activate(a);
    scrolling.calls.length = 0;
    tabs.bar.scrollLeft = 30;
    tabs.render();
    expect(scrolling.calls).toEqual([[tabs.bar, `.editor-tab.editor-tabs-${tabs.id}.active`, tabs.bar.scrollLeft]]);
  });

  test('does not touch the scroll of a bar that is not in the page', () => {
    const tabs = make();
    tabs.add('/a');
    tabs.bar.remove();
    scrolling.calls.length = 0;
    tabs.render();
    expect(scrolling.calls).toEqual([]);
  });

  test('shows the dirt and the pin of a tab, and the syntax mark only of a tab that was read', () => {
    const tabs = make();
    const [a, b] = exactly(
      2,
      ['/a/.env', '/b/.env'].map((path) => tabs.add(path)),
    );
    tabs.fill(a, 'x');
    nth(world.panels, 0).syntax = { errors: 1, first: 'bad' };
    nth(world.panels, 0).dirty = true;
    b.panel = nth(world.panels, 0);
    tabs.setPinned(b, true);
    tabs.render();
    const [pinned, plain] = exactly(2, [...world.host.querySelectorAll('.editor-tab')]);
    expect(pinned.classList.contains('pinned')).toBe(true);
    expect(pinned.querySelector('.editor-tab-pin')).not.toBeNull();
    expect(pinned.querySelector('.editor-tab-syntax')).toBeNull();
    expect(plain.classList.contains('dirty')).toBe(true);
    expect(plain.querySelector('.editor-tab-syntax')).toHaveClass('invalid');
  });

  test('says the tab of a viewer without a syntax check has no mark', () => {
    const tabs = make();
    const a = tabs.add('/a');
    tabs.fill(a, 'x');
    nth(world.panels, 0).syntax = null;
    tabs.render();
    expect(world.host.querySelector('.editor-tab-syntax')).toBeNull();
  });
});

describe('the bar', () => {
  test('closes a tab with its button', async () => {
    const tabs = make();
    tabs.add('/a');
    tabs.render();
    must(world.host.querySelector<HTMLElement>('.editor-tab-close')).click();
    await vi.waitFor(() => {
      expect(tabs.tabs).toEqual([]);
    });
  });
});

describe('what is remembered', () => {
  test('keeps the open files with their order of use, and forgets them when the last one goes', () => {
    const tabs = make({ storageKey: 'tabs' });
    const [a, b] = exactly(
      2,
      ['/a', '/b'].map((path) => tabs.add(path)),
    );
    tabs.activate(b);
    tabs.setPinned(a, true);
    expect(stored('tabs')).toEqual([
      { path: '/a', data: {}, used: 0, pinned: true },
      { path: '/b', data: {}, used: 1 },
    ]);
    tabs.remove(a);
    tabs.remove(b);
    expect(localStorage.getItem('tabs')).toBeNull();
  });

  test('tells the window, and survives a storage that refuses', () => {
    const heard = vi.fn();
    window.addEventListener('editor-tabs-changed', heard);
    const tabs = make({ storageKey: 'tabs' });
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('quota');
    });
    tabs.add('/a');
    window.removeEventListener('editor-tabs-changed', heard);
    expect(heard).toHaveBeenCalled();
    expect(localStorage.getItem('tabs')).toBeNull();
    const keyless = make();
    heard.mockClear();
    keyless.add('/a');
    expect(heard).not.toHaveBeenCalled();
  });

  test('moves what it remembers to another key, and forgets the old one', () => {
    const tabs = make({ storageKey: 'old' });
    tabs.add('/a');
    expect(stored('old')).toHaveLength(1);
    tabs.setStorageKey('new');
    expect(localStorage.getItem('old')).toBeNull();
    expect(stored('new')).toHaveLength(1);
    tabs.setStorageKey(null);
    expect(localStorage.getItem('new')).toBeNull();
    tabs.setStorageKey('later');
    expect(stored('later')).toHaveLength(1);
  });
});

describe('mirror', () => {
  const file = (path: string, extra: object = {}): object => ({ path, ...extra });

  test('shows the files of another bar in its order, keeps the viewers of the ones it has, and lets none be shown', () => {
    const tabs = make();
    const [a, b] = exactly(
      2,
      ['/a', '/b'].map((path) => tabs.add(path)),
    );
    tabs.fill(a, 'x');
    tabs.fill(b, 'y');
    tabs.activate(a);
    tabs.mirror([file('/b', { used: 4, data: { root: '/r' } }), file('/a', { pinned: true, used: 2 }), file('/b'), file('/c', { used: 9 }), null]);
    expect(paths(tabs)).toEqual(['/a', '/b', '/c']);
    expect(tabs.active).toBeNull();
    expect(tabs.tabs.map((tab) => [tab.pinned, tab.used])).toEqual([
      [true, 2],
      [false, 4],
      [false, 9],
    ]);
    expect(b.data).toEqual({ root: '/r' });
    expect(nth(tabs.tabs, 1).panel).toBe(b.panel);
    expect(a.scroll).toBeDefined();
    expect(nth(world.panels, 0).log.some((entry) => entry.startsWith('dispose'))).toBe(false);
    expect([...world.host.querySelectorAll('.ws-editor-panel')].every((slot) => slot.hasAttribute('hidden'))).toBe(true);
    expect(world.host.querySelector('.ws-editor-empty')).not.toHaveAttribute('hidden');
    tabs.activate(a);
    expect(tabs.active).toBe(a);
  });

  test('keeps a tab the other bar lacks only for its unsaved changes, and lets the others go', () => {
    const tabs = make({ storageKey: 'mine' });
    const [a, b, c] = exactly(
      3,
      ['/a', '/b', '/c'].map((path) => tabs.add(path)),
    );
    tabs.fill(a, 'x');
    tabs.fill(b, 'y');
    nth(world.panels, 1).dirty = true;
    c.kept = true;
    tabs.mirror([file('/z', { used: 1 })]);
    expect(paths(tabs)).toEqual(['/z', '/b', '/c']);
    expect(tabs.tabs.map((tab) => tab.used)).toEqual([1, 0, 0]);
    expect(nth(world.panels, 0).log).toContain('dispose:null');
    expect(nth(world.panels, 1).log.some((entry) => entry.startsWith('dispose'))).toBe(false);
    expect(a.element).not.toBeNull();
    expect(stored('mine').map((one) => one.path)).toEqual(['/z', '/b', '/c']);
  });

  test('gives a tab it has, and the other bar lists without a used count, the count zero', () => {
    const tabs = make();
    tabs.add('/a').used = 5;
    tabs.mirror([file('/a')]);
    expect(tabs.tabs.map((tab) => tab.used)).toEqual([0]);
  });

  test('takes anything that is not a list as no files', () => {
    const tabs = make();
    const a = tabs.add('/a');
    tabs.activate(a);
    tabs.mirror('nothing');
    expect(tabs.tabs).toEqual([]);
    expect(tabs.active).toBeNull();
  });

  test('puts the pinned tabs first, and gives a remembered tab without a used count the count zero', () => {
    const tabs = make();
    tabs.mirror([file('/a'), file('/b', { pinned: true, used: 'x' })]);
    expect(paths(tabs)).toEqual(['/b', '/a']);
    expect(tabs.tabs.map((tab) => tab.used)).toEqual([0, 0]);
    expect(tabs.lastUsed()).toBe(tabs.tabs[0]);
  });
});

describe('going away', () => {
  test('empties the bar, lets every viewer go with its draft, and leaves the page', () => {
    const tabs = make();
    const [a, b] = exactly(
      2,
      ['/a', '/b'].map((path) => tabs.add(path)),
    );
    tabs.fill(a, 'x');
    tabs.activate(a);
    tabs.destroy();
    expect(nth(world.panels, 0).log).toContain('dispose:null');
    expect(tabs.tabs).toEqual([]);
    expect(tabs.active).toBeNull();
    expect(editorTabsInstances.has(tabs)).toBe(false);
    expect(world.host.querySelector('.editor-tab')).toBeNull();
    expect(b.panel).toBeNull();
  });
});

describe('the drafts of the window', () => {
  const dispatchDrafts = (detail: unknown): void => {
    window.dispatchEvent(new CustomEvent('viewer-drafts-changed', { detail }));
  };

  test('marks a tab not read yet as kept while its file has a draft, and draws it again', () => {
    const tabs = make();
    const a = tabs.add('/a');
    const render = vi.spyOn(tabs, 'render');
    dispatchDrafts({ filePath: '/a', state: 'dirty' });
    expect([a.kept, render.mock.calls.length]).toEqual([true, 1]);
    dispatchDrafts({ filePath: '/a', state: 'dirty' });
    expect(render).toHaveBeenCalledTimes(1);
    dispatchDrafts({ filePath: '/a', state: 'clean' });
    expect([a.kept, render.mock.calls.length]).toEqual([false, 2]);
  });

  test('follows the draft of a tab that was read without drawing the bar, and ignores other files and no detail', () => {
    const tabs = make();
    const a = tabs.add('/a');
    tabs.fill(a, 'x');
    const render = vi.spyOn(tabs, 'render');
    dispatchDrafts({ filePath: '/a', state: 'dirty' });
    expect([a.kept, render.mock.calls.length]).toEqual([true, 0]);
    dispatchDrafts({ filePath: '/other', state: 'dirty' });
    dispatchDrafts(null);
    expect(render).not.toHaveBeenCalled();
  });

  test('drops the tab a project window closed from the list of the main window, unless it holds unsaved changes', () => {
    const key = 'editorTabs:project-window:7';
    const tabs = make({ storageKey: key });
    const others = make({ storageKey: 'editorTabs:project-window:8' });
    const [a, b, c] = exactly(
      3,
      ['/a', '/b', '/c'].map((path) => tabs.add(path)),
    );
    others.add('/a');
    b.kept = true;
    localStorage.setItem(key, JSON.stringify({ files: [{ path: '/a' }] }));
    window.dispatchEvent(new StorageEvent('storage', { key }));
    expect(paths(tabs)).toEqual(['/a', '/b']);
    expect(c.panel).toBeNull();
    expect(a.path).toBe('/a');
    expect(paths(others)).toEqual(['/a']);
  });

  test('ignores a storage change that is not a project window list', () => {
    const tabs = make({ storageKey: 'editorTabs:project-window:1' });
    tabs.add('/a');
    localStorage.removeItem('editorTabs:project-window:1');
    window.dispatchEvent(new StorageEvent('storage', { key: 'somethingElse' }));
    window.dispatchEvent(new StorageEvent('storage', { key: null }));
    expect(paths(tabs)).toEqual(['/a']);
  });
});

describe('scroll', () => {
  test('keeps and puts back the scroll of the editor and the preview of a tab', () => {
    const tabs = make();
    const a = tabs.add('/a');
    tabs.fill(a, 'x');
    const panel = nth(world.panels, 0);
    must(panel.previewEl).scrollTop = 11;
    panel.scroller.scrollTop = 22;
    tabs._saveScroll(a);
    expect(a.scroll).toEqual([
      [22, 0],
      [11, 0],
    ]);
    panel.editorView = null;
    tabs._saveScroll(a);
    expect(a.scroll).toEqual([[11, 0]]);
    tabs._restoreScroll(a);
    expect(must(panel.previewEl).scrollTop).toBe(11);
    Reflect.deleteProperty(a, 'scroll');
    tabs._restoreScroll(a);
  });
});
