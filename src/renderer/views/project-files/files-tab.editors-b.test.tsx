// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The project Files tab's editor, part two: reading a file for the editor, opening one (in a tab, at a place, to the side), the
// diff that takes the editor's place, and showing a file's row in the tree.
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

const h = vi.hoisted((): { alerts: unknown[]; unsupported: unknown[][] } => ({ alerts: [], unsupported: [] }));

vi.mock('../../ui/overlay-target', async (original) => ({ ...(await original<typeof import('../../ui/overlay-target')>()), alertOnTarget: (message: unknown) => { h.alerts.push(message); } }));
vi.mock('../viewer/file-actions', async (original) => ({
  ...(await original<typeof import('../viewer/file-actions')>()),
  openUnsupportedFile: (...args: unknown[]) => { h.unsupported.push(args); return Promise.resolve(); },
}));

import { must, pick, setHtml } from '../../../../testing/dom-query';
import { APP, ROOT, installApi, loadTab, madePanels } from '../../../../testing/files-tab-coverage-world';
import type { RecPanel, TabWorld } from '../../../../testing/files-tab-coverage-world';
import { app } from '../../app/shell/state';

interface FakeTab { path: string; data: Record<string, unknown>; loaded: boolean; panel: unknown }
interface FakeTabs { add(path: string, data: Record<string, unknown>): FakeTab; tabs: FakeTab[]; active: unknown; find(path: string): FakeTab | null }
const tabsOf = (ed: { tabs: unknown }): FakeTabs => ed.tabs as FakeTabs;
const EDITOR_AREA = '<div class="ws-editor-area"><div id="ws-editor"></div><div id="ws-editor-side" hidden></div></div>';

let world: TabWorld;
beforeEach(async () => {
  h.alerts = [];
  h.unsupported = [];
  Object.assign(app, { cachedProjectTreeAll: null, activeTab: 'sessions' });
  world = await loadTab();
  setHtml(world.viewer, EDITOR_AREA);
});
afterEach(() => { Object.assign(app, { cachedProjectTreeAll: null }); });

describe('readForEditor', () => {
  test('a file is read by its folder; a read that throws is an error', async () => {
    const api = installApi({ readProjectFile: { ok: true, content: 'x' } });
    expect(await world.tab.readForEditor(world.project, ROOT, 'a.md')).toEqual({ ok: true, content: 'x' });
    expect(api.readProjectFile).toHaveBeenCalledWith(ROOT, 'a.md');
    api.readProjectFile.mockImplementation(() => { throw new Error('Disk gone'); });
    expect(await world.tab.readForEditor(world.project, ROOT, 'a.md')).toEqual({ ok: false, error: 'Disk gone' });
  });

  test('memory.md is made when it is not there yet, then read, and the folder listing is dropped', async () => {
    const api = installApi({ readProjectFile: { ok: false }, createProjectFile: { ok: true } });
    api.readProjectFile.mockResolvedValueOnce({ ok: false }).mockResolvedValueOnce({ ok: true, content: '' });
    world.tab.filesState(world.project, ROOT).cache.set('', { at: 1, entries: [], error: null });
    expect(await world.tab.readForEditor(world.project, ROOT, 'memory.md')).toEqual({ ok: true, content: '' });
    expect(api.createProjectFile).toHaveBeenCalledWith('p1', 'memory.md');
    expect(world.tab.filesState(world.project, ROOT).cache.size).toBe(0);
  });

  test('made but then not readable, not made, or not the project folder: the first answer stands', async () => {
    const api = installApi({ readProjectFile: { ok: false, error: 'first' }, createProjectFile: { ok: true } });
    api.readProjectFile.mockResolvedValueOnce({ ok: false, error: 'first' }).mockImplementationOnce(() => { throw new Error('again'); });
    expect(await world.tab.readForEditor(world.project, ROOT, 'memory.md')).toEqual({ ok: false, error: 'again' });
    api.createProjectFile.mockResolvedValue({ ok: false });
    expect((await world.tab.readForEditor(world.project, ROOT, 'memory.md'))?.error).toBe('first');
    api.createProjectFile.mockResolvedValue(null);
    expect((await world.tab.readForEditor(world.project, ROOT, 'memory.md'))?.error).toBe('first');
    api.createProjectFile.mockClear();
    await world.tab.readForEditor(world.project, APP, 'memory.md');
    await world.tab.readForEditor(world.project, ROOT, 'other.md');
    expect(api.createProjectFile).not.toHaveBeenCalled();
  });
});

