// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The project Files tab's editor, part one: the editor each project gets and what its tabs call back, the tabs of the files
// that are read in (and the ones that cannot be), the tab shown, and the saves (the brief and any other file).
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

const h = vi.hoisted((): { alerts: unknown[] } => ({ alerts: [] }));

vi.mock('../../ui/overlay-target', async (original) => ({
  ...(await original<typeof import('../../ui/overlay-target')>()),
  alertOnTarget: (message: unknown) => {
    h.alerts.push(message);
  },
}));

import { must, pick } from '../../../../testing/dom-query';
import { APP, ROOT, installApi, loadTab, madePanels, tabsOf, panelOf } from '../../../../testing/files-tab-coverage-world';
import type { TabWorld } from '../../../../testing/files-tab-coverage-world';
import { app } from '../../app/shell/state';
import { partly } from '../../../../testing/stand-in';
import type { EditorTab } from '../viewer/editor-tabs';

let world: TabWorld;
beforeEach(async () => {
  h.alerts = [];
  Object.assign(app, { cachedProjectTreeAll: null });
  world = await loadTab();
});
afterEach(() => {
  Object.assign(app, { cachedProjectTreeAll: null });
});

describe('ensureProjectEditor', () => {
  test('one editor per project: a host, tabs stored under the project, no file shown yet', () => {
    const ed = world.tab.ensureProjectEditor('p1');
    expect(ed.host.className).toBe('ws-editor-panel');
    expect(world.tab.ensureProjectEditor('p1')).toBe(ed);
    expect(tabsOf(ed).options.storageKey).toBe('editorTabs:project:p1');
    expect([ed.panel, ed.root, ed.rel]).toEqual([null, null, null]);
    expect(world.tab.projectEditors.get('p1')).toBe(ed);
  });

  test('the file shown is the active tab: its viewer, folder and path; a tab with no folder has none', () => {
    const ed = world.tab.ensureProjectEditor('p1');
    const { tabs } = ed;
    const tab = tabs.add(`${ROOT}/a.md`, { projectId: 'p1', root: ROOT, rel: 'a.md' });
    tabs.activate(tab);
    expect([ed.panel, ed.root, ed.rel]).toEqual([tab.panel, ROOT, 'a.md']);
    expect(world.tab.filesState(world.project, ROOT).selected).toBe('a.md');
    const other = tabs.add('/elsewhere/b.md', {});
    tabs.activate(other);
    expect([ed.root, ed.rel]).toEqual([null, null]);
  });

  test('its viewers are made with the editor options, and saving or following a link goes through the tab', async () => {
    const api = installApi({
      saveFileForPanel: { ok: true },
      readProjectFile: { ok: true, content: 'text', filePath: `${ROOT}/b.md` },
    });
    const ed = world.tab.ensureProjectEditor('p1');
    const element = document.createElement('div');
    const tab = { data: { projectId: 'p1', root: ROOT, rel: 'a.md' }, panel: { open: vi.fn() } };
    const panel = panelOf(tabsOf(ed).options.createPanel?.(element, tab, { extra: 'kept' }));
    expect(panel).toBe(must(madePanels.at(-1)));
    expect(panel.options).toMatchObject({ extra: 'kept', copyPath: true, copyContent: true, language: 'auto', storageKey: 'markdownPreviewMode', previewByDefault: true });
    const saved = await panel.options.onSave?.(`${ROOT}/a.md`, 'new text', { force: true });
    expect(saved).toEqual({ ok: true });
    expect(api.saveFileForPanel).toHaveBeenCalledWith(`${ROOT}/a.md`, 'new text', { force: true });
    const opened = await panel.options.openFile?.(`${ROOT}/b.md`, { line: 4, column: 2 });
    expect(opened).toBe(must(ed.tabs.tabs.at(-1)).panel);
    expect(must(madePanels.at(0)).calls).toEqual([]);
  });

  test('the tab bar asks for its tab to be shown, names its project, and a removed file is no longer selected', async () => {
    installApi({ readProjectFile: { ok: true, content: 'text' } });
    Object.assign(app, { cachedProjectTreeAll: { projects: [{ id: 'p1', name: 'Demo', root: ROOT, folders: [{ path: APP }] }] } });
    const ed = world.tab.ensureProjectEditor('p1');
    const options = tabsOf(ed).options;
    const tab = ed.tabs.add(`${ROOT}/a.md`, { projectId: 'p1', root: ROOT, rel: 'a.md' });
    await options.onSelect?.(tab);
    expect(tab.loaded).toBe(true);
    expect(options.projectName?.(tab)).toBe('Demo');
    expect(options.projectName?.({ data: { projectId: 'gone' }, path: `${APP}/lib.js` })).toBe('Demo');
    expect(options.projectName?.({ data: { projectId: 'gone' }, path: '/elsewhere/x.md' })).toBe('');
    const state = world.tab.filesState(world.project, ROOT);
    state.selected = 'a.md';
    options.onRemove?.(tab);
    expect(state.selected).toBeNull();
    state.selected = 'other.md';
    options.onRemove?.(tab);
    expect(state.selected).toBe('other.md');
    expect(() => options.onRemove?.({ data: { projectId: 'gone', root: ROOT, rel: 'a.md' } })).not.toThrow();
    expect(() => options.onRemove?.({ data: { projectId: 'p1', root: null, rel: null } })).not.toThrow();
  });
});

