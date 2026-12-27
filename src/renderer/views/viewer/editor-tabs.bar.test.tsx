// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The bar of editor tabs (EditorTabs in editor-tabs.tsx), part one: the tabs made, remembered and restored, shown,
// selected, closed one at a time and several at once, and pinned.
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

vi.mock('../../ui/scrolling-tabs', () => ({ bindScrollingTabs: () => {} }));
vi.mock('../../ui/context-menu', () => ({ showContextMenu: () => {} }));
vi.mock('../../ui/overlay-target', () => ({ alertOnTarget: () => {} }));

import { clearViewerHooks, makeTabsWorld } from './editor-tabs.scenarios';
import type { TabsWorld } from './editor-tabs.scenarios';
import { exactly, must, nth } from '../../../../testing/test-dom';
import { EditorTabs, editorTabsInstances, storedEditorTabs } from './editor-tabs';
import type { EditorTab, EditorTabsOptions } from './editor-tabs';
import { setViewerPageHooks } from './page-hooks';
import { unchecked } from '../../../../testing/stand-in';

let world: TabsWorld;

const make = (extra: EditorTabsOptions = {}): EditorTabs => new EditorTabs(world.host, { ...world.options, ...extra });
const paths = (tabs: EditorTabs): string[] => tabs.tabs.map((tab) => tab.path);

beforeEach(() => {
  localStorage.clear();
  world = makeTabsWorld();
});

afterEach(() => {
  for (const tabs of [...editorTabsInstances]) tabs.destroy();
  document.body.replaceChildren();
  clearViewerHooks('gitChangesConfirm');
});

describe('making the tabs', () => {
  test('draws an empty bar in the host, with the empty message, and numbers each bar', () => {
    const first = make();
    expect(world.host.querySelector('.editor-tab-bar')).toHaveAttribute('hidden');
    expect(world.host.querySelector('.ws-editor-empty')).not.toHaveAttribute('hidden');
    expect([first.el, first.bar, first.body, first.emptyEl].every((part) => world.host.contains(part))).toBe(true);
    const second = make();
    expect(second.id).toBe(first.id + 1);
    expect(first.storageKey).toBeNull();
  });

  test('restores the files remembered, the pinned ones first, and marks a tab that has a draft as kept', () => {
    localStorage.setItem('tabs', JSON.stringify({ files: [{ path: '/a/one.md', used: 3 }, { path: '/a/two.md', pinned: true, used: 5, data: { root: '/a' } }, { path: '/a/one.md' }, { path: '' }] }));
    world.api.getDraft.mockImplementation((path: string) => (path === '/a/one.md' ? { base: 'x' } : null));
    const tabs = make({ storageKey: 'tabs' });
    expect(paths(tabs)).toEqual(['/a/two.md', '/a/one.md']);
    expect(tabs.tabs.map((tab) => [tab.pinned, tab.used, tab.kept, tab.loaded])).toEqual([
      [true, 5, false, false],
      [false, 3, true, false],
    ]);
    expect(nth(tabs.tabs, 0).data).toEqual({ root: '/a' });
    expect(tabs.lastUsed()).toBe(tabs.tabs[0]);
    expect(world.host.querySelectorAll('.editor-tab')).toHaveLength(2);
    tabs.add('/a/three.md');
    expect(tabs.lastUsed()?.path).toBe('/a/two.md');
  });

  test('restores a tab without asking for a draft when the window cannot keep one', () => {
    localStorage.setItem('tabs', JSON.stringify({ files: [{ path: '/a/one.md', used: 'x' }] }));
    Object.assign(world.api, { getDraft: undefined });
    const tabs = make({ storageKey: 'tabs' });
    expect(tabs.tabs.map((tab) => [tab.kept, tab.used])).toEqual([[false, 0]]);
  });

  test('has no tab to be the last used before one is made', () => {
    expect(make().lastUsed()).toBeNull();
  });
});