describe('openFileInProjectEditor', () => {
  test('reads the file, opens it in a tab of the editor and marks it selected', async () => {
    const api = installApi({ readProjectFile: { ok: true, content: 'text', filePath: `${ROOT}/src/a.ts` } });
    await world.tab.openFileInProjectEditor(world.project, 'src/a.ts');
    const ed = must(world.tab.projectEditors.get('p1'));
    expect(api.readProjectFile).toHaveBeenCalledWith(ROOT, 'src/a.ts');
    expect(tabsOf(ed).tabs.map(tab => [tab.path, tab.loaded, tab.data])).toEqual([[`${ROOT}/src/a.ts`, true, { projectId: 'p1', root: ROOT, rel: 'src/a.ts' }]]);
    expect(pick(world.viewer, '#ws-editor').firstElementChild).toBe(ed.host);
    expect(world.tab.filesState(world.project, ROOT).selected).toBe('src/a.ts');
  });

  test('a file already open in a tab only comes back, with what was typed in it', async () => {
    const api = installApi({ readProjectFile: { ok: true, content: 'text' } });
    await world.tab.openFileInProjectEditor(world.project, 'a.md');
    world.tab.showDiffView(world.project, { title: 'T', oldContent: 'a', newContent: 'b', filename: 'a.md' });
    await world.tab.openFileInProjectEditor(world.project, 'a.md', { root: ROOT });
    expect(api.readProjectFile).toHaveBeenCalledTimes(1);
    expect(world.viewer.querySelector('.ws-diff-view')).toBeNull();
    expect(tabsOf(must(world.tab.projectEditors.get('p1'))).tabs).toHaveLength(1);
  });

  test('a file of another folder is a tab of its own, found by its path', async () => {
    installApi({ readProjectFile: { ok: true, content: 'app' } });
    await world.tab.openFileInProjectEditor(world.project, 'app.js', { root: APP });
    const ed = must(world.tab.projectEditors.get('p1'));
    expect(tabsOf(ed).tabs.map(tab => tab.path)).toEqual([`${APP}/app.js`]);
    must(tabsOf(ed).tabs.at(0)).data = {};
    await world.tab.openFileInProjectEditor(world.project, 'app.js', { root: APP });
    expect(tabsOf(ed).tabs).toHaveLength(1);
    expect(tabsOf(ed).tabs[0]?.data).toEqual({ projectId: 'p1', root: APP, rel: 'app.js' });
  });

  test('a page without the editor area only remembers the selection', async () => {
    const api = installApi({ readProjectFile: { ok: true, content: 'text' } });
    world.viewer.innerHTML = '';
    await world.tab.openFileInProjectEditor(world.project, 'a.md');
    expect(api.readProjectFile).not.toHaveBeenCalled();
    expect(world.tab.filesState(world.project, ROOT).selected).toBe('a.md');
  });

  test('an answer that comes late is dropped: another file asked for, the page gone, another project shown', async () => {
    const gates: Array<(value: unknown) => void> = [];
    const api = installApi({ readProjectFile: null });
    api.readProjectFile.mockImplementation(() => new Promise(resolve => { gates.push(resolve); }));
    const first = world.tab.openFileInProjectEditor(world.project, 'a.md');
    const second = world.tab.openFileInProjectEditor(world.project, 'b.md');
    must(gates[0])({ ok: true, content: 'a' });
    must(gates[1])({ ok: true, content: 'b' });
    await Promise.all([first, second]);
    expect(tabsOf(must(world.tab.projectEditors.get('p1'))).tabs.map(tab => tab.path)).toEqual([`${ROOT}/b.md`]);
    const third = world.tab.openFileInProjectEditor(world.project, 'c.md');
    world.viewer.innerHTML = '';
    must(gates[2])({ ok: true, content: 'c' });
    await third;
    setHtml(world.viewer, EDITOR_AREA);
    const fourth = world.tab.openFileInProjectEditor(world.project, 'd.md');
    world.globals.selectedProject = () => ({ id: 'p2' });
    must(gates[3])({ ok: true, content: 'd' });
    await fourth;
    expect(tabsOf(must(world.tab.projectEditors.get('p1'))).tabs.map(tab => tab.path)).toEqual([`${ROOT}/b.md`]);
  });

  test('a file that cannot be previewed: left alone while restoring, handed to its application when asked for', async () => {
    installApi({ readProjectFile: { ok: false, code: 'PREVIEW_UNAVAILABLE' } });
    await world.tab.openFileInProjectEditor(world.project, 'logo.png');
    expect(h.unsupported).toEqual([]);
    expect(world.tab.filesState(world.project, ROOT).selected).toBeNull();
    const ed = world.tab.ensureProjectEditor('p1');
    tabsOf(ed).add(`${ROOT}/other.md`, { projectId: 'p1', root: ROOT, rel: 'other.md' });
    await world.tab.openFileInProjectEditor(world.project, 'logo.png', { allowExternal: true });
    expect(h.unsupported).toEqual([[{ ok: false, code: 'PREVIEW_UNAVAILABLE' }, `${ROOT}/logo.png`, ROOT]]);
    expect(pick(world.viewer, '#ws-editor').firstElementChild).toBe(ed.host);
  });

  test('a file that cannot be read says so in the editor, or in an alert when other files are open', async () => {
    const api = installApi({ readProjectFile: { ok: false, error: 'No such file' } });
    await world.tab.openFileInProjectEditor(world.project, 'gone.md');
    expect(pick(world.viewer, '#ws-editor').textContent).toBe('No such file');
    api.readProjectFile.mockResolvedValue({ ok: false });
    const ed = must(world.tab.projectEditors.get('p1'));
    tabsOf(ed).add(`${ROOT}/open.md`, { projectId: 'p1', root: ROOT, rel: 'open.md' });
    await world.tab.openFileInProjectEditor(world.project, 'gone2.md');
    expect(h.alerts).toEqual(['Could not open the file.']);
    expect(pick(world.viewer, '#ws-editor').textContent).toBe('No such file');
  });

  test('a tab that was waiting for a file that is gone is closed', async () => {
    installApi({ readProjectFile: { ok: false, error: 'Gone' } });
    const ed = world.tab.ensureProjectEditor('p1');
    tabsOf(ed).add(`${ROOT}/a.md`, { projectId: 'p1', root: ROOT, rel: 'a.md' });
    await world.tab.openFileInProjectEditor(world.project, 'a.md');
    expect(tabsOf(ed).tabs).toEqual([]);
    expect(pick(world.viewer, '#ws-editor').textContent).toBe('Gone');
  });

  test('the text kept of a file that is gone is shown to be saved again; an editor that reuses a tab leaves it as it is', async () => {
    installApi({ readProjectFile: { ok: false }, getDraft: { base: 'kept' } });
    await world.tab.openFileInProjectEditor(world.project, 'draft.md');
    const ed = must(world.tab.projectEditors.get('p1'));
    expect(tabsOf(ed).tabs.map(tab => tab.loaded)).toEqual([true]);
    expect(world.log).toContainEqual(['tabs:fill', `${ROOT}/draft.md`, 'kept', true]);
    installApi({ readProjectFile: { ok: true, content: 'text' } });
    const reuse: FakeTab = { path: `${ROOT}/r.md`, data: {}, loaded: true, panel: {} };
    tabsOf(ed).add = () => reuse;
    await world.tab.openFileInProjectEditor(world.project, 'r.md');
    expect(world.log.filter(entry => (entry as unknown[])[0] === 'tabs:fill')).toHaveLength(1);
  });
});