describe('allProjectEditors', () => {
  test('the editors of the projects that kept open files, made when asked for', () => {
    Object.assign(app, { cachedProjectTreeAll: { projects: [{ id: 'p1' }, { id: 'p2' }] } });
    world.globals.cachedProjectTreeAll = app.cachedProjectTreeAll;
    expect(world.tab.allProjectEditors()).toEqual([]);
    localStorage.setItem('editorTabs:project:p2', '[]');
    const editors = world.tab.allProjectEditors();
    expect(editors.map((ed) => ed.id)).toEqual(['p2']);
    expect(world.tab.allProjectEditors()[0]).toBe(must(editors.at(0)));
  });

  test('a project window has its own, and no project tree is no project', () => {
    world.globals.PROJECT_WINDOW = { projectId: 'p1', tab: 'files' };
    expect(world.tab.inProjectWindow()).toBe(true);
    expect(world.tab.projectEditorStorageKey('p1')).toBe('editorTabs:project-window:p1');
    localStorage.setItem('editorTabs:project-window:p1', '[]');
    expect(world.tab.allProjectEditors().map((ed) => ed.id)).toEqual(['p1']);
    world.globals.PROJECT_WINDOW = null;
    world.globals.cachedProjectTreeAll = null;
    expect(world.tab.inProjectWindow()).toBe(false);
    expect(world.tab.allProjectEditors().map((ed) => ed.id)).toEqual(['p1']);
  });
});

describe('followProjectEditorTab', () => {
  test('marks the file of the tab shown in the tree of its folder; nothing for a project that is gone', () => {
    const ed = world.tab.ensureProjectEditor('p1');
    const mine = partly<EditorTab>({ data: { projectId: 'p1', root: APP, rel: 'lib/main.js' } });
    world.tab.followProjectEditorTab(ed, mine);
    expect(world.tab.filesState(world.project, APP).selected).toBe('lib/main.js');
    world.tab.followProjectEditorTab(ed, null);
    world.tab.followProjectEditorTab(ed, partly<EditorTab>({ data: { projectId: 'p2', root: APP, rel: 'x' } }));
    expect(world.tab.filesState(world.project, APP).selected).toBe('lib/main.js');
    world.tab.followProjectEditorTab({ ...ed, id: 'gone' }, mine);
    world.globals.selectedProject = () => ({ id: 'p2' });
    world.tab.followProjectEditorTab(ed, partly<EditorTab>({ data: { projectId: 'p1', root: ROOT, rel: 'a.md' } }));
    expect(world.tab.filesState(world.project, ROOT).selected).toBe('a.md');
  });
});

