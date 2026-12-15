// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The project Files tab's view handed from the main window to the project's window (localStorage), the folder listings and their
// cache, and what a file action (rename, move, trash, create) does to every tab's selection, folders, editors and clipboard.
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

const h = vi.hoisted((): { alerts: unknown[] } => ({ alerts: [] }));

vi.mock('../../ui/overlay-target', async (original) => ({ ...(await original<typeof import('../../ui/overlay-target')>()), alertOnTarget: (message: unknown) => { h.alerts.push(message); } }));

import { must, setHtml } from '../../../../testing/dom-query';
import { APP, ROOT, installApi, loadTab, madePanels } from '../../../../testing/files-tab-coverage-world';
import type { TabWorld } from '../../../../testing/files-tab-coverage-world';
import { app } from '../../app/shell/state';

interface FakeTab { path: string; data: Record<string, unknown>; loaded: boolean }
interface FakeTabs { add(path: string, data: Record<string, unknown>): FakeTab; tabs: FakeTab[]; mirror(files: unknown): void }
const tabsOf = (ed: { tabs: unknown }): FakeTabs => ed.tabs as FakeTabs;

let world: TabWorld;
beforeEach(async () => {
  h.alerts = [];
  Object.assign(app, { cachedProjectTreeAll: null });
  world = await loadTab();
  installApi({});
});
afterEach(() => { Object.assign(app, { cachedProjectTreeAll: null }); });

const inFilesWindow = (): void => { world.globals.PROJECT_WINDOW = { projectId: 'p1', tab: 'files' }; };

describe('leaving the view for the project window', () => {
  test('writes the roots with their open folders and selection, the open files, and no side file when none is open', () => {
    const state = world.tab.filesState(world.project, ROOT);
    state.expanded.add('docs');
    state.selected = 'docs/a.md';
    localStorage.setItem('editorTabs:project:p1', JSON.stringify({ files: [{ path: `${ROOT}/docs/a.md` }] }));
    world.tab.leaveFilesViewForWindow(world.project);
    const left = JSON.parse(localStorage.getItem('projectWindowFiles:p1') ?? 'null') as { root: string; trees: unknown[]; files: unknown[]; side: unknown };
    expect(left.root).toBe(ROOT);
    expect(left.trees).toEqual([{ root: ROOT, expanded: ['docs'], selected: 'docs/a.md' }]);
    expect(left.files).toEqual([{ path: `${ROOT}/docs/a.md` }]);
    expect(left.side).toBeNull();
    expect(world.log).toContainEqual(['flushViewerDrafts']);
  });

  test('with nothing stored, or a stored value that is not JSON, there are no files; a file beside the editor is named', () => {
    world.tab.leaveFilesViewForWindow(world.project);
    expect((JSON.parse(localStorage.getItem('projectWindowFiles:p1') ?? 'null') as { files: unknown[] }).files).toEqual([]);
    localStorage.setItem('editorTabs:project:p1', '{nope');
    const side = world.tab.ensureSideEditor();
    Object.assign(side, { projectId: 'p1', root: ROOT, rel: 'docs/a.md' });
    side.panel.filePath = `${ROOT}/docs/a.md`;
    world.tab.leaveFilesViewForWindow(world.project);
    const left = JSON.parse(localStorage.getItem('projectWindowFiles:p1') ?? 'null') as { files: unknown[]; side: unknown };
    expect(left.files).toEqual([]);
    expect(left.side).toEqual({ root: ROOT, rel: 'docs/a.md' });
    Object.assign(side, { projectId: 'other' });
    world.tab.leaveFilesViewForWindow(world.project);
    expect((JSON.parse(localStorage.getItem('projectWindowFiles:p1') ?? 'null') as { side: unknown }).side).toBeNull();
  });
});

