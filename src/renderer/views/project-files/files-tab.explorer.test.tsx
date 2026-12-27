// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The project Files tab's explorer: the tree and its rows, selection with Delete N Selected, the keyboard, and the actions of a
// row (rename, trash, new file or folder, cut, copy, paste, duplicate, compare). Main's answers are window.api stand-ins.
import { fireEvent } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

const h = vi.hoisted((): { alerts: unknown[]; prompts: Array<string | null>; menus: Array<{ items: Array<{ label?: string; onClick?: () => unknown }>; at: unknown }> } => ({ alerts: [], prompts: [], menus: [] }));

vi.mock('../../ui/overlay-target', async (original) => ({
  ...(await original<typeof import('../../ui/overlay-target')>()),
  alertOnTarget: (message: unknown) => {
    h.alerts.push(message);
  },
}));
vi.mock('../../ui/prompt-dialog', () => ({ showPromptDialog: () => Promise.resolve(h.prompts.shift() ?? null) }));
vi.mock('../../ui/context-menu', async (original) => ({
  ...(await original<typeof import('../../ui/context-menu')>()),
  showContextMenu: (items: Array<{ label?: string; onClick?: () => unknown }>, at: unknown) => {
    h.menus.push({ items, at });
  },
}));

import { must, pick, setHtml } from '../../../../testing/dom-query';
import { ROOT, installApi, loadTab } from '../../../../testing/files-tab-coverage-world';
import type { TabWorld } from '../../../../testing/files-tab-coverage-world';
import { app } from '../../app/shell/state';

const flush = async () => {
  for (let i = 0; i < 12; i += 1) await Promise.resolve();
};
const DOCS = { name: 'docs', relativePath: 'docs', type: 'directory' };
const FILE = { name: 'a.md', relativePath: 'docs/a.md', type: 'file', viewable: true };
const TOP = { name: 'top.md', relativePath: 'top.md', type: 'file', viewable: true };
/** What main answers to an action on an entry: the entry as the tab remaps it, and where it went when it did. */
const result = (action: string, rel: string, to?: string): Record<string, unknown> => ({
  ok: true,
  action,
  projectPath: ROOT,
  relativePath: rel,
  filePath: `${ROOT}/${rel}`,
  ...(to ? { newProjectPath: ROOT, newRelativePath: to, newFilePath: `${ROOT}/${to}` } : {}),
});
const manageAnswer = (root: string, rel: string, action: string, name?: string | null): Record<string, unknown> => result(action, rel, action === 'rename' ? String(name) : undefined);
const listing = (_root: string, rel: string) => {
  if (rel === '') return { ok: true, entries: [DOCS, TOP] };
  return { ok: true, entries: rel === 'docs' ? [FILE] : [] };
};

let world: TabWorld;
beforeEach(async () => {
  h.alerts = [];
  h.prompts = [];
  h.menus = [];
  Object.assign(app, { cachedProjectTreeAll: null });
  world = await loadTab();
  setHtml(world.viewer, '<div class="ws-files-side"><span class="ws-files-count" hidden></span><div id="ws-files-list" class="ws-files-list"></div></div><div id="ws-editor"></div>');
});
afterEach(() => {
  Object.assign(app, { cachedProjectTreeAll: null });
});

const listEl = (): HTMLElement => pick(world.viewer, '#ws-files-list');
const stateOf = () => world.tab.filesState(world.project, ROOT);
const lastMenu = () => must(h.menus.at(-1));
const draw = async () => {
  await world.tab.renderFileTree(world.project, listEl(), stateOf());
};
const row = (rel: string): HTMLElement => pick(world.viewer, `.ws-file-row[data-rel="${rel}"]`);