describe('loadProjectEditorTab', () => {
  const tabOf = (ed: ReturnType<TabWorld['tab']['ensureProjectEditor']>, path: string, data: EditorTab['data']) => ed.tabs.add(path, data);

  test('a file of the project is read by its folder and filled in', async () => {
    const api = installApi({ readProjectFile: { ok: true, content: 'hello' } });
    const ed = world.tab.ensureProjectEditor('p1');
    const tab = tabOf(ed, `${ROOT}/a.md`, { projectId: 'p1', root: ROOT, rel: 'a.md' });
    expect(await world.tab.loadProjectEditorTab(ed, tab)).toBe(true);
    expect(api.readProjectFile).toHaveBeenCalledWith(ROOT, 'a.md');
    expect(tab.loaded).toBe(true);
    expect(await world.tab.loadProjectEditorTab(ed, tab)).toBe(true);
  });

  test('a file outside the folders is read by its path, and a failed read is an error', async () => {
    const api = installApi({ readFileForPanel: { ok: true, content: 'x' } });
    const ed = world.tab.ensureProjectEditor('p1');
    const tab = tabOf(ed, '/elsewhere/x.md', { projectId: 'p1' });
    expect(await world.tab.loadProjectEditorTab(ed, tab)).toBe(true);
    expect(api.readFileForPanel).toHaveBeenCalledWith('/elsewhere/x.md');
    const broken = installApi({
      readFileForPanel: () => {
        throw new Error('gone');
      },
    });
    const second = tabOf(ed, '/elsewhere/y.md', {});
    expect(await world.tab.loadProjectEditorTab(ed, second)).toBe(false);
    expect(broken.readFileForPanel).toHaveBeenCalled();
    expect(h.alerts).toEqual(['gone']);
    expect(ed.tabs.tabs.map((t) => t.path)).toEqual(['/elsewhere/x.md']);
  });

  test('a tab closed while it was read is not filled; unsaved text of a gone file is shown', async () => {
    installApi({ readProjectFile: { ok: false, error: 'No such file' }, getDraft: { base: 'saved once' } });
    const ed = world.tab.ensureProjectEditor('p1');
    const tab = tabOf(ed, `${ROOT}/a.md`, { projectId: 'p1', root: ROOT, rel: 'a.md' });
    expect(await world.tab.loadProjectEditorTab(ed, tab)).toBe(true);
    expect(tab.loaded).toBe(true);
    const loose = tabOf(ed, `${ROOT}/b.md`, { projectId: 'p1', root: ROOT, rel: 'b.md' });
    ed.tabs.tabs.splice(ed.tabs.tabs.indexOf(loose), 1);
    expect(await world.tab.loadProjectEditorTab(ed, loose)).toBe(false);
    expect(h.alerts).toEqual([]);
  });

  test('a file that cannot be read and has no draft closes its tab and says why; with no reason, it says so', async () => {
    const api = installApi({ readProjectFile: { ok: false } });
    const ed = world.tab.ensureProjectEditor('p1');
    const tab = tabOf(ed, `${ROOT}/a.md`, { projectId: 'p1', root: ROOT, rel: 'a.md' });
    expect(await world.tab.loadProjectEditorTab(ed, tab)).toBe(false);
    expect(h.alerts).toEqual(['Could not open the file.']);
    expect(ed.tabs.tabs).toEqual([]);
    api.readProjectFile.mockResolvedValue({ ok: false, error: 'Denied' });
    const again = tabOf(ed, `${ROOT}/a.md`, { projectId: 'p1', root: ROOT, rel: 'a.md' });
    expect(await world.tab.loadProjectEditorTab(ed, again)).toBe(false);
    expect(h.alerts.at(-1)).toBe('Denied');
  });

  test('a tab filled by someone else while the read ran is left as it is', async () => {
    const gate: { finish(value: unknown): void } = { finish: () => undefined };
    installApi({
      readProjectFile: () =>
        new Promise((resolve) => {
          gate.finish = resolve;
        }),
    });
    const ed = world.tab.ensureProjectEditor('p1');
    const tab = tabOf(ed, `${ROOT}/a.md`, { projectId: 'p1', root: ROOT, rel: 'a.md' });
    const pending = world.tab.loadProjectEditorTab(ed, tab);
    (tab as { loaded: boolean }).loaded = true;
    gate.finish({ ok: true, content: 'late' });
    expect(await pending).toBe(true);
  });
});