describe('adding and filling', () => {
  test('makes a tab after the shown one but never among the pinned, and remembers them', () => {
    const tabs = make({ storageKey: 'tabs' });
    const a = tabs.add('/a');
    const b = tabs.add('/b');
    expect(paths(tabs)).toEqual(['/a', '/b']);
    tabs.setPinned(b, true);
    expect(paths(tabs)).toEqual(['/b', '/a']);
    tabs.activate(a);
    const c = tabs.add('/c', { root: '/r' });
    expect(paths(tabs)).toEqual(['/b', '/a', '/c']);
    tabs.activate(b);
    tabs.add('/d');
    expect(paths(tabs)).toEqual(['/b', '/d', '/a', '/c']);
    expect(tabs.add('/c', { projectId: 'p' })).toBe(c);
    expect(c.data).toEqual({ root: '/r', projectId: 'p' });
    expect(storedEditorTabs('tabs').map((file) => file.path)).toEqual(['/b', '/d', '/a', '/c']);
    expect(tabs.find('/c')).toBe(c);
    expect(tabs.find('/zzz')).toBeNull();
  });

  test('puts a new tab at the end when none is shown, and after the pinned when the shown one is first', () => {
    const tabs = make();
    tabs.add('/a');
    tabs.add('/b');
    expect(paths(tabs)).toEqual(['/a', '/b']);
    tabs.setPinned(nth(tabs.tabs, 0), true);
    tabs.setPinned(nth(tabs.tabs, 1), true);
    tabs.activate(nth(tabs.tabs, 0));
    tabs.add('/c');
    expect(paths(tabs)).toEqual(['/a', '/b', '/c']);
  });

  test('makes the viewer once, in a slot that is shown for the shown tab and hidden for another', () => {
    const tabs = make();
    const a = tabs.add('/a/one.md');
    const b = tabs.add('/a/two.md');
    tabs.activate(a);
    const first = tabs.panelFor(a);
    expect(tabs.panelFor(a)).toBe(first);
    tabs.panelFor(b);
    expect(world.panels).toHaveLength(2);
    const slots = [...world.host.querySelectorAll('.ws-editor-panel')];
    expect(slots.map((slot) => slot.hasAttribute('hidden'))).toEqual([false, true]);
    expect(nth(world.panels, 0).element).toBe(a.element);
    expect(world.host.querySelector('.ws-editor-empty')).toHaveAttribute('hidden');
  });

  test('fills a viewer with the text of its file, and follows what the viewer says of dirt and syntax', () => {
    const tabs = make();
    const a = tabs.add('/a/one.md');
    tabs.activate(a);
    const panel = tabs.fill(a, 'text', { previewType: 'text' });
    expect(world.panels[0]).toBe(panel);
    expect(nth(world.panels, 0).log).toEqual(['open:one.md:/a/one.md:text:{"previewType":"text"}']);
    expect([a.loaded, a.kept]).toEqual([true, false]);
    nth(world.panels, 0).dirty = true;
    nth(world.panels, 0).syntax = { errors: 1, first: 'bad' };
    nth(world.panels, 0).panelOptions.onDirtyChange();
    expect(world.host.querySelector('.editor-tab')).toHaveClass('dirty');
    nth(world.panels, 0).panelOptions.onSyntaxChange();
    expect(world.host.querySelector('.editor-tab-syntax')).toHaveClass('invalid');
  });
});

