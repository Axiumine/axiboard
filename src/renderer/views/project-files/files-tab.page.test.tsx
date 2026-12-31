// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Files tab drawn in the page: the folders' tabs, the side panel's views and header (its "More Actions" menu among them), the
// editors put back, and the explorer's header buttons.
import { fireEvent } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

interface MenuRow {
  label?: string;
  head?: string;
  sep?: boolean;
  onClick?: () => unknown;
}
const h = vi.hoisted((): { alerts: unknown[]; menus: Array<{ items: MenuRow[]; at: unknown }> } => ({ alerts: [], menus: [] }));

vi.mock('../../ui/overlay-target', async (original) => ({
  ...(await original<typeof import('../../ui/overlay-target')>()),
  alertOnTarget: (message: unknown) => {
    h.alerts.push(message);
  },
}));
vi.mock('../../ui/context-menu', async (original) => ({
  ...(await original<typeof import('../../ui/context-menu')>()),
  showContextMenu: (items: MenuRow[], at: unknown) => {
    h.menus.push({ items, at });
  },
}));

import { must, pick } from '../../../../testing/dom-query';
import { APP, ROOT, installApi, loadTab, madePanels } from '../../../../testing/files-tab-coverage-world';
import type { TabWorld } from '../../../../testing/files-tab-coverage-world';
import { app } from '../../app/shell/state';
import { callsOf } from '../../../../testing/must';

const flush = async () => {
  for (let i = 0; i < 16; i += 1) await Promise.resolve();
};
const LISTING = (_root: string, rel: string) => ({
  ok: true,
  entries:
    rel === ''
      ? [
          { name: 'docs', relativePath: 'docs', type: 'directory' },
          { name: 'top.md', relativePath: 'top.md', type: 'file', viewable: true },
        ]
      : [{ name: 'a.md', relativePath: 'docs/a.md', type: 'file', viewable: true }],
});

let world: TabWorld;
let body: HTMLElement;
beforeEach(async () => {
  h.alerts = [];
  h.menus = [];
  Object.assign(app, { cachedProjectTreeAll: null });
  world = await loadTab();
  body = must(world.viewer.querySelector<HTMLElement>('#ws-body'));
});
afterEach(() => {
  vi.useRealTimers();
});

const stateOf = () => world.tab.filesState(world.project, ROOT);
const draw = async () => {
  await world.tab.renderFilesTab(world.project, body);
  await flush();
};
const lastMenu = () => must(h.menus.at(-1));
const act = (name: string): HTMLElement => pick(body, `[data-act="${name}"]`);