describe('showProjectEditorTab', () => {
  const setup = () => {
    world.viewer.innerHTML = '<div id="ws-editor"></div>';
    const ed = world.tab.ensureProjectEditor('p1');
    const tab = ed.tabs.add(`${ROOT}/a.md`, { projectId: 'p1', root: ROOT, rel: 'a.md' });
    return { ed, tab };
  };

  test('reads the file, puts the editor in the page and activates the tab', async () => {
    installApi({ readProjectFile: { ok: true, content: 'text' } });
    const { ed, tab } = setup();
    await world.tab.showProjectEditorTab(ed, tab);
    expect(pick(world.viewer, '#ws-editor').firstElementChild).toBe(ed.host);
    expect(ed.tabs.active).toBe(tab);
  });

  test('a tab brought back whose file is gone goes without a word, and the one before it is shown', async () => {
    const api = installApi({ readProjectFile: { ok: true, content: 'text' } });
    const { ed, tab } = setup();
    const gone = ed.tabs.add(`${ROOT}/.env`, { projectId: 'p1', root: ROOT, rel: '.env' });
    api.readProjectFile.mockResolvedValueOnce({ ok: false, error: 'ENOENT' });
    await world.tab.showProjectEditorTab(ed, gone, { restoring: true });
    expect(h.alerts).toEqual([]);
    expect(ed.tabs.tabs).toEqual([tab]);
    expect(ed.tabs.active).toBe(tab);
  });

  test('when no tab brought back can be read, all go without a word', async () => {
    installApi({ readProjectFile: { ok: false, error: 'ENOENT' } });
    const { ed, tab } = setup();
    await world.tab.showProjectEditorTab(ed, tab, { restoring: true });
    expect(h.alerts).toEqual([]);
    expect(ed.tabs.tabs).toEqual([]);
  });

  test('a file that cannot be read shows nothing; a newer request wins over an older one', async () => {
    const api = installApi({ readProjectFile: { ok: false, error: 'x' } });
    const { ed, tab } = setup();
    await world.tab.showProjectEditorTab(ed, tab);
    expect(ed.tabs.active).toBeNull();
    const second = ed.tabs.add(`${ROOT}/b.md`, { projectId: 'p1', root: ROOT, rel: 'b.md' });
    const gate: { finish(value: unknown): void } = { finish: () => undefined };
    api.readProjectFile.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          gate.finish = resolve;
        }),
    );
    const older = world.tab.showProjectEditorTab(ed, second);
    ed.request = (ed.request ?? 0) + 1;
    gate.finish({ ok: true, content: 'late' });
    await older;
    expect(ed.tabs.active).toBeNull();
  });

  test('the page of another project keeps its own editor; a diff is closed unless a closed tab asked to keep it', async () => {
    installApi({ readProjectFile: { ok: true, content: 'text' } });
    const { ed, tab } = setup();
    world.globals.selectedProject = () => ({ id: 'p2' });
    await world.tab.showProjectEditorTab(ed, tab);
    expect(pick(world.viewer, '#ws-editor').childElementCount).toBe(0);
    world.globals.selectedProject = () => world.project;
    world.tab.showDiffView(world.project, { title: 'T', oldContent: 'a', newContent: 'b', filename: 'a.md' });
    await world.tab.showProjectEditorTab(ed, tab, { keepDiff: true });
    expect(world.viewer.querySelector('.ws-diff-view')).not.toBeNull();
    await world.tab.showProjectEditorTab(ed, tab);
    expect(world.viewer.querySelector('.ws-diff-view')).toBeNull();
    expect(pick(world.viewer, '#ws-editor').firstElementChild).toBe(ed.host);
  });

  test('a page without the editor area only activates the tab', async () => {
    installApi({ readProjectFile: { ok: true, content: 'text' } });
    const { ed, tab } = setup();
    world.viewer.innerHTML = '';
    await world.tab.showProjectEditorTab(ed, tab);
    expect(ed.tabs.active).toBe(tab);
  });
});