describe('openProjectEditorLocation', () => {
  test('a file of the project opens in its tab at the line; with no line it only opens', async () => {
    installApi({ readProjectFile: { ok: true, content: 'text' } });
    const ed = world.tab.ensureProjectEditor('p1');
    const panel = await world.tab.openProjectEditorLocation(ed, `${ROOT}/src/a.ts`, { line: 3, column: 2 });
    expect((panel as unknown as RecPanel & { log?: unknown })).toBe(must(tabsOf(ed).tabs.at(0)).panel);
    expect(world.log).toContainEqual(['panel:goTo', 3, 2]);
    world.log.length = 0;
    await world.tab.openProjectEditorLocation(ed, `${ROOT}/src/a.ts`);
    expect(world.log.filter(entry => (entry as unknown[])[0] === 'panel:goTo')).toEqual([]);
    expect(tabsOf(ed).tabs).toHaveLength(1);
  });

  test('a file outside the folders is a tab with no folder; one that cannot be read gives nothing', async () => {
    const api = installApi({ readFileForPanel: { ok: true, content: 'x' } });
    const ed = world.tab.ensureProjectEditor('p1');
    await world.tab.openProjectEditorLocation(ed, '/elsewhere/x.md');
    expect(must(tabsOf(ed).tabs.at(0)).data).toEqual({});
    api.readFileForPanel.mockResolvedValue({ ok: false, error: 'No' });
    expect(await world.tab.openProjectEditorLocation(ed, '/elsewhere/y.md')).toBeNull();
    const gone = world.tab.ensureProjectEditor('gone');
    api.readFileForPanel.mockResolvedValue({ ok: true, content: 'z' });
    await world.tab.openProjectEditorLocation(gone, `${ROOT}/z.md`);
    expect(must(tabsOf(gone).tabs.at(0)).data).toEqual({});
  });

  test('a folder written with backslashes gives a relative path with slashes', async () => {
    installApi({ readProjectFile: { ok: true, content: 'x' } });
    const win = { ...world.project, root: 'C:\\work\\demo', folders: [] };
    world.globals.findTreeProject = () => win;
    const ed = world.tab.ensureProjectEditor('p1');
    await world.tab.openProjectEditorLocation(ed, 'C:\\work\\demo\\src\\a.ts');
    expect(must(tabsOf(ed).tabs.at(0)).data).toEqual({ projectId: 'p1', root: 'C:\\work\\demo', rel: 'src/a.ts' });
  });
});