describe('showing a tab', () => {
  test('ignores a tab that is not in the bar', () => {
    const tabs = make();
    tabs.activate({ path: '/x', data: {}, used: 0, pinned: false, loaded: false, kept: false, panel: null, element: null });
    expect(tabs.active).toBeNull();
  });

  test('shows the tab, hides the others, keeps the scroll of the one it leaves and puts it back', () => {
    const onActivate = vi.fn();
    const tabs = make({ onActivate });
    const a = tabs.add('/a/one.md');
    const b = tabs.add('/a/two.md');
    tabs.panelFor(a);
    tabs.panelFor(b);
    tabs.activate(a);
    const [first, second] = exactly(2, world.panels);
    first.scroller.scrollTop = 40;
    first.scroller.scrollLeft = 7;
    second.scroller.scrollTop = 9;
    tabs.activate(b);
    expect(onActivate).toHaveBeenLastCalledWith(b);
    expect(a.scroll).toEqual([
      [40, 7],
      [0, 0],
    ]);
    expect(second.log).toContain('measure');
    expect([...world.host.querySelectorAll('.ws-editor-panel')].map((slot) => slot.hasAttribute('hidden'))).toEqual([true, false]);
    first.scroller.scrollTop = 0;
    first.scroller.scrollLeft = 0;
    tabs.activate(a);
    expect([first.scroller.scrollTop, first.scroller.scrollLeft]).toEqual([40, 7]);
    tabs.activate(a);
    expect(onActivate).toHaveBeenCalledTimes(4);
  });

  test('puts back only the scrollers that were saved, and a tab with no viewer is shown with the empty message', () => {
    const tabs = make();
    const a = tabs.add('/a/one.md');
    const b = tabs.add('/a/two.md');
    tabs.panelFor(a);
    tabs.activate(a);
    nth(world.panels, 0).previewEl = null;
    tabs.activate(b);
    expect(a.scroll).toEqual([[0, 0]]);
    nth(world.panels, 0).previewEl = document.createElement('div');
    tabs.activate(a);
    expect(must(nth(world.panels, 0).previewEl).scrollTop).toBe(0);
    tabs.activate(b);
    expect(world.host.querySelector('.ws-editor-empty')).not.toHaveAttribute('hidden');
    nth(world.panels, 0).editorView = null;
    tabs.activate(a);
    expect(tabs.active).toBe(a);
  });

  test('a user pick goes to onSelect when the host has one, else shows the tab', async () => {
    const onSelect = vi.fn();
    const tabs = make({ onSelect });
    const a = tabs.add('/a');
    await tabs.select(a);
    expect(onSelect).toHaveBeenCalledWith(a);
    expect(tabs.active).toBeNull();
    const plain = make();
    const b = plain.add('/b');
    await plain.select(b);
    expect(plain.active).toBe(b);
  });

  test('clicking a tab selects it', () => {
    const tabs = make();
    tabs.add('/a');
    tabs.add('/b');
    tabs.render();
    unchecked<HTMLElement>(world.host.querySelectorAll('.editor-tab')[1]).click();
    expect(tabs.active?.path).toBe('/b');
  });
});

describe('closing', () => {
  test('knows a tab is dirty from its viewer once read, else from its draft', () => {
    const tabs = make();
    const a = tabs.add('/a');
    a.kept = true;
    expect(tabs.isDirty(a)).toBe(true);
    tabs.fill(a, 'x');
    nth(world.panels, 0).dirty = false;
    expect(tabs.isDirty(a)).toBe(false);
    a.panel = null;
    a.kept = true;
    expect(tabs.isDirty(a)).toBe(true);
  });

  test('closes a clean tab without asking and shows its neighbour', async () => {
    const onRemove = vi.fn();
    const tabs = make({ onRemove });
    const [a, b, c] = exactly(
      3,
      ['/a', '/b', '/c'].map((path) => tabs.add(path)),
    );
    tabs.activate(b);
    tabs.fill(b, 'x');
    expect(await tabs.close(b)).toBe(true);
    expect(nth(world.panels, 0).log).toContain('dispose:{"discard":false}');
    expect(paths(tabs)).toEqual(['/a', '/c']);
    expect(tabs.active?.path).toBe('/c');
    expect(onRemove).toHaveBeenCalledWith(b);
    await tabs.close(c);
    expect(tabs.active).toBe(a);
  });

  test('asks about a dirty tab and goes on only when the answer lets it', async () => {
    const tabs = make();
    const a = tabs.add('/a');
    tabs.fill(a, 'x');
    nth(world.panels, 0).dirty = true;
    nth(world.panels, 0).leave = false;
    expect(await tabs.close(a)).toBe(false);
    expect(tabs.active).toBe(a);
    nth(world.panels, 0).leave = true;
    expect(await tabs.close(a)).toBe(true);
    expect(tabs.tabs).toEqual([]);
  });

  test('reads a tab with unsaved text that was not read yet before asking, and keeps it when it cannot', async () => {
    let dirty = true;
    const onSelect = vi.fn((tab: EditorTab): void => {
      tabs.fill(tab, 'text');
      const panel = must(world.panels.at(-1));
      panel.dirty = dirty;
      panel.leave = false;
    });
    const tabs = make({ onSelect });
    const a = tabs.add('/a');
    a.kept = true;
    expect(await tabs.close(a)).toBe(false);
    expect(onSelect).toHaveBeenCalledTimes(1);
    expect(tabs.active).toBe(a);
    const b = tabs.add('/b');
    b.kept = true;
    onSelect.mockImplementation(() => {});
    expect(await tabs.close(b)).toBe(false);
    expect(tabs.tabs).toHaveLength(2);
    const c = tabs.add('/c');
    c.kept = true;
    dirty = false;
    onSelect.mockImplementation((tab) => {
      tabs.fill(tab, 'text');
    });
    expect(await tabs.close(c)).toBe(true);
    expect(paths(tabs)).toEqual(['/a', '/b']);
  });
});