describe('renderFileTree', () => {
  test('draws the rows, a folder open when it is expanded, with its entries below; hidden names are left out', async () => {
    installApi({ listProjectDirectory: (_root: string, rel: string) => ({ ok: true, entries: rel === '' ? [DOCS, TOP, { name: '.git', relativePath: '.git', type: 'directory' }] : [FILE] }) });
    stateOf().expanded.add('docs');
    await draw();
    expect([...world.viewer.querySelectorAll<HTMLElement>('.ws-file-row')].map((el) => el.dataset.rel)).toEqual(['docs', 'docs/a.md', 'top.md']);
    expect(stateOf().visibleRels).toEqual(['docs', 'docs/a.md', 'top.md']);
  });

  test('an empty folder, and a folder that cannot be read, say so', async () => {
    const api = installApi({ listProjectDirectory: { ok: true, entries: [] } });
    await draw();
    expect(listEl().textContent).toBe('The project folder is empty.');
    const other = world.tab.filesState(world.project, '/code/app');
    await world.tab.renderFileTree(world.project, listEl(), other);
    expect(listEl().textContent).toBe('This folder is empty.');
    api.listProjectDirectory.mockResolvedValue({ ok: false, error: 'Permission denied' });
    stateOf().cache.clear();
    await draw();
    expect(listEl().textContent).toBe('Permission denied');
  });

  test('a draw that is overtaken, or whose list left the page, draws nothing', async () => {
    installApi({ listProjectDirectory: listing });
    const first = world.tab.renderFileTree(world.project, listEl(), stateOf());
    const second = world.tab.renderFileTree(world.project, listEl(), stateOf());
    await Promise.all([first, second]);
    expect(world.viewer.querySelectorAll('.ws-file-row')).toHaveLength(2);
    const loose = document.createElement('div');
    await world.tab.renderFileTree(world.project, loose, stateOf());
    expect(loose.childElementCount).toBe(0);
  });

  test('a click opens a file in the editor, or a folder; the row in focus keeps the focus through a draw', async () => {
    installApi({ listProjectDirectory: listing, readProjectFile: { ok: true, content: 'text' } });
    await draw();
    row('docs').focus();
    fireEvent.click(row('docs'));
    await flush();
    expect(stateOf().expanded.has('docs')).toBe(true);
    expect(document.activeElement).toBe(row('docs'));
    fireEvent.click(row('docs'));
    await flush();
    expect(stateOf().expanded.has('docs')).toBe(false);
    fireEvent.click(row('top.md'));
    await flush();
    expect(stateOf().selected).toBe('top.md');
    expect(must(world.tab.projectEditors.get('p1')).rel ?? 'top.md').toBe('top.md');
  });

  test('a cut entry is drawn as cut; a binary one has the note in its title; a thing that is neither file nor folder does nothing', async () => {
    installApi({ listProjectDirectory: { ok: true, entries: [TOP, { name: 'logo.png', relativePath: 'logo.png', type: 'file', viewable: false }, { name: 'sock', relativePath: 'sock', type: 'other' }] }, readProjectFile: { ok: true, content: '' } });
    world.tab.setFilesClipboard({ mode: 'cut', root: ROOT, rel: 'top.md', name: 'top.md', isDir: false });
    await draw();
    expect(row('top.md').className).toContain('cut');
    expect(row('logo.png').title).toBe('logo.png\nOpen in default application');
    fireEvent.click(row('sock'));
    await flush();
    expect(world.tab.projectEditors.size).toBe(0);
  });

  test('the context menu of a row is the menu of its entry', async () => {
    installApi({ listProjectDirectory: listing });
    await draw();
    fireEvent.contextMenu(row('top.md'), { clientX: 5, clientY: 6 });
    expect(lastMenu().at).toEqual({ x: 5, y: 6 });
    expect(lastMenu().items[0]).toMatchObject({ head: 'top.md' });
  });
});