describe('taking the view in the project window', () => {
  const leave = (more: Record<string, unknown> = {}): void => {
    localStorage.setItem('projectWindowFiles:p1', JSON.stringify({
      at: Date.now(), root: APP, trees: [{ root: APP, expanded: ['lib'], selected: 'lib/main.js' }], files: [{ path: `${APP}/lib/main.js` }], side: null, ...more,
    }));
  };

  test('only a Files window takes it', () => {
    leave();
    expect(world.tab.takeFilesViewFromMain(world.project)).toBeNull();
    world.globals.PROJECT_WINDOW = { projectId: 'p1', tab: 'git' };
    expect(world.tab.takeFilesViewFromMain(world.project)).toBeNull();
    expect(localStorage.getItem('projectWindowFiles:p1')).not.toBeNull();
  });

  test('the roots, folders and selection are set, the files mirrored, a comparison closed, and the key removed', () => {
    inFilesWindow();
    world.viewer.innerHTML = '<div id="ws-editor"></div>';
    world.tab.showDiffView(world.project, { title: 'T', oldContent: 'a', newContent: 'b', filename: 'a.md' });
    leave();
    const view = world.tab.takeFilesViewFromMain(world.project);
    expect(view?.root).toBe(APP);
    const ui = world.tab.filesUi(world.project);
    expect([ui.root, ui.view]).toEqual([APP, 'explorer']);
    const state = world.tab.filesState(world.project, APP);
    expect([[...state.expanded], state.selected]).toEqual([['lib'], 'lib/main.js']);
    expect(world.log).toContainEqual(['tabs:mirror', [{ path: `${APP}/lib/main.js` }]]);
    expect(world.viewer.querySelector('.ws-diff-view')).toBeNull();
    expect(localStorage.getItem('projectWindowFiles:p1')).toBeNull();
  });

  test('a view that is too old, not there, or not JSON is not taken; a diff of another project stays', () => {
    inFilesWindow();
    expect(world.tab.takeFilesViewFromMain(world.project)).toBeNull();
    leave({ at: Date.now() - 120000 });
    expect(world.tab.takeFilesViewFromMain(world.project)).toBeNull();
    localStorage.setItem('projectWindowFiles:p1', '{nope');
    expect(world.tab.takeFilesViewFromMain(world.project)).toBeNull();
    world.viewer.innerHTML = '<div id="ws-editor"></div>';
    world.tab.showDiffView({ ...world.project, id: 'p2' }, { title: 'T', oldContent: 'a', newContent: 'b', filename: 'a.md' });
    leave();
    world.tab.takeFilesViewFromMain(world.project);
    expect(world.viewer.querySelector('.ws-diff-view')).not.toBeNull();
  });

  test('drawing a window takes the view first, draws, then opens the side file; with nothing left it only draws', () => {
    installApi({ readProjectFile: { ok: true, content: 'side text' } });
    inFilesWindow();
    world.viewer.innerHTML = '<div class="ws-editor-area"><div id="ws-editor"></div><div id="ws-editor-side" hidden></div></div>';
    const order: string[] = [];
    world.tab.drawWithFilesViewFromMain(world.project, () => order.push('draw'));
    expect(order).toEqual(['draw']);
    leave({ side: { root: ROOT, rel: 'docs/a.md' } });
    world.tab.drawWithFilesViewFromMain(world.project, () => order.push('draw'));
    expect(order).toEqual(['draw', 'draw']);
  });
});

describe('the project window follows what the main window leaves', () => {
  const storage = (key: string | null, newValue: string | null): void => {
    window.dispatchEvent(new StorageEvent('storage', { key, newValue }));
  };

  test('bound once for a window; a change of the view of its project draws the page again', () => {
    world.tab.bindProjectWindowStorage();
    world.tab.bindProjectWindowStorage();
    storage('projectWindowFiles:p1', '{}');
    expect(world.log.filter(entry => (entry as unknown[])[0] === 'renderOverview')).toEqual([]);
    inFilesWindow();
    storage('projectWindowFiles:p1', null);
    storage('other', '{}');
    expect(world.log.filter(entry => (entry as unknown[])[0] === 'renderOverview')).toEqual([]);
    world.globals.findTreeProject = () => null;
    storage('projectWindowFiles:p1', '{}');
    expect(world.log.filter(entry => (entry as unknown[])[0] === 'renderOverview')).toEqual([]);
    world.globals.findTreeProject = (id: string) => (id === 'p1' ? world.project : null);
    storage('projectWindowFiles:p1', '{}');
    expect(world.log.filter(entry => (entry as unknown[])[0] === 'renderOverview')).toHaveLength(1);
    world.globals.PROJECT_WINDOW = { projectId: 'p1', tab: 'git' };
    storage('projectWindowFiles:p1', '{}');
    expect(world.log.filter(entry => (entry as unknown[])[0] === 'renderOverview')).toHaveLength(1);
  });
});

