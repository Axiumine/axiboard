// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The bar of editor tabs (EditorTabs in editor-tabs.tsx), part two: the menu of a tab and what its items do, the
// file in a window of its own, a file renamed, and every bar closing a file.
import { fireEvent } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import type { FileMenuItem } from './file-actions';

const ui = vi.hoisted(() => ({ alerts: [] as string[], menus: [] as { items: FileMenuItem[]; position: object }[] }));

vi.mock('../../ui/scrolling-tabs', () => ({ bindScrollingTabs: () => {} }));
vi.mock('../../ui/context-menu', () => ({
  showContextMenu: (items: FileMenuItem[], position: object) => {
    ui.menus.push({ items, position });
  },
}));
vi.mock('../../ui/overlay-target', () => ({
  alertOnTarget: (message: string) => {
    ui.alerts.push(message);
  },
}));

import { app } from '../../app/shell/state';
import { clearViewerHooks, makeTabsWorld } from './editor-tabs.scenarios';
import type { TabsWorld } from './editor-tabs.scenarios';
import { exactly, must, nth } from '../../../../testing/test-dom';
import { EditorTabs, closeFileInEditors, editorTabsInstances, storedEditorTabs } from './editor-tabs';
import type { EditorTab, EditorTabsOptions } from './editor-tabs';
import { setViewerPageHooks } from './page-hooks';
import { callsOf } from '../../../../testing/must';

let world: TabsWorld;

const make = (extra: EditorTabsOptions = {}): EditorTabs => new EditorTabs(world.host, { ...world.options, ...extra });
const paths = (tabs: EditorTabs): string[] => tabs.tabs.map((tab) => tab.path);
const labelsOf = (tabs: EditorTabs, tab: EditorTab): (string | undefined)[] => tabs.menuItems(tab).map((item) => item.label);
const item = (tabs: EditorTabs, tab: EditorTab, label: string) =>
  must(
    tabs.menuItems(tab).find((one) => one.label === label),
    label,
  );

beforeEach(() => {
  localStorage.clear();
  ui.alerts.length = 0;
  ui.menus.length = 0;
  world = makeTabsWorld();
});

afterEach(() => {
  for (const tabs of [...editorTabsInstances]) tabs.destroy();
  document.body.replaceChildren();
  clearViewerHooks('gitChangesConfirm', 'projectTreeReveal', 'flushViewerDrafts');
  app.cachedProjectTreeAll = { projects: [] };
});