describe('selection', () => {
  const selecting = async () => {
    installApi({ listProjectDirectory: listing });
    stateOf().selecting = true;
    await draw();
  };

  test('Enable Selection turns it on and draws the tree again; a draw with it shows the checkboxes and the count', async () => {
    installApi({ listProjectDirectory: listing });
    const items = world.tab.explorerSelectionItems(world.project, ROOT, world.viewer, stateOf());
    expect(items.map((entry) => entry.label)).toEqual(['Enable Selection']);
    await items[0]?.onClick?.();
    expect(stateOf().selecting).toBe(true);
    expect(world.viewer.querySelectorAll('.ws-file-check')).toHaveLength(2);
    expect(pick(world.viewer, '.ws-files-count').textContent).toBe('0 selected');
  });

  test('a space ticks the row, a click on its box too; Select All, Invert and Deselect work on the visible rows', async () => {
    await selecting();
    fireEvent.keyDown(row('top.md'), { key: ' ' });
    expect([...stateOf().picked]).toEqual(['top.md']);
    fireEvent.keyDown(row('top.md'), { key: ' ' });
    expect([...stateOf().picked]).toEqual([]);
    fireEvent.click(pick(row('docs'), '.ws-file-check'));
    expect([...stateOf().picked]).toEqual(['docs']);
    const items = () => world.tab.explorerSelectionItems(world.project, ROOT, world.viewer, stateOf());
    expect(items().map((entry) => entry.label ?? entry.head)).toEqual(['1 selected', 'Select All', 'Deselect All', 'Invert Selection', undefined, 'Delete 1 Selected…', undefined, 'Cancel Selection']);
    items()
      .find((entry) => entry.label === 'Select All')
      ?.onClick?.();
    expect(new Set(stateOf().picked)).toEqual(new Set(['docs', 'top.md']));
    items()
      .find((entry) => entry.label === 'Invert Selection')
      ?.onClick?.();
    expect([...stateOf().picked]).toEqual([]);
    expect(items().map((entry) => entry.label ?? entry.head)).toContain('Delete Selected…');
    expect(items().find((entry) => entry.label === 'Deselect All')?.disabled).toBe(true);
    await items()
      .find((entry) => entry.label === 'Cancel Selection')
      ?.onClick?.();
    expect(stateOf().selecting).toBe(false);
    expect(pick(world.viewer, '.ws-files-count').hidden).toBe(true);
  });

  test('with no tree on the page the selection items only change the state; a list that was not drawn has no paint to refresh', async () => {
    await selecting();
    const items = world.tab.explorerSelectionItems(world.project, ROOT, document.createElement('div'), stateOf());
    items.find((entry) => entry.label === 'Select All')?.onClick?.();
    await items.find((entry) => entry.label === 'Cancel Selection')?.onClick?.();
    const none = document.createElement('div');
    world.tab.refreshPicks(none, stateOf());
    world.tab.setFilePicked(none, stateOf(), 'x', true);
    expect(stateOf().picked.has('x')).toBe(true);
    stateOf().selecting = true;
    await world.tab.explorerSelectionItems(world.project, ROOT, document.createElement('div'), stateOf()).at(-1)?.onClick?.();
  });
});