describe('closing several', () => {
  const three = (): { tabs: EditorTabs; a: EditorTab; b: EditorTab; c: EditorTab } => {
    const tabs = make();
    const [a, b, c] = exactly(
      3,
      ['/a', '/b', '/c'].map((path) => tabs.add(path)),
    );
    for (const tab of [a, b, c]) tabs.fill(tab, 'x');
    return { tabs, a, b, c };
  };

  test('asks about the dirty ones first, closes the clean ones without a question, and shows the one to keep', async () => {
    const { tabs, a, b, c } = three();
    tabs.activate(a);
    nth(world.panels, 2).dirty = true;
    expect(await tabs.closeSeveral([a, b, c], { keep: null })).toBe(true);
    expect(tabs.tabs).toEqual([]);
    expect(nth(world.panels, 2).log).toContain('confirmLeave');
    expect(nth(world.panels, 0).log).not.toContain('confirmLeave');
  });

  test('stops at a Cancel, leaves the rest open, and shows the keep tab or else the last used when the shown one went', async () => {
    const { tabs, a, b, c } = three();
    tabs.activate(a);
    nth(world.panels, 1).dirty = true;
    nth(world.panels, 1).leave = false;
    expect(await tabs.closeSeveral([a, b, c])).toBe(false);
    expect(paths(tabs)).toEqual(['/a', '/b', '/c']);
    expect(tabs.active?.path).toBe('/b');
    const second = three();
    second.tabs.activate(second.a);
    second.tabs.activate(second.c);
    second.tabs.activate(second.a);
    expect(await second.tabs.closeSeveral([second.a, second.b], { keep: second.c })).toBe(true);
    expect(second.tabs.active).toBe(second.c);
    const third = three();
    third.tabs.activate(third.b);
    third.tabs.activate(third.a);
    expect(await third.tabs.closeSeveral([third.a, third.c], { keep: third.c })).toBe(true);
    expect(third.tabs.active).toBe(third.b);
  });

  test('skips a tab that is gone by the time it comes, and leaves the shown one when it stays', async () => {
    const { tabs, a, b } = three();
    tabs.activate(a);
    tabs.remove(b);
    expect(await tabs.closeSeveral([b, { ...b }])).toBe(true);
    expect(tabs.active).toBe(a);
    expect(tabs.tabs).toHaveLength(2);
  });

  test('a cancelled tab that left meanwhile does not stop the others', async () => {
    const { tabs, a, b, c } = three();
    tabs.activate(a);
    nth(world.panels, 0).dirty = true;
    nth(world.panels, 0).confirmLeave = () => {
      tabs.remove(a);
      return Promise.resolve(false);
    };
    expect(await tabs.closeSeveral([a, b, c])).toBe(true);
    expect(tabs.tabs).toEqual([]);
  });
});