describe('the header and the roots', () => {
  test('the tab shows a tab for the project folder and each attached folder, the current one active, and the project hint', async () => {
    installApi({ listProjectDirectory: LISTING });
    await draw();
    expect(body.classList.contains('ws-body--files')).toBe(true);
    const roots = [...body.querySelectorAll<HTMLElement>('.ws-files-root')];
    expect(roots.map((root) => root.dataset.root)).toEqual([ROOT, APP, '/code/app.worktrees/feature']);
    expect(roots.map((root) => root.classList.contains('active'))).toEqual([true, false, false]);
    expect(body.querySelector('.ws-files-hint')).not.toBeNull();
    expect(pick(body, '.ws-files-title').textContent).toBe('Project folder');
    expect([...body.querySelectorAll('.ws-file-row')]).toHaveLength(2);
  });

  test('Show more on the folder tabs stays open when the tab is drawn again', async () => {
    Object.defineProperty(HTMLElement.prototype, 'clientWidth', {
      configurable: true,
      get(this: HTMLElement) {
        return this.classList.contains('ws-files-roots') ? 1 : 0;
      },
    });
    installApi({ listProjectDirectory: LISTING });
    await draw();
    fireEvent.click(pick(body, '.ws-files-roots-toggle'));
    expect(world.tab.filesUi(world.project).rootsOpen).toBe(true);
    await draw();
    expect(pick(body, '.ws-files-roots-toggle').textContent).toBe('Show less');
    Reflect.deleteProperty(HTMLElement.prototype, 'clientWidth');
  });

  test("a click on another folder's tab shows it; on the one shown does nothing", async () => {
    installApi({ listProjectDirectory: LISTING });
    await draw();
    const before = pick(body, '.ws-files');
    fireEvent.click(pick(body, `.ws-files-root[data-root="${ROOT}"]`));
    await flush();
    expect(pick(body, '.ws-files')).toBe(before);
    fireEvent.click(pick(body, `.ws-files-root[data-root="${APP}"]`));
    await flush();
    expect(world.tab.filesUi(world.project).root).toBe(APP);
    expect(pick(body, '.ws-files-title').textContent).toBe('app');
    expect(body.querySelector('.ws-files-hint')).toBeNull();
  });

  test('the button beside Search opens Go to File over the tab, in either view, once it is installed', async () => {
    const { goToFile } = await import('./go-to-file');
    await draw();
    fireEvent.click(pick(body, '[data-act="go-to-file"]'));
    const run = vi.fn();
    goToFile.run = run;
    fireEvent.click(pick(body, '[data-act="go-to-file"]'));
    expect(callsOf(run)).toEqual([[world.project, body]]);
    goToFile.run = null;
  });

  test('the markup helpers give the roots and the header as they are drawn', () => {
    const html = world.tab.filesRootTabsHtml(world.project, APP);
    expect(html).toContain(`data-root="${APP}"`);
    expect(html).toContain('ws-files-root active');
    const head = world.tab.filesHeadHtml(world.project, ROOT, 'explorer');
    expect(head).toContain('ws-files-head');
    expect(head).toContain('data-act="new-file"');
    expect(world.tab.filesHeadHtml(world.project, ROOT, 'search')).toContain('data-act="search-refresh"');
  });

  test('the header actions of the two views', () => {
    expect(world.tab.filesHeadActions('explorer').map((action) => action.act)).toEqual(['new-file', 'new-folder', 'refresh', 'collapse', 'open']);
    expect(world.tab.filesHeadActions('search').map((action) => action.act)).toEqual(['search-refresh', 'search-clear', 'search-collapse']);
  });
});

describe('the side panel views', () => {
  test('a view that is not one, or the one shown, is not switched to; Search draws the Search view', async () => {
    installApi({ listProjectDirectory: LISTING });
    expect(world.tab.filesSideView(world.project)).toBe('explorer');
    expect(world.tab.setFilesSideView(world.project, body, 'timeline')).toBe(false);
    expect(world.tab.setFilesSideView(world.project, body, 'explorer')).toBe(false);
    expect(world.tab.setFilesSideView(world.project, body, 'search')).toBe(true);
    await flush();
    expect(world.tab.filesSideView(world.project)).toBe('search');
    expect(world.log).toContainEqual(['renderFilesSearch', ROOT]);
    expect(pick(body, '#ws-search').textContent).toBe(`search in ${ROOT}`);
    world.tab.filesUi(world.project).view = 'something else';
    expect(world.tab.filesSideView(world.project)).toBe('explorer');
  });

  test('the view buttons switch; Search again puts the focus in its field', async () => {
    installApi({ listProjectDirectory: LISTING });
    await draw();
    fireEvent.click(pick(body, '.ws-files-view[data-view="explorer"]'));
    expect(world.log.filter((entry) => entry[0] === 'focusFilesSearch')).toEqual([]);
    fireEvent.click(pick(body, '.ws-files-view[data-view="search"]'));
    await flush();
    expect(world.tab.filesSideView(world.project)).toBe('search');
    fireEvent.click(pick(body, '.ws-files-view[data-view="search"]'));
    expect(world.log).toContainEqual(['focusFilesSearch', {}]);
    expect(pick(body, '.ws-files-title').textContent).toBe('Search');
  });

  test('the Search header buttons are the ones the search gives, and a button without one does nothing', async () => {
    installApi({ listProjectDirectory: LISTING });
    world.tab.filesUi(world.project).view = 'search';
    await draw();
    fireEvent.click(act('search-refresh'));
    expect(world.log.filter((entry) => entry[0] === 'search-refresh')).toHaveLength(1);
    world.globals.filesSearchHeadHandlers = () => ({});
    await draw();
    world.log.length = 0;
    fireEvent.click(act('search-refresh'));
    expect(world.log).toEqual([]);
  });
});