describe('the menu of a tab', () => {
  test('lists what can be done with it, the reveal named for the platform', () => {
    const tabs = make();
    const a = tabs.add('/repo/src/a.ts');
    expect(labelsOf(tabs, a)).toEqual(['Close', 'Close Others', 'Close to the Right', 'Close Saved', 'Close All…', undefined, 'Copy Path', 'Copy Relative Path', undefined, 'Open Containing Folder', 'Reveal in Explorer View', undefined, 'Pin', 'Open in New Window']);
    world.api.platform = 'darwin';
    expect(labelsOf(tabs, a)).toContain('Reveal in Finder');
    world.api.platform = 'win32';
    expect(labelsOf(tabs, a)).toContain('Reveal in File Explorer');
    a.pinned = true;
    expect(labelsOf(tabs, a)).toContain('Unpin');
  });

  test('closes the tab, those to the right and the saved ones, and disables what has nothing to close', async () => {
    const tabs = make();
    const [a, b, c, d] = exactly(
      4,
      ['/a', '/b', '/c', '/d'].map((path) => tabs.add(path)),
    );
    expect(item(tabs, b, 'Close Others').disabled).toBe(false);
    const solo = make();
    const only = solo.add('/only');
    expect(['Close Others', 'Close to the Right'].map((label) => item(solo, only, label).disabled)).toEqual([true, true]);
    expect(item(solo, only, 'Close Saved').disabled).toBe(false);
    await item(tabs, b, 'Close to the Right').onClick?.();
    expect(paths(tabs)).toEqual(['/a', '/b']);
    expect([c.panel, d.panel]).toEqual([null, null]);
    tabs.fill(a, 'x');
    nth(world.panels, 0).dirty = true;
    await item(tabs, a, 'Close Saved').onClick?.();
    expect(paths(tabs)).toEqual(['/a']);
    await item(tabs, b, 'Close').onClick?.();
    expect(paths(tabs)).toEqual(['/a']);
    await item(tabs, a, 'Close').onClick?.();
    expect(tabs.tabs).toEqual([]);
  });

  test('closes the others and shows the one it was opened on', async () => {
    const tabs = make();
    const [a, b] = exactly(
      2,
      ['/a', '/b'].map((path) => tabs.add(path)),
    );
    tabs.activate(a);
    await item(tabs, b, 'Close Others').onClick?.();
    expect(paths(tabs)).toEqual(['/b']);
    expect(tabs.active).toBe(b);
  });

  test('closes all after the question of the git tab', async () => {
    const tabs = make();
    const a = tabs.add('/a');
    setViewerPageHooks({ gitChangesConfirm: () => Promise.resolve(true) });
    await item(tabs, a, 'Close All…').onClick?.();
    expect(tabs.tabs).toEqual([]);
  });

  test('copies the path and the path from the folder of its project, which the host can name', () => {
    const tabs = make({ rootFor: () => '/repo' });
    const a = tabs.add('/repo/src/a.ts');
    item(tabs, a, 'Copy Path').onClick?.();
    item(tabs, a, 'Copy Relative Path').onClick?.();
    expect(callsOf(world.api.writeClipboard)).toEqual([['/repo/src/a.ts'], ['src/a.ts']]);
    const outside = make({ rootFor: () => '/elsewhere' });
    const b = outside.add('/repo/src/a.ts');
    expect(item(outside, b, 'Copy Relative Path').disabled).toBe(true);
  });

  test('starts the relative path from the folder the file was opened from, else from its project, else nowhere', () => {
    const tabs = make();
    const opened = tabs.add('/repo/src/a.ts', { root: '/repo/src' });
    expect(item(tabs, opened, 'Copy Relative Path').disabled).toBe(false);
    item(tabs, opened, 'Copy Relative Path').onClick?.();
    expect(world.api.writeClipboard).toHaveBeenLastCalledWith('a.ts');
    const strayed = tabs.add('/repo/src/b.ts', { root: '/other' });
    expect(item(tabs, strayed, 'Copy Relative Path').disabled).toBe(true);
    Object.assign(app, { cachedProjectTreeAll: { projects: [{ id: 'p', name: 'P', root: '/repo' }] } });
    expect(item(tabs, strayed, 'Copy Relative Path').disabled).toBe(false);
    item(tabs, strayed, 'Copy Relative Path').onClick?.();
    expect(world.api.writeClipboard).toHaveBeenLastCalledWith('src/b.ts');
  });

  test('shows the file in the tree the host names, else in the Files tab of the page, else not at all', () => {
    const reveal = vi.fn();
    const hosted = make({ treeReveal: () => reveal });
    const a = hosted.add('/a');
    item(hosted, a, 'Reveal in Explorer View').onClick?.();
    expect(reveal).toHaveBeenCalledTimes(1);
    expect(item(hosted, a, 'Reveal in Explorer View').disabled).toBe(false);
    const undone = vi.fn();
    setViewerPageHooks({ projectTreeReveal: () => undone });
    const paged = make();
    const b = paged.add('/b');
    item(paged, b, 'Reveal in Explorer View').onClick?.();
    expect(undone).toHaveBeenCalledTimes(1);
    clearViewerHooks('projectTreeReveal');
    expect(item(paged, b, 'Reveal in Explorer View').disabled).toBe(true);
    item(paged, b, 'Reveal in Explorer View').onClick?.();
    const none = make({ treeReveal: () => null });
    expect(item(none, none.add('/c'), 'Reveal in Explorer View').disabled).toBe(true);
  });

  test('pins and unpins, and opens the file in a window', async () => {
    const tabs = make();
    const [a, b] = exactly(
      2,
      ['/a', '/b'].map((path) => tabs.add(path)),
    );
    item(tabs, b, 'Pin').onClick?.();
    expect(paths(tabs)).toEqual(['/b', '/a']);
    item(tabs, b, 'Unpin').onClick?.();
    expect(b.pinned).toBe(false);
    await item(tabs, a, 'Open in New Window').onClick?.();
    expect(world.api.openFileWindow).toHaveBeenCalledWith('/a');
  });

  test('is shown by the bar at the pointer for a right click, at the tab for the menu key', () => {
    const tabs = make();
    tabs.add('/a');
    tabs.render();
    const element = must(world.host.querySelector('.editor-tab'));
    fireEvent.contextMenu(element, { clientX: 4, clientY: 8 });
    fireEvent.keyDown(element, { key: 'ContextMenu' });
    expect(ui.menus.map((menu) => menu.position)).toEqual([{ x: 4, y: 8 }, { anchor: element }]);
    expect(nth(nth(ui.menus, 0).items, 0).label).toBe('Close');
  });
});