describe('the side editor', () => {
  test('a link to a file outside its folder, or when the page shows another project, opens in a window', async () => {
    const side = world.tab.ensureSideEditor();
    await world.tab.openSideEditorLink(side, '/elsewhere/x.md');
    Object.assign(side, { projectId: 'p1', root: ROOT });
    await world.tab.openSideEditorLink(side, '/elsewhere/x.md');
    world.globals.selectedProject = () => ({ id: 'p2' });
    await world.tab.openSideEditorLink(side, `${ROOT}/a.md`);
    world.globals.selectedProject = () => null;
    await world.tab.openSideEditorLink(side, `${ROOT}/a.md`);
    expect(world.log.filter(entry => (entry as unknown[])[0] === 'openFileInWindow')).toHaveLength(4);
  });

  test('a link to a file of its folder opens beside, at the line; with no line it only opens', async () => {
    installApi({ readProjectFile: { ok: true, content: 'text' } });
    const side = world.tab.ensureSideEditor();
    Object.assign(side, { projectId: 'p1', root: ROOT });
    await world.tab.openSideEditorLink(side, `${ROOT}/docs/a.md`, { line: 5 });
    expect(must(madePanels.at(-1)).calls.at(-1)).toEqual(['goTo', 5, undefined]);
    await world.tab.openSideEditorLink(side, `${ROOT}/docs/a.md`);
    expect(must(madePanels.at(-1)).calls.filter(call => call[0] === 'goTo')).toHaveLength(1);
  });

  test('a folder written with backslashes is followed with backslashes', async () => {
    installApi({ readProjectFile: { ok: true, content: 'text' } });
    const win = { id: 'p1', root: 'C:\\work\\demo' };
    world.globals.selectedProject = () => win;
    const side = world.tab.ensureSideEditor();
    Object.assign(side, { projectId: 'p1', root: 'C:\\work\\demo' });
    await world.tab.openSideEditorLink(side, 'C:\\work\\demo\\docs\\a.md');
    expect(side.rel).toBe('docs/a.md');
  });
});