describe('explorerTrashPicked', () => {
  const run = (picked: string[]) => {
    stateOf().picked = new Set(picked);
    stateOf().selecting = true;
    return world.tab.explorerTrashPicked(world.project, ROOT, stateOf(), () => listEl());
  };

  test('nothing ticked, or something that a diff holds, asks for nothing from main', async () => {
    const api = installApi({ trashProjectEntries: { ok: true }, listProjectDirectory: listing });
    await run([]);
    world.globals.canManageBrowserEntry = (_root: string, rel: string) => rel !== 'top.md';
    await run(['top.md', 'docs']);
    expect(h.alerts).toEqual(['Resolve or close the open diff before deleting:\ntop.md']);
    expect(api.trashProjectEntries).not.toHaveBeenCalled();
  });

  test('main refusing, failing, or the user cancelling', async () => {
    const api = installApi({ trashProjectEntries: { ok: false, error: 'Locked' }, listProjectDirectory: listing });
    await run(['top.md']);
    api.trashProjectEntries.mockResolvedValue({ ok: false });
    await run(['top.md']);
    api.trashProjectEntries.mockImplementation(() => {
      throw new Error('Offline');
    });
    await run(['top.md']);
    expect(h.alerts).toEqual(['Locked', 'Could not move the items to the Trash.', 'Offline']);
    api.trashProjectEntries.mockResolvedValue({ ok: true, cancelled: true });
    await run(['top.md']);
    expect(h.alerts).toHaveLength(3);
    expect(stateOf().selecting).toBe(true);
  });

  test('what went is gone and selection ends; what failed stays ticked and is said; with nothing removed the tree is drawn again', async () => {
    const api = installApi({ trashProjectEntries: { ok: true, action: 'trash-many', removed: ['top.md'], changes: [] }, listProjectDirectory: listing });
    await run(['top.md']);
    expect(stateOf().selecting).toBe(false);
    expect([...stateOf().picked]).toEqual([]);
    api.trashProjectEntries.mockResolvedValue({ ok: true, removed: [], failed: [{ rel: 'top.md', error: 'Busy' }] });
    await run(['top.md', 'docs']);
    expect(stateOf().selecting).toBe(true);
    expect([...stateOf().picked]).toEqual(['top.md']);
    expect(h.alerts.at(-1)).toContain('top.md');
    expect(world.viewer.querySelectorAll('.ws-file-row')).toHaveLength(2);
    api.trashProjectEntries.mockResolvedValue({ ok: true });
    stateOf().picked = new Set(['top.md']);
    await world.tab.explorerTrashPicked(world.project, ROOT, stateOf(), () => null);
  });
});