describe('listProjectDir', () => {
  test('lists a folder once for a while; a failed listing is an empty one with its reason', async () => {
    const api = installApi({ listProjectDirectory: { ok: true, entries: [{ name: 'a.md', relativePath: 'a.md', type: 'file' }] } });
    const state = world.tab.filesState(world.project, ROOT);
    expect((await world.tab.listProjectDir(world.project, state, '')).map(entry => entry.name)).toEqual(['a.md']);
    await world.tab.listProjectDir(world.project, state, '');
    expect(api.listProjectDirectory).toHaveBeenCalledTimes(1);
    expect(api.listProjectDirectory).toHaveBeenCalledWith(ROOT, '');
    api.listProjectDirectory.mockResolvedValue({ ok: false });
    expect(await world.tab.listProjectDir(world.project, state, 'docs')).toEqual([]);
    expect(state.cache.get('docs')?.error).toBe('Could not read the folder');
    api.listProjectDirectory.mockImplementation(() => { throw new Error('Offline'); });
    await world.tab.listProjectDir(world.project, state, 'src');
    expect(state.cache.get('src')?.error).toBe('Offline');
  });

  test('a folder with no root of its own is read from the project folder; a listing that a file action made stale is dropped', async () => {
    const api = installApi({ listProjectDirectory: { ok: true, entries: [{ name: 'a', relativePath: 'a', type: 'file' }] } });
    const state = { ...world.tab.filesState(world.project, ROOT), root: '' };
    await world.tab.listProjectDir(world.project, state, 'x');
    expect(api.listProjectDirectory).toHaveBeenCalledWith(ROOT, 'x');
    api.listProjectDirectory.mockImplementation(() => { state.cacheGeneration = 1; return { ok: true, entries: [{ name: 'b', relativePath: 'b', type: 'file' }] }; });
    expect(await world.tab.listProjectDir(world.project, state, 'y')).toEqual([]);
    expect(state.cache.has('y')).toBe(false);
  });
});