describe('openFileToSide', () => {
  test('nothing without the editor area; a file read opens beside, once, and shows the pane', async () => {
    installApi({ readProjectFile: { ok: true, content: 'text', filePath: `${ROOT}/a.md` } });
    world.viewer.innerHTML = '';
    await world.tab.openFileToSide(world.project, ROOT, 'a.md');
    expect(madePanels).toHaveLength(0);
    setHtml(world.viewer, EDITOR_AREA);
    await world.tab.openFileToSide(world.project, ROOT, 'a.md');
    const side = world.tab.ensureSideEditor();
    const panel = must(madePanels.at(-1));
    expect(panel.calls).toEqual([['open', 'a.md', `${ROOT}/a.md`, 'text', { ok: true, content: 'text', filePath: `${ROOT}/a.md` }]]);
    expect([side.projectId, side.root, side.rel]).toEqual(['p1', ROOT, 'a.md']);
    expect(pick(world.viewer, '#ws-editor-side').hidden).toBe(false);
    expect(pick(world.viewer, '.ws-editor-area').classList.contains('has-side')).toBe(true);
    await world.tab.openFileToSide(world.project, ROOT, 'a.md');
    expect(panel.calls.filter(call => call[0] === 'open')).toHaveLength(1);
  });

  test('a file whose answer has no path is shown under the one it was asked for', async () => {
    installApi({ readProjectFile: { ok: true, content: 'text' } });
    await world.tab.openFileToSide(world.project, ROOT, 'b.md');
    expect(must(madePanels.at(-1)).calls[0]?.[2]).toBe(`${ROOT}/b.md`);
  });

  test('the file already beside is kept when its editor will not let go; a file that cannot be shown is said', async () => {
    const api = installApi({ readProjectFile: { ok: true, content: 'text' } });
    await world.tab.openFileToSide(world.project, ROOT, 'a.md');
    const panel = must(madePanels.at(-1));
    panel.leave = false;
    await world.tab.openFileToSide(world.project, ROOT, 'b.md');
    expect(world.tab.ensureSideEditor().rel).toBe('a.md');
    panel.leave = true;
    api.readProjectFile.mockResolvedValue({ ok: false, error: 'Unreadable' });
    await world.tab.openFileToSide(world.project, ROOT, 'c.md');
    expect(h.alerts).toEqual(['Unreadable']);
    api.readProjectFile.mockResolvedValue({ ok: false });
    await world.tab.openFileToSide(world.project, ROOT, 'c.md');
    expect(h.alerts.at(-1)).toBe('Could not open the file.');
    api.readProjectFile.mockResolvedValue({ ok: false, code: 'PREVIEW_UNAVAILABLE' });
    await world.tab.openFileToSide(world.project, ROOT, 'logo.png');
    expect(h.unsupported).toHaveLength(1);
  });
});

describe('the diff view', () => {
  const show = (oldContent: string, newContent: string, extra: object = {}) => world.tab.showDiffView(world.project, { title: 'Changes', oldContent, newContent, filename: 'a.md', ...extra });

  test('with no editor area there is nothing to show', () => {
    world.viewer.innerHTML = '';
    show('a', 'b');
    expect(world.log).toEqual([]);
  });

  test('two texts that differ are compared; the one before is closed', () => {
    show('a', 'b', { detail: 'HEAD' });
    expect(world.log).toContainEqual(['createUnifiedMergeViewer', 'a.md', 'a', 'b', { readOnly: true }]);
    expect(pick(world.viewer, '#ws-editor').firstElementChild?.className).toBe('ws-diff-view');
    show('a', 'c');
    expect(world.log).toContainEqual(['viewer:destroy', 'a.md']);
    expect(world.viewer.querySelectorAll('.ws-diff-view')).toHaveLength(1);
  });

  test('two equal texts show no comparison; closing puts the editor, or the empty message, back', () => {
    const ed = world.tab.ensureProjectEditor('p1');
    show('same', 'same');
    expect(world.log.filter(entry => (entry as unknown[])[0] === 'createUnifiedMergeViewer')).toEqual([]);
    world.tab.closeDiffView();
    expect(pick(world.viewer, '#ws-editor').textContent).toBe('Pick a file to read or edit it here.');
    tabsOf(ed).add(`${ROOT}/a.md`, {});
    show('a', 'b');
    world.tab.closeDiffView();
    expect(pick(world.viewer, '#ws-editor').firstElementChild).toBe(ed.host);
    expect(() => world.tab.closeDiffView()).not.toThrow();
  });

  test('closing without restoring leaves the area as it is; a viewer that fails to close does not stop it', () => {
    show('a', 'b');
    world.globals.createUnifiedMergeViewer = () => ({ destroy: () => { throw new Error('boom'); } });
    show('a', 'c');
    world.tab.closeDiffView({ restore: false });
    expect(world.viewer.querySelector('.ws-diff-view')).toBeNull();
    show('a', 'd');
    world.viewer.innerHTML = '';
    expect(() => world.tab.closeDiffView()).not.toThrow();
  });
});