describe('the side editor', () => {
  test('one is made, with its viewer; closing it with nothing open does nothing', () => {
    expect(() => world.tab.closeSideEditor()).not.toThrow();
    const side = world.tab.ensureSideEditor();
    expect(world.tab.ensureSideEditor()).toBe(side);
    expect(side.host.className).toBe('ws-editor-panel');
    expect(side.projectId).toBeNull();
    const panel = panelOf(side.panel);
    expect(panel.options).toMatchObject({ copyPath: true, previewByDefault: true });
  });

  test('closing it empties its pane and forgets the file; its viewer asks for this by itself', () => {
    world.viewer.innerHTML = '<div class="ws-editor-area has-side"><div id="ws-editor-side"><i></i></div></div>';
    const side = world.tab.ensureSideEditor();
    Object.assign(side, { projectId: 'p1', root: ROOT, rel: 'a.md' });
    panelOf(side.panel).options.onClose?.();
    expect(panelOf(side.panel).calls).toEqual([['destroy', { discard: false }]]);
    expect([side.projectId, side.root, side.rel]).toEqual([null, null, null]);
    const pane = pick(world.viewer, '#ws-editor-side');
    expect(pane.hidden).toBe(true);
    expect(pane.childElementCount).toBe(0);
    expect(pick(world.viewer, '.ws-editor-area').classList.contains('has-side')).toBe(false);
    world.tab.closeSideEditor({ discard: true });
    expect(panelOf(side.panel).calls.at(-1)).toEqual(['destroy', { discard: true }]);
    world.viewer.innerHTML = '';
    expect(() => world.tab.closeSideEditor()).not.toThrow();
  });

  test('its viewer saves through the tab and follows a link to a file of its folder', async () => {
    const api = installApi({ saveFileForPanel: { ok: true }, readProjectFile: { ok: true, content: 'linked', filePath: `${ROOT}/b.md` } });
    world.viewer.innerHTML = '<div class="ws-editor-area"><div id="ws-editor-side" hidden></div></div>';
    const side = world.tab.ensureSideEditor();
    Object.assign(side, { projectId: 'p1', root: ROOT, rel: 'a.md' });
    const panel = panelOf(side.panel);
    expect(await panel.options.onSave?.(`${ROOT}/a.md`, 'x')).toEqual({ ok: true });
    expect(api.saveFileForPanel).toHaveBeenCalledWith(`${ROOT}/a.md`, 'x', undefined);
    await panel.options.openLinked?.(`${ROOT}/b.md`, { line: 2, column: 1 });
    expect(panel.calls.at(-1)).toEqual(['goTo', 2, 1]);
  });
});