describe('revealing and opening in a window', () => {
  test('the menu item for the file manager asks the main process', async () => {
    const tabs = make();
    const a = tabs.add('/a');
    await item(tabs, a, 'Open Containing Folder').onClick?.();
    expect(world.api.revealFile).toHaveBeenCalledWith('/a');
  });

  test('shows the file in the file manager and says when it cannot', async () => {
    const tabs = make();
    const a = tabs.add('/a');
    await tabs._revealInSystem(a);
    expect(world.api.revealFile).toHaveBeenCalledWith('/a');
    expect(ui.alerts).toEqual([]);
    world.api.revealFile.mockResolvedValueOnce({ ok: false, error: 'Gone' });
    world.api.revealFile.mockResolvedValueOnce({ ok: false });
    world.api.revealFile.mockResolvedValueOnce(null);
    world.api.revealFile.mockRejectedValueOnce(new Error('Broken'));
    for (let i = 0; i < 4; i++) await tabs._revealInSystem(a);
    expect(ui.alerts).toEqual(['Gone', 'Could not show the file.', 'Broken']);
  });

  test('opens the window after the drafts are kept, and says what went wrong', async () => {
    const tabs = make();
    const a = tabs.add('/dir/a.md');
    expect(await tabs.openInWindow(a)).toBe(true);
    setViewerPageHooks({ flushViewerDrafts: () => true });
    expect(await tabs.openInWindow(a)).toBe(true);
    setViewerPageHooks({ flushViewerDrafts: () => false });
    expect(await tabs.openInWindow(a)).toBe(false);
    clearViewerHooks('flushViewerDrafts');
    world.api.openFileWindow.mockResolvedValueOnce(false);
    expect(await tabs.openInWindow(a)).toBe(false);
    world.api.openFileWindow.mockRejectedValueOnce(new Error('No window'));
    expect(await tabs.openInWindow(a)).toBe(false);
    world.api.openFileWindow.mockRejectedValueOnce(new Error(''));
    expect(await tabs.openInWindow(a)).toBe(false);
    expect(ui.alerts).toEqual(['a.md was not opened in a new window: a copy of the unsaved changes could not be kept. Save the file first.', 'Could not open a.md in a window: it is no longer there.', 'No window', 'Could not open the window.']);
  });
});

describe('a file renamed', () => {
  test('moves its tab, with what is typed in it, and tells the viewer when it was read', async () => {
    const tabs = make({ storageKey: 'tabs' });
    const a = tabs.add('/dir/old.md');
    const b = tabs.add('/dir/two.md');
    tabs.fill(a, 'x');
    await tabs.relocate(a, '/dir/new.md', { root: '/dir' });
    expect(nth(world.panels, 0).log).toContain('relocate:new.md:/dir/new.md');
    expect([a.path, a.data]).toEqual(['/dir/new.md', { root: '/dir' }]);
    expect(nth(storedEditorTabs('tabs'), 0).path).toBe('/dir/new.md');
    await tabs.relocate(b, '/dir/three.md');
    expect(b.path).toBe('/dir/three.md');
    expect(world.panels).toHaveLength(1);
    expect(world.host.querySelector('.editor-tab-label')?.textContent).toBe('new.md');
  });
});

describe('closeFileInEditors', () => {
  test('closes the file in every bar, then in what the bars not made yet remember, and tells the window', async () => {
    const first = make({ storageKey: 'live' });
    const second = make({ storageKey: 'other' });
    first.add('/a');
    first.add('/b');
    second.add('/a');
    localStorage.setItem('remembered', JSON.stringify({ files: [{ path: '/a' }, { path: '/c' }] }));
    localStorage.setItem('single', JSON.stringify({ files: [{ path: '/a' }] }));
    localStorage.setItem('untouched', JSON.stringify({ files: [{ path: '/c' }] }));
    const heard = vi.fn();
    window.addEventListener('editor-tabs-changed', heard);
    expect(await closeFileInEditors('/a', ['live', 'other', 'remembered', 'single', 'untouched', 'nothing'])).toBe(true);
    window.removeEventListener('editor-tabs-changed', heard);
    expect(paths(first)).toEqual(['/b']);
    expect(second.tabs).toEqual([]);
    expect(JSON.parse(localStorage.getItem('remembered') ?? '{}')).toEqual({ files: [{ path: '/c' }] });
    expect(localStorage.getItem('single')).toBeNull();
    expect(JSON.parse(localStorage.getItem('untouched') ?? '{}')).toEqual({ files: [{ path: '/c' }] });
    expect(heard).toHaveBeenCalled();
  });

  test('stops when the user keeps the file open', async () => {
    const tabs = make();
    const a = tabs.add('/a');
    tabs.fill(a, 'x');
    nth(world.panels, 0).dirty = true;
    nth(world.panels, 0).leave = false;
    localStorage.setItem('remembered', JSON.stringify({ files: [{ path: '/a' }] }));
    expect(await closeFileInEditors('/a', ['remembered'])).toBe(false);
    expect(paths(tabs)).toEqual(['/a']);
    expect(localStorage.getItem('remembered')).not.toBeNull();
  });
});
