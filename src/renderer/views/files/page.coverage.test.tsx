// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the Files tab reads from the rest of the page (page.ts): each entry answers what the module it stands for answers,
// and install.ts starts the tab's controls, at once or when the page has loaded.
// Run: npx vitest run src/renderer/views/files/page.coverage.test.tsx
import { afterEach, expect, test, vi } from 'vitest';

const mocks = vi.hoisted(() => {
  class FakeTabs {
    host: unknown;
    options: unknown;
    constructor(host: unknown, options: unknown) {
      this.host = host;
      this.options = options;
    }
  }
  class FakePanel {
    host: unknown;
    options: unknown;
    constructor(host: unknown, options: unknown) {
      this.host = host;
      this.options = options;
    }
  }
  const app: { activeTab: string; cachedProjectTreeAll: unknown } = { activeTab: 'files', cachedProjectTreeAll: undefined };
  const box: { searchInput: { value: string } | null } = { searchInput: { value: 'query' } };
  return {
    app,
    box,
    openSessions: new Map([
      ['s1', {}],
      ['s2', {}],
    ]),
    projectWindow: vi.fn((): unknown => null),
    showContextMenu: vi.fn(() => 'menu'),
    starIconSvg: vi.fn(() => '<star/>'),
    projectEditorStorageKey: vi.fn(() => 'editor-key'),
    hideProjectChrome: vi.fn(),
    byIdInPage: vi.fn(() => ({ id: 'found' })),
    closeFileInEditors: vi.fn(() => Promise.resolve(true)),
    editorProjectName: vi.fn(() => 'Shop'),
    storedEditorTabs: vi.fn(() => [{ path: '/a' }]),
    openUnsupportedFile: vi.fn(() => Promise.resolve(false)),
    remapFileActionPath: vi.fn(() => '/moved'),
    fileTabsKey: vi.fn(() => 'tabs-key'),
    getFilePanelState: vi.fn(
      () =>
        new Map([
          ['f1', {}],
          ['f2', {}],
          ['f3', {}],
        ]),
    ),
    FakeTabs,
    FakePanel,
  };
});

vi.mock('../../app/shell/state', () => ({
  app: mocks.app,
  el: () => mocks.box.searchInput,
  openSessions: mocks.openSessions,
  projectWindow: mocks.projectWindow,
}));
vi.mock('../../ui/context-menu', () => ({ showContextMenu: mocks.showContextMenu }));
vi.mock('../../ui/star-icon', () => ({ starIconSvg: mocks.starIconSvg }));
vi.mock('../project-files/files-tab', () => ({ projectEditorStorageKey: mocks.projectEditorStorageKey }));
vi.mock('../project-page/routing', () => ({ hideProjectChrome: mocks.hideProjectChrome }));
vi.mock('../sidebar/page-lookups', () => ({ byIdInPage: mocks.byIdInPage }));
vi.mock('../viewer/editor-tabs', () => ({
  EditorTabs: mocks.FakeTabs,
  closeFileInEditors: mocks.closeFileInEditors,
  editorProjectName: mocks.editorProjectName,
  storedEditorTabs: mocks.storedEditorTabs,
}));
vi.mock('../viewer/file-actions', () => ({ openUnsupportedFile: mocks.openUnsupportedFile, remapFileActionPath: mocks.remapFileActionPath }));
vi.mock('../viewer/viewer-panel', () => ({ ViewerPanel: mocks.FakePanel }));
vi.mock('./file-panel', () => ({ fileTabsKey: mocks.fileTabsKey, getFilePanelState: mocks.getFilePanelState }));

import { ICONS } from '../../ui/icons';
import { page } from './page';
import { unchecked } from '../../../../testing/stand-in';
import * as routing from '../project-page/routing';
import { setProjectChrome } from './project-chrome';

setProjectChrome(routing);

afterEach(() => {
  mocks.app.cachedProjectTreeAll = undefined;
  mocks.box.searchInput = { value: 'query' };
  mocks.projectWindow.mockReturnValue(null);
});

test("the shell's state is read when asked: the tab, the projects, the sessions, the file panels and the search box", () => {
  expect(page.activeTab()).toBe('files');
  expect(page.projects()).toEqual([]);
  mocks.app.cachedProjectTreeAll = { projects: [{ id: 'p' }] };
  expect(page.projects()).toEqual([{ id: 'p' }]);
  mocks.app.cachedProjectTreeAll = {};
  expect(page.projects()).toEqual([]);
  expect(page.sessionIds()).toEqual(['s1', 's2']);
  expect(page.filePanelIds()).toEqual(['f1', 'f2', 'f3']);
  expect(page.searchValue()).toBe('query');
  mocks.box.searchInput = null;
  expect(page.searchValue()).toBe('');
  expect(page.inProjectWindow()).toBe(false);
  mocks.projectWindow.mockReturnValue({ tab: 'files' });
  expect(page.inProjectWindow()).toBe(true);
});

test('the icons, the dates and the keys come from the modules that make them', () => {
  expect(page.icons()).toBe(ICONS);
  expect(page.starIconSvg(true, 12)).toBe('<star/>');
  expect(mocks.starIconSvg).toHaveBeenCalledWith(true, 12);
  expect(page.fileIconHtml('a.ts')).toContain('<');
  expect(page.formatDate(new Date(Date.UTC(2026, 0, 2, 12)))).not.toBe('');
  expect(page.projectEditorStorageKey(7, true)).toBe('editor-key');
  expect(mocks.projectEditorStorageKey).toHaveBeenCalledWith('7', true);
  expect(page.fileTabsKey('s1')).toBe('tabs-key');
  expect(page.storedEditorTabs('k')).toEqual([{ path: '/a' }]);
  expect(page.editorProjectName('/a')).toBe('Shop');
});

test('the actions of the page reach the viewer, the menu and the shell', async () => {
  expect(await page.closeFileInEditors('/a', ['k'])).toBe(true);
  expect(mocks.closeFileInEditors).toHaveBeenCalledWith('/a', ['k']);
  const items = [{ label: 'x' }];
  expect(page.showContextMenu(items, { x: 1, y: 2 })).toBe('menu');
  expect(mocks.showContextMenu).toHaveBeenCalledWith(items, { x: 1, y: 2 });
  expect(await page.openUnsupportedFile({ code: 'BIG' }, '/a')).toBe(false);
  expect(mocks.openUnsupportedFile).toHaveBeenCalledWith({ code: 'BIG' }, '/a');
  expect(page.remapFileActionPath('/a', unchecked({ moved: true }))).toBe('/moved');
  page.hideProjectChrome();
  expect(mocks.hideProjectChrome).toHaveBeenCalledTimes(1);
  expect(page.el('x')).toEqual({ id: 'found' });
  expect(mocks.byIdInPage).toHaveBeenCalledWith('x');
});

test('the editor tabs and the viewer panel are made with the host and the options they are given', () => {
  const host = document.createElement('div');
  const tabs = page.newEditorTabs(host, unchecked({ a: 1 }));
  expect(tabs).toBeInstanceOf(mocks.FakeTabs);
  expect(tabs).toMatchObject({ host, options: { a: 1 } });
  const panel = page.newViewerPanel(host, { b: 2 });
  expect(panel).toBeInstanceOf(mocks.FakePanel);
  expect(panel).toMatchObject({ host, options: { b: 2 } });
});