describe('More Actions', () => {
  test('in the explorer: what the narrow header folded, Expand All and Collapse All, then the selection', async () => {
    installApi({ listProjectDirectory: LISTING });
    await draw();
    fireEvent.click(act('more'));
    const labels = lastMenu().items.map((row) => row.label ?? (row.sep ? '-' : row.head));
    expect(labels).toEqual(['Refresh Explorer', 'Open Folder', '-', 'Expand All', 'Collapse All', '-', 'Enable Selection']);
    expect(lastMenu().at).toEqual({ anchor: act('more') });
  });

  test('a folded button that is in sight is not repeated in the menu', async () => {
    installApi({ listProjectDirectory: LISTING });
    await draw();
    for (const name of ['refresh', 'open']) Object.defineProperty(act(name), 'offsetParent', { value: body, configurable: true });
    fireEvent.click(act('more'));
    expect(lastMenu().items.map((row) => row.label ?? row.head)).not.toContain('Refresh Explorer');
    expect(lastMenu().items.map((row) => row.label ?? row.head)).toContain('Expand All');
  });

  test('in Search: only what was folded, and no menu when nothing is', async () => {
    installApi({ listProjectDirectory: LISTING });
    world.tab.filesUi(world.project).view = 'search';
    await draw();
    fireEvent.click(act('more'));
    expect(lastMenu().items.map((row) => row.label)).toEqual(['Clear Search Results', 'Collapse All']);
    h.menus.length = 0;
    for (const name of ['search-clear', 'search-collapse']) Object.defineProperty(act(name), 'offsetParent', { value: body, configurable: true });
    fireEvent.click(act('more'));
    expect(h.menus).toEqual([]);
  });

  test('a row of the menu does what its button does', async () => {
    installApi({ listProjectDirectory: LISTING });
    await draw();
    fireEvent.click(act('more'));
    const rows = lastMenu().items;
    const stateBefore = stateOf();
    stateBefore.expanded.add('docs');
    await must(rows.find((row) => row.label === 'Collapse All')).onClick?.();
    expect(stateOf().expanded.size).toBe(0);
  });
});

describe('the explorer in the page', () => {
  test("the empty part of the tree has its own menu, a row keeps the row's; the keys on the tree itself are the empty tree's", async () => {
    installApi({ listProjectDirectory: LISTING });
    await draw();
    const list = pick(body, '#ws-files-list');
    fireEvent.contextMenu(list, { clientX: 3, clientY: 4 });
    expect(lastMenu().at).toEqual({ x: 3, y: 4 });
    expect(lastMenu().items[0]).toMatchObject({ head: 'demo' });
    h.menus.length = 0;
    fireEvent.contextMenu(pick(body, '.ws-file-row'));
    expect(h.menus).toHaveLength(1);
    expect(lastMenu().items[0]).toMatchObject({ head: 'docs' });
    h.menus.length = 0;
    fireEvent.keyDown(list, { key: 'ContextMenu' });
    expect(lastMenu().at).toEqual({ x: 40, y: 120 });
    h.menus.length = 0;
    fireEvent.keyDown(pick(body, '.ws-file-row'), { key: 'F10', shiftKey: true });
    expect(h.menus).toHaveLength(1);
    expect(lastMenu().items[0]).toMatchObject({ head: 'docs' });
  });

  test('a file selected before, and no editor open, is opened', async () => {
    const api = installApi({ listProjectDirectory: LISTING, readProjectFile: { ok: true, content: 'text' } });
    stateOf().selected = 'top.md';
    await draw();
    expect(api.readProjectFile).toHaveBeenCalledWith(ROOT, 'top.md');
    expect(pick(body, '#ws-editor').firstElementChild).toBe(must(world.tab.projectEditors.get('p1')).host);
  });

  test('a file selected of a project that is not on screen, or when an editor is already open, is left', async () => {
    const api = installApi({ listProjectDirectory: LISTING, readProjectFile: { ok: true, content: 'text' } });
    stateOf().selected = 'top.md';
    world.globals.selectedProject = () => ({ id: 'p2' });
    await draw();
    expect(must(world.tab.projectEditors.get('p1')).tabs).toMatchObject({ tabs: [] });
    api.readProjectFile.mockClear();
    world.globals.selectedProject = () => world.project;
    world.tab.ensureProjectEditor('p1').tabs.add(`${ROOT}/open.md`, { projectId: 'p1', root: ROOT, rel: 'open.md' });
    await draw();
    expect(api.readProjectFile).not.toHaveBeenCalledWith(ROOT, 'top.md');
  });

  test('the editors of the page are put back: the open files (the last used when none is active), a diff, the side file', async () => {
    installApi({ listProjectDirectory: LISTING, readProjectFile: { ok: true, content: 'text' } });
    const ed = world.tab.ensureProjectEditor('p1');
    const { tabs } = ed;
    tabs.add(`${ROOT}/open.md`, { projectId: 'p1', root: ROOT, rel: 'open.md' });
    await draw();
    expect(pick(body, '#ws-editor').firstElementChild).toBe(ed.host);
    expect(tabs.active).not.toBeNull();
    world.tab.showDiffView(world.project, { title: 'T', oldContent: 'a', newContent: 'b', filename: 'a.md' });
    await draw();
    expect(pick(body, '#ws-editor').firstElementChild?.className).toBe('ws-diff-view');
    world.tab.closeDiffView({ restore: false });
    world.tab.ensureSideEditor();
    const side = world.tab.ensureSideEditor();
    Object.assign(side, { projectId: 'p1', root: ROOT, rel: 'a.md' });
    side.panel.filePath = `${ROOT}/a.md`;
    await draw();
    expect(pick(body, '#ws-editor-side').hidden).toBe(false);
    expect(pick(body, '#ws-editor-side').firstElementChild).toBe(side.host);
    expect(pick(body, '.ws-editor-area').classList.contains('has-side')).toBe(true);
    expect(must(madePanels.at(-1)).filePath).toBe(`${ROOT}/a.md`);
    side.projectId = 'p2';
    await draw();
    expect(pick(body, '#ws-editor-side').childElementCount).toBe(0);
  });
});