describe('applyProjectFileAction', () => {
  /** What main answers to a file action: the entry, where it went (nowhere for a trash), and both as absolute paths. */
  const change = (action: string, rel: string, to?: { path?: string; rel: string }): Record<string, unknown> => ({
    action, projectPath: ROOT, relativePath: rel, filePath: `${ROOT}/${rel}`,
    ...(to ? { newProjectPath: to.path ?? ROOT, newRelativePath: to.rel, newFilePath: `${to.path ?? ROOT}/${to.rel}` } : {}),
  });
  const rename = change('rename', 'docs/a.md', { rel: 'docs/b.md' });

  test('a rename is followed by the selection, the open folders, the ticks, the Timeline and the cached files', async () => {
    const state = world.tab.filesState(world.project, ROOT);
    Object.assign(state, { selected: 'docs/a.md', picked: new Set(['docs/a.md', 'docs/c.md']), timeline: { rel: 'docs/a.md', name: 'a.md', isDir: false, data: { ok: true }, error: null, request: 1 } });
    state.expanded.add('docs/a.md');
    state.cache.set('docs', { at: Date.now(), entries: [], error: null });
    const files = world.globals.projectsUi as { filesByProject?: Record<string, unknown>; files: Map<string, unknown> };
    files.files.set('p1:docs/a.md', {});
    files.files.set('p1:docs/c.md', {});
    files.files.set('other:docs/a.md', {});
    await world.tab.applyProjectFileAction(rename);
    expect(state.selected).toBe('docs/b.md');
    expect(state.openRequest).toBe(1);
    expect([...state.expanded]).toEqual(['docs/b.md']);
    expect([...state.picked]).toEqual(['docs/b.md', 'docs/c.md']);
    expect(state.timeline).toMatchObject({ rel: 'docs/b.md', name: 'b.md', data: null });
    expect(state.cache.size).toBe(0);
    expect(new Set(files.files.keys())).toEqual(new Set(['other:docs/a.md', 'p1:docs/c.md']));
  });

  test('a trash drops the selection and the Timeline; a create or copy follows nothing', async () => {
    const state = world.tab.filesState(world.project, ROOT);
    Object.assign(state, { selected: 'docs/a.md', timeline: { rel: 'docs/a.md', name: 'a.md', isDir: false, data: null, error: null, request: 1 } });
    await world.tab.applyProjectFileAction(change('trash', 'docs/a.md'));
    expect(state.selected).toBeNull();
    expect(state.timeline).toBeNull();
    Object.assign(state, { selected: 'docs/c.md' });
    await world.tab.applyProjectFileAction(change('create', 'docs/c.md'));
    expect(state.selected).toBe('docs/c.md');
    expect(state.cache.size).toBe(0);
  });

  test('a project that is gone, and a root with no tabs of its own, are skipped', async () => {
    const ui = world.globals.projectsUi as { filesByProject?: Record<string, unknown> };
    ui.filesByProject = { gone: { root: ROOT, roots: new Map() }, p1: {} };
    await expect(world.tab.applyProjectFileAction(rename)).resolves.toBeUndefined();
    delete ui.filesByProject;
    await expect(world.tab.applyProjectFileAction(rename)).resolves.toBeUndefined();
  });

  test('the clipboard and the file to compare go when their file moves, and stay when another one does', async () => {
    world.tab.setFilesClipboard({ mode: 'copy', root: ROOT, rel: 'docs/a.md', name: 'a.md', isDir: false });
    await world.tab.applyProjectFileAction(change('rename', 'src/x.ts', { rel: 'src/y.ts' }));
    expect(world.tab.getFilesClipboard()).not.toBeNull();
    await world.tab.applyProjectFileAction(rename);
    expect(world.tab.getFilesClipboard()).toBeNull();
  });

  test('the editors follow: a renamed file keeps its tab under the new name, a trashed one loses it, one moved out of the folders has no folder', async () => {
    world.viewer.innerHTML = '<div id="ws-editor"></div>';
    world.globals.cachedProjectTreeAll = { projects: [{ id: 'p1' }] };
    const ed = world.tab.ensureProjectEditor('p1');
    const tabs = tabsOf(ed);
    const a = tabs.add(`${ROOT}/docs/a.md`, { projectId: 'p1', root: ROOT, rel: 'docs/a.md' });
    const gone = tabs.add(`${ROOT}/docs/gone.md`, { projectId: 'p1', root: ROOT, rel: 'docs/gone.md' });
    const out = tabs.add(`${ROOT}/docs/out.md`, { projectId: 'p1', root: ROOT, rel: 'docs/out.md' });
    const other = tabs.add(`${ROOT}/src/keep.ts`, { projectId: 'p1', root: ROOT, rel: 'src/keep.ts' });
    localStorage.setItem('editorTabs:project:p1', '[]');
    await world.tab.applyProjectFileAction(rename);
    expect(a.path).toBe(`${ROOT}/docs/b.md`);
    expect(a.data).toMatchObject({ root: ROOT, rel: 'docs/b.md' });
    await world.tab.applyProjectFileAction(change('trash', 'docs/gone.md'));
    expect(tabs.tabs).not.toContain(gone);
    await world.tab.applyProjectFileAction(change('move', 'docs/out.md', { path: '/elsewhere', rel: 'out.md' }));
    expect(out.path).toBe('/elsewhere/out.md');
    expect(out.data).toMatchObject({ root: null, rel: null });
    expect(other.path).toBe(`${ROOT}/src/keep.ts`);
  });

  test('a tab of a project that is gone is moved with no folder', async () => {
    world.viewer.innerHTML = '<div id="ws-editor"></div>';
    world.globals.cachedProjectTreeAll = { projects: [{ id: 'p1' }] };
    const ed = world.tab.ensureProjectEditor('p1');
    const orphan = tabsOf(ed).add(`${ROOT}/docs/a.md`, { projectId: 'gone', root: ROOT, rel: 'docs/a.md' });
    localStorage.setItem('editorTabs:project:p1', '[]');
    await world.tab.applyProjectFileAction(rename);
    expect(orphan.path).toBe(`${ROOT}/docs/b.md`);
    expect(orphan.data).toMatchObject({ root: null, rel: null });
  });

  test('the side editor follows a rename, closes on a trash, and closes without keeping a file moved out of the folders', async () => {
    world.viewer.innerHTML = '<div class="ws-editor-area has-side"><div id="ws-editor-side"></div></div>';
    const side = world.tab.ensureSideEditor();
    const panel = must(madePanels.at(-1));
    Object.assign(side, { projectId: 'p1', root: ROOT, rel: 'docs/a.md' });
    panel.filePath = `${ROOT}/docs/a.md`;
    const relocate = vi.fn();
    (panel as unknown as { relocate: unknown }).relocate = relocate;
    await world.tab.applyProjectFileAction(rename);
    expect(relocate).toHaveBeenCalledWith('b.md', `${ROOT}/docs/b.md`);
    expect([side.root, side.rel]).toEqual([ROOT, 'docs/b.md']);
    panel.filePath = `${ROOT}/docs/b.md`;
    await world.tab.applyProjectFileAction(change('move', 'docs/b.md', { path: '/elsewhere', rel: 'b.md' }));
    expect(panel.calls.at(-1)).toEqual(['destroy', { discard: false }]);
    panel.filePath = `${ROOT}/docs/c.md`;
    await world.tab.applyProjectFileAction(change('trash', 'docs/c.md'));
    expect(panel.calls.at(-1)).toEqual(['destroy', { discard: true }]);
  });

  test('then the tree is drawn again, and the sidebar and the session browser are told', async () => {
    setHtml(world.viewer, '<div id="ws-files-list"></div>');
    installApi({ listProjectDirectory: { ok: true, entries: [{ name: 'a.md', relativePath: 'a.md', type: 'file', viewable: true }] } });
    await world.tab.applyProjectFileAction(rename);
    expect(world.viewer.querySelectorAll('.ws-file-row')).toHaveLength(1);
    expect(world.log).toContainEqual(['applyFilesViewFileAction', rename]);
  });
});