describe('saveProjectEditorFile', () => {
  const target = (rel: string, root = ROOT) => ({ projectId: 'p1', root, rel, panel: { open: vi.fn() } });

  test('nothing to save to', async () => {
    expect(await world.tab.saveProjectEditorFile(null, '/x', 'y')).toEqual({ ok: false });
  });

  test('a file is saved by its path; a refusal or no answer is shown', async () => {
    const api = installApi({ saveFileForPanel: { ok: true } });
    expect(await world.tab.saveProjectEditorFile(target('src/a.ts'), `${ROOT}/src/a.ts`, 'code', { create: true })).toEqual({ ok: true });
    expect(api.saveFileForPanel).toHaveBeenCalledWith(`${ROOT}/src/a.ts`, 'code', { create: true });
    api.saveFileForPanel.mockResolvedValueOnce({ error: 'Read only' });
    expect(await world.tab.saveProjectEditorFile(target('src/a.ts'), `${ROOT}/src/a.ts`, 'code')).toEqual({ ok: false });
    api.saveFileForPanel.mockResolvedValueOnce({ ok: false });
    expect(await world.tab.saveProjectEditorFile(target('src/a.ts'), `${ROOT}/src/a.ts`, 'code')).toEqual({ ok: false });
    api.saveFileForPanel.mockResolvedValueOnce(null);
    expect(await world.tab.saveProjectEditorFile(target('src/a.ts'), `${ROOT}/src/a.ts`, 'code')).toEqual({ ok: false });
    expect(h.alerts).toEqual(['Read only', 'Could not save the file.', 'Could not save the file.']);
  });

  test('the brief is saved over the version that was read, and one that comes back changed is opened with its version', async () => {
    const api = installApi({ saveProjectBrief: { ok: true, content: 'with its block', version: 'v2' } });
    const open = target('AGENTS.md');
    expect(await world.tab.saveProjectEditorFile(open, `${ROOT}/AGENTS.md`, 'mine', { expectedVersion: 'v1' })).toEqual({ ok: true, version: 'v2' });
    expect(api.saveProjectBrief).toHaveBeenCalledWith('p1', 'mine', { file: 'AGENTS.md', version: 'v1' });
    expect(open.panel.open).toHaveBeenCalledWith('AGENTS.md', `${ROOT}/AGENTS.md`, 'with its block', { fresh: true, version: 'v2' });
    api.saveProjectBrief.mockResolvedValueOnce({ ok: false, code: 'CHANGED', error: 'The file changed on the computer', version: 'v3' });
    expect(await world.tab.saveProjectEditorFile(open, `${ROOT}/AGENTS.md`, 'mine', { expectedVersion: 'v2' })).toEqual({ ok: false, code: 'CHANGED', error: 'The file changed on the computer' });
    expect(h.alerts).toEqual([]);
  });

  test('a kept brief made again is held to no version: a file that is there is not written over', async () => {
    const api = installApi({ saveProjectBrief: { ok: false, code: 'CHANGED', error: 'The file changed on the computer', version: 'v2' } });
    // As the editor asks for a text kept for a file it could not read.
    expect(await world.tab.saveProjectEditorFile(target('CLAUDE.md'), `${ROOT}/CLAUDE.md`, 'kept', { create: true })).toEqual({ ok: false, code: 'CHANGED', error: 'The file changed on the computer' });
    expect(api.saveProjectBrief).toHaveBeenCalledWith('p1', 'kept', { file: 'CLAUDE.md', version: '' });
    expect(h.alerts).toEqual([]);
  });

  test('a file that changed on disk is told to the editor, which asks what to do, with no alert; the version of what was written goes back', async () => {
    const api = installApi({ saveFileForPanel: { ok: true, version: 'v2' } });
    expect(await world.tab.saveProjectEditorFile(target('src/a.ts'), `${ROOT}/src/a.ts`, 'code', { expectedVersion: 'v1' })).toEqual({ ok: true, version: 'v2' });
    expect(api.saveFileForPanel).toHaveBeenCalledWith(`${ROOT}/src/a.ts`, 'code', { expectedVersion: 'v1' });
    api.saveFileForPanel.mockResolvedValueOnce({ ok: false, code: 'CHANGED', error: 'The file changed on the computer', version: 'v3' });
    expect(await world.tab.saveProjectEditorFile(target('src/a.ts'), `${ROOT}/src/a.ts`, 'code', { expectedVersion: 'v2' })).toEqual({ ok: false, code: 'CHANGED', error: 'The file changed on the computer' });
    api.saveFileForPanel.mockResolvedValueOnce({ ok: false, code: 'CHANGED' });
    expect(await world.tab.saveProjectEditorFile(target('src/a.ts'), `${ROOT}/src/a.ts`, 'code', { expectedVersion: 'v2' })).toEqual({ ok: false, code: 'CHANGED' });
    expect(h.alerts).toEqual([]);
  });

  test('a project that is gone has no brief; its files are saved as any other', async () => {
    const api = installApi({ saveFileForPanel: { ok: true } });
    world.globals.findTreeProject = () => null;
    const gone = { ...target('CLAUDE.md'), projectId: 'gone' };
    expect(await world.tab.saveProjectEditorFile(gone, `${ROOT}/CLAUDE.md`, 'brief')).toEqual({ ok: true });
    expect(api.saveFileForPanel).toHaveBeenCalled();
  });

  test('the brief is saved with its folder block back, shown as it is on disk, and counted in the plan meta', async () => {
    const api = installApi({ saveProjectBrief: { ok: true, content: 'brief + block' } });
    const ed = target('CLAUDE.md');
    expect(await world.tab.saveProjectEditorFile(ed, `${ROOT}/CLAUDE.md`, 'brief')).toEqual({ ok: true });
    expect(api.saveProjectBrief).toHaveBeenCalledWith('p1', 'brief');
    expect(ed.panel.open).toHaveBeenCalledWith('CLAUDE.md', `${ROOT}/CLAUDE.md`, 'brief + block', { fresh: true });
    expect(world.filesEnv.projectsUi.files.get('p1:CLAUDE.md')).toMatchObject({ content: 'brief + block' });
    expect(world.log).toContainEqual(['renderPlanMeta', world.project]);
  });

  test('the brief as typed, and AGENTS.md, which the plan meta does not read', async () => {
    installApi({ saveProjectBrief: { ok: true } });
    const ed = target('CLAUDE.md');
    await world.tab.saveProjectEditorFile(ed, `${ROOT}/CLAUDE.md`, 'brief');
    expect(ed.panel.open).not.toHaveBeenCalled();
    expect(world.filesEnv.projectsUi.files.get('p1:CLAUDE.md')).toMatchObject({ content: 'brief' });
    const agents = target('AGENTS.md');
    world.log.length = 0;
    expect(await world.tab.saveProjectEditorFile(agents, `${ROOT}/AGENTS.md`, 'agents')).toEqual({ ok: true });
    expect(world.log).toEqual([]);
  });
});