describe('the explorer header', () => {
  const handlers = (body2: ParentNode = body) => world.tab.explorerHeadHandlers(world.project, ROOT, body2, stateOf());

  test('Open Folder opens it, and says when it cannot', async () => {
    const api = installApi({ openPath: {} });
    await must(handlers().open)();
    expect(api.openPath).toHaveBeenCalledWith(ROOT);
    api.openPath.mockResolvedValue({ error: 'No manager' });
    await must(handlers().open)();
    api.openPath.mockResolvedValue(null);
    await must(handlers().open)();
    expect(h.alerts).toEqual(['No manager']);
  });

  test('Refresh forgets the listings and draws the tree; Collapse closes the folders; Expand All opens every one', async () => {
    const api = installApi({ listProjectDirectory: LISTING });
    await draw();
    expect(api.listProjectDirectory).toHaveBeenCalledTimes(1);
    await must(handlers().refresh)();
    expect(api.listProjectDirectory).toHaveBeenCalledTimes(2);
    stateOf().expanded.add('docs');
    await must(handlers().collapse)();
    expect(stateOf().expanded.size).toBe(0);
    await must(handlers()['expand-all'])();
    expect(stateOf().expanded.has('docs')).toBe(true);
  });

  test('with no tree on the page they only change the state', async () => {
    installApi({ listProjectDirectory: LISTING });
    const bare = document.createElement('div');
    stateOf().expanded.add('docs');
    await must(handlers(bare).refresh)();
    await must(handlers(bare).collapse)();
    await must(handlers(bare)['expand-all'])();
    expect(stateOf().expanded.has('docs')).toBe(true);
  });

  test('the folder New File and New Folder use is the one the selection is in', () => {
    const api = installApi({ createProjectEntry: { ok: false, error: 'No' } });
    const state = stateOf();
    state.cache.set('', { at: Date.now(), entries: [{ name: 'docs', relativePath: 'docs', type: 'directory' }], error: null });
    state.cache.set('docs', { at: Date.now(), entries: [{ name: 'a.md', relativePath: 'docs/a.md', type: 'file' }], error: null });
    expect(world.tab.selectedFolderOf(state)).toBe('');
    state.selected = 'docs';
    expect(world.tab.selectedFolderOf(state)).toBe('docs');
    state.selected = 'docs/a.md';
    expect(world.tab.selectedFolderOf(state)).toBe('docs');
    state.selected = 'docs/unknown.md';
    expect(world.tab.selectedFolderOf(state)).toBe('docs');
    state.selected = 'other/b.md';
    expect(world.tab.selectedFolderOf(state)).toBe('other');
    expect(api.createProjectEntry).not.toHaveBeenCalled();
  });
});