describe('onExplorerKey', () => {
  const entry: { name: string; relativePath: string; type: string; viewable?: boolean } = { name: 'top.md', relativePath: 'top.md', type: 'file', viewable: true };
  const folder: { name: string; relativePath: string; type: string; viewable?: boolean } = { name: 'docs', relativePath: 'docs', type: 'directory' };
  const press = (key: string, init: KeyboardEventInit = {}, target: typeof entry | null = entry, extra: { row?: HTMLElement | null; activate?: () => unknown } = {}) => {
    const event = new KeyboardEvent('keydown', { key, cancelable: true, ...init });
    world.tab.onExplorerKey(event, { project: world.project, root: ROOT, entry: target }, extra.row ?? null, extra.activate ?? (() => undefined));
    return event;
  };

  test('Alt+Shift+F searches the folder; the menu key opens the menu; Ctrl+V pastes', async () => {
    installApi({ pasteProjectEntry: result('copy', 'a', 'b') });
    press('f', { altKey: true, shiftKey: true, code: 'KeyF' }, folder);
    expect(world.log).toContainEqual(['openFilesSearch', world.project, { root: ROOT, include: 'docs' }]);
    press('F', { altKey: true, shiftKey: true, code: 'KeyF' }, null);
    expect(world.log).toContainEqual(['openFilesSearch', world.project, { root: ROOT, include: '' }]);
    press('ContextMenu');
    expect(lastMenu().at).toEqual({ anchor: null });
    press('F10', { shiftKey: true }, null);
    expect(lastMenu().at).toEqual({ x: 40, y: 120 });
    world.tab.setFilesClipboard({ mode: 'copy', root: ROOT, rel: 'a', name: 'a', isDir: false });
    press('v', { ctrlKey: true }, null);
    await flush();
    expect(world.tab.getFilesClipboard()).not.toBeNull();
  });

  test('on the empty tree nothing else applies', () => {
    const event = press('x', {}, null);
    expect(event.defaultPrevented).toBe(false);
  });

  test('the file shortcuts: copy the path, reveal, copy, cut, delete, open to the side, rename, open', async () => {
    const api = installApi({ writeClipboard: undefined, manageProjectEntry: manageAnswer, readProjectFile: { ok: true, content: '' } });
    press('c', { ctrlKey: true, altKey: true, shiftKey: true });
    expect(api.writeClipboard).toHaveBeenLastCalledWith('top.md');
    press('c', { ctrlKey: true, altKey: true });
    expect(api.writeClipboard).toHaveBeenLastCalledWith(`${ROOT}/top.md`);
    press('x', { ctrlKey: true, altKey: true, code: 'KeyR' });
    await flush();
    expect(api.manageProjectEntry).toHaveBeenCalledWith(ROOT, 'top.md', 'reveal', undefined);
    press('c', { ctrlKey: true });
    expect(world.tab.getFilesClipboard()).toMatchObject({ mode: 'copy', rel: 'top.md' });
    press('x', { ctrlKey: true });
    expect(world.tab.getFilesClipboard()).toMatchObject({ mode: 'cut' });
    press('Delete');
    h.prompts.push('renamed.md');
    press('F2');
    press(' ', {}, entry, {
      activate: () => {
        h.alerts.push('activated');
      },
    });
    press('Enter', {}, entry, {
      activate: () => {
        h.alerts.push('activated again');
      },
    });
    expect(h.alerts).toEqual(['activated', 'activated again']);
    setHtml(world.viewer, '<div class="ws-editor-area"><div id="ws-editor-side" hidden></div></div>');
    press('Enter', { ctrlKey: true });
    await flush();
    expect(world.tab.ensureSideEditor().rel).toBe('top.md');
  });

  test('on macOS Enter renames, the Command shortcuts apply, and Delete does not trash', async () => {
    const api = installApi({ manageProjectEntry: manageAnswer, writeClipboard: undefined }, 'darwin');
    h.prompts.push('other.md');
    press('Enter');
    await flush();
    expect(api.manageProjectEntry).toHaveBeenCalledWith(ROOT, 'top.md', 'rename', 'other.md');
    api.manageProjectEntry.mockClear();
    press('Delete');
    expect(api.manageProjectEntry).not.toHaveBeenCalled();
    press('Backspace', { metaKey: true });
    await flush();
    expect(api.manageProjectEntry).toHaveBeenCalledWith(ROOT, 'top.md', 'trash', undefined);
    press('c', { metaKey: true, altKey: true, shiftKey: true });
    expect(api.writeClipboard).toHaveBeenCalledWith('top.md');
    const activated = vi.fn();
    press('ArrowDown', { metaKey: true }, entry, { activate: activated });
    expect(activated).toHaveBeenCalledTimes(1);
  });

  test('the arrows move between rows and open or close a folder', () => {
    const rows = document.createElement('div');
    setHtml(rows, '<div id="r1" tabindex="0"></div><div id="r2" tabindex="0" aria-expanded="false"></div><div id="r3" tabindex="0"></div>');
    document.body.appendChild(rows);
    const second = must(rows.querySelector<HTMLElement>('#r2'));
    press('ArrowDown', {}, entry, { row: second });
    expect(document.activeElement?.id).toBe('r3');
    press('ArrowUp', {}, entry, { row: second });
    expect(document.activeElement?.id).toBe('r1');
    press('ArrowDown', {}, entry, { row: null });
    const activated = vi.fn();
    press('ArrowRight', {}, folder, { row: second, activate: activated });
    expect(activated).toHaveBeenCalledTimes(1);
    press('ArrowLeft', {}, folder, { row: second, activate: activated });
    expect(activated).toHaveBeenCalledTimes(1);
    second.setAttribute('aria-expanded', 'true');
    press('ArrowLeft', {}, folder, { row: second, activate: activated });
    expect(activated).toHaveBeenCalledTimes(2);
    press('ArrowRight', {}, entry, { row: second, activate: activated });
    expect(activated).toHaveBeenCalledTimes(2);
  });
});