describe('projectTreeReveal', () => {
  const tabOf = (path: string, data?: Record<string, unknown>) => ({ path, ...(data ? { data } : {}) });

  test('no tree to show it in: a session window, a file outside every project, a hidden folder, another project than the window', () => {
    Object.assign(app, { cachedProjectTreeAll: { projects: [{ id: 'p1', name: 'Demo', root: ROOT, folders: [{ path: APP }] }] } });
    world.globals.SESSION_WINDOW = { sessionId: 's1' };
    expect(world.tab.projectTreeReveal(tabOf(`${ROOT}/a.md`, { projectId: 'p1' }))).toBeNull();
    world.globals.SESSION_WINDOW = null;
    expect(world.tab.projectTreeReveal(tabOf('/elsewhere/x.md'))).toBeNull();
    expect(world.tab.projectTreeReveal(tabOf(`${ROOT}/.git/config`, { projectId: 'p1' }))).toBeNull();
    world.globals.PROJECT_WINDOW = { projectId: 'p2', tab: 'files' };
    expect(world.tab.projectTreeReveal(tabOf(`${ROOT}/a.md`, { projectId: 'p1' }))).toBeNull();
  });

  test('a tab of the project shows its row: by the folder it came from, by the folder that holds it, or by the project that owns it', async () => {
    installApi({ readProjectFile: { ok: true, content: 'x' }, listProjectDirectory: { ok: true, entries: [] } });
    Object.assign(app, { cachedProjectTreeAll: { projects: [{ id: 'p1', name: 'Demo', root: ROOT, folders: [{ path: APP }] }] } });
    const fromData = world.tab.projectTreeReveal(tabOf(`${APP}/lib/main.js`, { projectId: 'p1', root: APP }));
    expect(typeof fromData).toBe('function');
    const byFolder = world.tab.projectTreeReveal(tabOf(`${ROOT}/docs/a.md`, { projectId: 'p1', root: '/gone' }));
    expect(typeof byFolder).toBe('function');
    const byOwner = world.tab.projectTreeReveal(tabOf(`${ROOT}/docs/a.md`));
    expect(typeof byOwner).toBe('function');
    world.globals.PROJECT_WINDOW = { projectId: 'p1', tab: 'files' };
    expect(typeof world.tab.projectTreeReveal(tabOf(`${ROOT}/docs/a.md`, { projectId: 'p1' }))).toBe('function');
    await byFolder?.();
    const ui = world.tab.filesUi(world.project);
    expect(ui.root).toBe(ROOT);
    expect(ui.view).toBe('explorer');
    expect(world.tab.filesState(world.project, ROOT).expanded.has('docs')).toBe(true);
    expect(world.tab.filesState(world.project, ROOT).selected).toBe('docs/a.md');
  });
});

describe('revealInProjectTree', () => {
  test('in the main window: the Projects tab of the sidebar, the project on its Files tab, the file opened and its row in sight', async () => {
    const entries = (_root: string, rel: string) => ({ ok: true, entries: rel === '' ? [{ name: 'docs', relativePath: 'docs', type: 'directory' }] : [{ name: 'a.md', relativePath: 'docs/a.md', type: 'file', viewable: true }] });
    installApi({ readProjectFile: { ok: true, content: 'x' }, listProjectDirectory: entries });
    const tabButton = document.createElement('button');
    tabButton.className = 'sidebar-tab';
    tabButton.dataset.tab = 'projects';
    const clicked = vi.fn();
    tabButton.addEventListener('click', clicked);
    document.body.appendChild(tabButton);
    setHtml(world.viewer, `${EDITOR_AREA}<div id="ws-files-list" class="ws-files-list"></div>`);
    const scrolled = vi.fn();
    const original = Element.prototype.scrollIntoView;
    Element.prototype.scrollIntoView = scrolled;
    try {
      await world.tab.revealInProjectTree(world.project, ROOT, 'docs/a.md');
      expect(clicked).toHaveBeenCalledTimes(1);
      expect(world.log).toContainEqual(['selectProject', 'p1', { tab: 'files' }]);
      expect(scrolled).toHaveBeenCalledWith({ block: 'center' });
      app.activeTab = 'projects';
      await world.tab.revealInProjectTree(world.project, ROOT, 'docs/a.md');
      expect(clicked).toHaveBeenCalledTimes(1);
    } finally {
      Element.prototype.scrollIntoView = original;
    }
  });

  test('in a project window the tab is shown in place; on Windows a path keeps its backslashes', async () => {
    installApi({ readProjectFile: { ok: true, content: 'x' } }, 'win32');
    world.globals.PROJECT_WINDOW = { projectId: 'p1', tab: 'files' };
    await world.tab.revealInProjectTree(world.project, ROOT, 'docs/deep/a.md');
    expect(world.log).toContainEqual(['showProjectTab', world.project, 'files']);
    const state = world.tab.filesState(world.project, ROOT);
    expect([...state.expanded]).toEqual(['docs', 'docs\\deep']);
    expect(state.selected).toBe('docs\\deep\\a.md');
  });
});