describe('closing all', () => {
  const asked: { title: string; detail: string; confirm: string }[] = [];
  const answer = (confirmed: boolean): void => {
    setViewerPageHooks({
      gitChangesConfirm: (options) => {
        asked.push(options);
        return Promise.resolve(confirmed);
      },
    });
  };

  beforeEach(() => {
    asked.length = 0;
  });

  test('has nothing to close and nothing to ask without tabs', async () => {
    expect(await make().closeAll()).toBe(true);
  });

  test('needs the git tab confirmation of index.html', async () => {
    const tabs = make();
    tabs.add('/a');
    await expect(tabs.closeAll()).rejects.toThrow('gitChangesConfirm is not defined');
  });

  test('says how many tabs go and how many have unsaved changes, and closes them when confirmed', async () => {
    const tabs = make();
    const [a, b] = exactly(
      2,
      ['/a', '/b'].map((path) => tabs.add(path)),
    );
    a.kept = true;
    answer(true);
    expect(await tabs.closeAll()).toBe(false);
    expect(asked.at(-1)).toEqual({
      title: 'Close all 2 tabs?',
      detail: "1 tab has unsaved changes. You are asked about each: Save, Don't Save or Cancel.",
      confirm: 'Close All',
    });
    b.kept = true;
    tabs.fill(a, 'x');
    tabs.fill(b, 'y');
    nth(world.panels, 0).dirty = true;
    nth(world.panels, 1).dirty = true;
    expect(await tabs.closeAll()).toBe(true);
    expect(asked.at(-1)?.detail).toBe("2 tabs have unsaved changes. You are asked about each: Save, Don't Save or Cancel.");
    expect(tabs.tabs).toEqual([]);
  });

  test('keeps everything when the question is answered no, and words a single clean tab', async () => {
    const tabs = make();
    tabs.add('/a');
    answer(false);
    expect(await tabs.closeAll()).toBe(false);
    expect(asked.at(-1)).toEqual({ title: 'Close the open tab?', detail: 'No tab has unsaved changes.', confirm: 'Close All' });
    expect(tabs.tabs).toHaveLength(1);
  });
});

describe('removing a tab', () => {
  test('does nothing for a tab that is not in the bar', () => {
    const tabs = make();
    tabs.remove({ path: '/x', data: {}, used: 0, pinned: false, loaded: false, kept: false, panel: null, element: null });
    expect(tabs.tabs).toEqual([]);
  });

  test('tells the host when the last tab goes, and lets the viewer drop or keep its draft', () => {
    const onActivate = vi.fn();
    const onEmpty = vi.fn();
    const tabs = make({ onActivate, onEmpty });
    const a = tabs.add('/a');
    tabs.fill(a, 'x');
    tabs.activate(a);
    tabs.remove(a, { discard: true });
    expect(nth(world.panels, 0).log).toContain('dispose:{"discard":true}');
    expect(onActivate).toHaveBeenLastCalledWith(null);
    expect(onEmpty).toHaveBeenCalledTimes(1);
    expect(world.host.querySelector('.ws-editor-empty')).not.toHaveAttribute('hidden');
  });

  test('shows the neighbour of the tab that went only when asked to', () => {
    const tabs = make();
    const [a, b, c] = exactly(
      3,
      ['/a', '/b', '/c'].map((path) => tabs.add(path)),
    );
    tabs.activate(b);
    tabs.remove(a);
    expect(tabs.active).toBe(b);
    tabs.remove(b, { select: false });
    expect(tabs.active).toBeNull();
    expect(paths(tabs)).toEqual(['/c']);
    tabs.add('/d');
    tabs.activate(nth(tabs.tabs, 1));
    tabs.remove(nth(tabs.tabs, 1));
    expect(tabs.active).toBe(c);
  });
});

describe('pinning', () => {
  test('moves a tab to the start of the bar and back, and ignores a tab that is gone or already so', () => {
    const tabs = make({ storageKey: 'tabs' });
    const [a, b] = exactly(
      2,
      ['/a', '/b'].map((path) => tabs.add(path)),
    );
    tabs.setPinned(b, 1);
    expect(paths(tabs)).toEqual(['/b', '/a']);
    expect(storedEditorTabs('tabs')[0]).toMatchObject({ path: '/b', pinned: true });
    tabs.setPinned(b, true);
    tabs.setPinned({ ...a }, true);
    expect(paths(tabs)).toEqual(['/b', '/a']);
    tabs.setPinned(b, false);
    expect(paths(tabs)).toEqual(['/b', '/a']);
    expect(must(world.host.querySelector('.editor-tab')).classList.contains('pinned')).toBe(false);
  });
});
