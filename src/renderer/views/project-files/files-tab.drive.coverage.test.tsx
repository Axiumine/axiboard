// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The stand-ins of the Files tab's golden driver (files-tab.drive.ts) on their own: the fake file system behind
// window.api, the fake viewer and editor tabs, the page's functions, the recorder and the driver's helpers. The
// goldens trust these, so what they answer is pinned here.
// Run: npx vitest run src/renderer/views/project-files/files-tab.drive.coverage.test.tsx
/// <reference types="node" />
import { must, invoke } from '../../../../testing/must';
import { setHtml } from '../../../../testing/test-dom';
import { describe, expect, test, vi } from 'vitest';
import { APP, FEATURE, NOW, ROOT, Recorder, SESSIONS, apiResults, fakeClasses, makeDriver, makeFs, makeProject, pageGlobals } from './files-tab.drive';
import type { Project, View } from './files-tab.drive';
import { partly, unchecked } from '../../../../testing/stand-in';
import { fieldsIn, isList } from '../../../common/unknown-values';
import { wireProjectPage } from '../../app/wire/project-page';
import { wireShell } from '../../app/wire/shell';
import { wireTerminal } from '../../app/wire/terminal';

wireProjectPage();
wireShell();
wireTerminal();

type Fn = (...args: unknown[]) => unknown;
/** The entries a listing or a Timeline answered. */
const entriesOf = (given: Record<string, unknown>): Record<string, unknown>[] => (isList(given.entries) ? given.entries.map(fieldsIn) : []);
const fsApi = () => {
  const model = makeFs();
  const results = apiResults(model);
  const call = async (name: string, ...args: unknown[]): Promise<Record<string, unknown>> => fieldsIn(await invoke(results, name, ...args));
  const names = async (root: string, rel: string): Promise<unknown[]> => entriesOf(await call('listProjectDirectory', root, rel)).map((e) => e.relativePath);
  return { model, call, names };
};

describe('the fake file system', () => {
  test('lists a folder, or says it cannot, and reads a file, a preview-less one or a missing one', async () => {
    const { call } = fsApi();
    expect((await call('listProjectDirectory', ROOT, '')).ok).toBe(true);
    expect(await call('listProjectDirectory', ROOT, 'nope')).toEqual({ ok: false, error: 'Cannot read nope' });
    expect(await call('listProjectDirectory', '/nowhere', '')).toEqual({ ok: false, error: 'Cannot read /nowhere' });
    expect(await call('readProjectFile', ROOT, 'README.md')).toEqual({ ok: true, content: '# Demo <shop>\n', filePath: `${ROOT}/README.md` });
    expect(await call('readProjectFile', ROOT, 'logo.png')).toMatchObject({ ok: false, code: 'PREVIEW_UNAVAILABLE' });
    expect(await call('readProjectFile', ROOT, 'missing.md')).toEqual({ ok: false, error: 'Cannot read missing.md' });
  });

  test('creates files and folders, nested ones with their parents, and refuses a name taken', async () => {
    const { call, names } = fsApi();
    expect(await call('createProjectFile', 'p1', 'new.md')).toEqual({ ok: true });
    expect(await names(ROOT, '')).toContain('new.md');
    expect(await call('readProjectFile', ROOT, 'new.md')).toMatchObject({ content: '# new.md\n' });
    expect(await call('createProjectEntry', ROOT, '', 'README.md', 'file')).toEqual({ ok: false, error: 'README.md already exists' });
    expect(await call('createProjectEntry', ROOT, 'docs/deep', 'x.md', 'file')).toMatchObject({ ok: true, relativePath: 'docs/deep/x.md', kind: 'file' });
    expect(await names(ROOT, 'docs')).toContain('docs/deep');
    expect(await call('createProjectEntry', ROOT, 'docs', 'sub', 'folder')).toMatchObject({ ok: true, relativePath: 'docs/sub' });
    expect(await names(ROOT, 'docs/sub')).toEqual([]);
    expect(await call('createProjectEntry', '/fresh', '', 'a.md', 'file')).toMatchObject({ ok: true });
    expect(await names('/fresh', '')).toEqual(['a.md']);
  });

  test('renames a file with its text, a folder as a folder, and refuses a name taken', async () => {
    const { call } = fsApi();
    expect(await call('manageProjectEntry', ROOT, 'README.md', 'reveal')).toEqual({ ok: true });
    expect(await call('manageProjectEntry', ROOT, 'README.md', 'open-folder')).toEqual({ ok: true });
    expect(await call('manageProjectEntry', ROOT, 'README.md', 'rename', 'CLAUDE.md')).toEqual({ ok: false, error: 'CLAUDE.md already exists' });
    expect(await call('manageProjectEntry', ROOT, 'README.md', 'rename', 'READ.md')).toMatchObject({ ok: true, newRelativePath: 'READ.md' });
    expect(await call('readProjectFile', ROOT, 'READ.md')).toMatchObject({ content: '# Demo <shop>\n' });
    expect(await call('manageProjectEntry', ROOT, 'docs', 'rename', 'documents')).toMatchObject({ ok: true, newRelativePath: 'documents' });
    const listed = entriesOf(await call('listProjectDirectory', ROOT, ''));
    expect(must(listed.find((e) => e.relativePath === 'documents')).type).toBe('directory');
    expect((await call('listProjectDirectory', ROOT, 'docs')).ok).toBe(false);
    expect((await call('listProjectDirectory', ROOT, 'documents')).entries).toEqual([]);
  });

  test('trashes an entry, refuses the socket and any other action', async () => {
    const { call, names } = fsApi();
    expect(await call('manageProjectEntry', ROOT, 'sock', 'trash')).toEqual({ ok: false, error: 'Cannot move sock to the Trash' });
    expect(await call('manageProjectEntry', ROOT, 'README.md', 'trash')).toMatchObject({ ok: true, action: 'trash' });
    expect(await names(ROOT, '')).not.toContain('README.md');
    expect(await call('manageProjectEntry', ROOT, 'CLAUDE.md', 'shred')).toEqual({ ok: false, error: 'Unknown action' });
  });

  test('trashes many, reporting the ones that failed, and ignores a folder or root it does not have', async () => {
    const { call, names } = fsApi();
    const result = await call('trashProjectEntries', ROOT, ['README.md', 'sock', 'ghost/file.md']);
    expect(result).toMatchObject({ ok: true, removed: ['README.md', 'ghost/file.md'], failed: [{ rel: 'sock', error: 'In use' }] });
    expect(await names(ROOT, '')).toContain('sock');
    expect((await call('trashProjectEntries', '/nowhere', ['x'])).removed).toEqual(['x']);
  });

  test('pastes a copy or a move, a folder as a folder, and refuses a name taken', async () => {
    const { call, names } = fsApi();
    expect(await call('pasteProjectEntry', ROOT, 'README.md', ROOT, '', 'copy')).toEqual({ ok: false, error: 'README.md already exists there' });
    expect(await call('pasteProjectEntry', ROOT, 'README.md', APP, 'lib', 'copy')).toMatchObject({ ok: true, action: 'copy', newRelativePath: 'lib/README.md' });
    expect(await names(ROOT, '')).toContain('README.md');
    expect(await call('pasteProjectEntry', ROOT, 'docs', APP, '', 'move')).toMatchObject({ ok: true, action: 'move', newRelativePath: 'docs' });
    expect(await names(ROOT, '')).not.toContain('docs');
    const into = entriesOf(await call('listProjectDirectory', APP, ''));
    expect(must(into.find((e) => e.relativePath === 'docs')).type).toBe('directory');
  });

  test('duplicates a file next to itself, with or without an extension', async () => {
    const { call, names } = fsApi();
    expect(await call('duplicateProjectEntry', ROOT, 'README.md')).toMatchObject({ newRelativePath: 'README copy.md' });
    expect(await call('duplicateProjectEntry', ROOT, 'sock')).toMatchObject({ newRelativePath: 'sock copy' });
    expect(await call('duplicateProjectEntry', ROOT, '.DS_Store')).toMatchObject({ newRelativePath: '.DS_Store copy' });
    expect(await names(ROOT, '')).toEqual(expect.arrayContaining(['README copy.md', 'sock copy', '.DS_Store copy']));
  });

  test('answers the Timeline calls, and lets a scenario override any answer', async () => {
    const model = makeFs();
    const results = apiResults(model, { getDraft: () => 'draft' });
    const timeline = async (rel: string) => fieldsIn(await invoke(results, 'getFileTimeline', ROOT, rel));
    expect(await timeline('docs')).toMatchObject({ repoRoot: '/code/app', uncommitted: false });
    expect(await timeline('docs/notes.md')).toMatchObject({ repoRoot: ROOT, uncommitted: true });
    expect(must(entriesOf(await timeline('x.md')).at(1)).oldPath).toBe('old.md');
    expect(invoke(results, 'getDraft')).toBe('draft');
  });
});

describe('the fake viewer and editor tabs', () => {
  test('the panel logs what the tab asks of it', async () => {
    const log: unknown[] = [];
    const { FakePanel } = fakeClasses(log);
    const host = document.createElement('div');
    const panel = new FakePanel(host, { b: 1, a: 2 });
    panel.open('t', '/p/a.md', 'text');
    panel.open('t', '/p/a.md', 'text', { line: 3 });
    await panel.relocate('t2', '/p/b.md');
    panel.goToLocation(4);
    panel.goToLocation(5, 6);
    expect(await panel.confirmLeave()).toBe(true);
    panel.destroy();
    panel.destroy({ keep: true });
    expect(host.textContent).toBe('side /p/a.md');
    expect(log).toEqual([
      ['panel:new', ['a', 'b']],
      ['panel:open', 't', '/p/a.md', 'text', null],
      ['panel:open', 't', '/p/a.md', 'text', { line: 3 }],
      ['panel:relocate', 't2', '/p/b.md'],
      ['panel:goTo', 4, null],
      ['panel:goTo', 5, 6],
      ['panel:confirmLeave', '/p/b.md'],
      ['panel:destroy', '/p/b.md', null],
      ['panel:destroy', null, { keep: true }],
    ]);
  });

  test('the tabs add, fill, activate, relocate and remove, and tell the last one used', async () => {
    const log: unknown[][] = [];
    const { FakeEditorTabs } = fakeClasses(log);
    const onActivate = vi.fn();
    const onRemove = vi.fn();
    const host = document.createElement('div');
    const tabs = new FakeEditorTabs(host, { storageKey: 'k', onActivate, onRemove });
    expect(tabs.lastUsed()).toBeNull();
    expect(tabs.find('/a')).toBeNull();
    const a = tabs.add('/a', { x: 1 });
    const b = tabs.add('/b', {});
    expect(tabs.find('/a')).toBe(a);
    tabs.fill(a, 'text', { missing: true });
    tabs.fill(b, 'text', 'plain');
    tabs.fill(b, 'text', {});
    tabs.activate(a);
    expect(host.textContent).toBe('editing /a');
    expect(onActivate).toHaveBeenCalledWith(a);
    await tabs.relocate(a, '/c', { y: 2 });
    expect(a).toMatchObject({ path: '/c', data: { x: 1, y: 2 } });
    expect(tabs.lastUsed()).toBe(b);
    tabs.remove(b);
    tabs.remove(a, { force: true });
    expect(tabs.active).toBeNull();
    expect(onRemove).toHaveBeenCalledTimes(2);
    tabs.mirror(['f']);
    expect(log.filter((entry) => entry[0] === 'tabs:fill')).toEqual([
      ['tabs:fill', '/a', 'text', true],
      ['tabs:fill', '/b', 'text', null],
      ['tabs:fill', '/b', 'text', null],
    ]);
    expect(log).toContainEqual(['tabs:remove', '/c', { force: true }]);
    expect(log).toContainEqual(['tabs:remove', '/b', null]);
    expect(log).toContainEqual(['tabs:mirror', ['f']]);
  });
});

/** The page's functions this file calls, as the driver defines them. */
interface Viewer {
  destroy(): void;
}
interface Globals {
  findTreeProject: Fn;
  pathBasename: Fn;
  harnessLabel: Fn;
  renderProjectGitGraphTab: Fn;
  selectedProject(): Project;
  fileIconHtml: Fn;
  openSession: Fn;
  canManageBrowserEntry: Fn;
  knIsAttached: Fn;
  filesSearchHeadHandlers(...args: unknown[]): Record<string, Fn>;
  renderFilesSearch: Fn;
  createUnifiedMergeViewer(...args: unknown[]): Viewer;
  createReadOnlyViewer(...args: unknown[]): Viewer;
  resolveDefaultSessionOptions: Fn;
  launchNewSession: Fn;
  gitGraphState(id: string): { rows: unknown[] };
  activePtyIds: Set<string>;
  PICONS: Record<string, Fn>;
  ICONS: Record<string, Fn>;
}

describe("the page's functions", () => {
  const globals = (opts: Parameters<typeof pageGlobals>[0] = {}) => {
    const log: unknown[] = [];
    return { log, g: unchecked<Globals>(pageGlobals(opts, log)) /* the stand-ins are a record by name */ };
  };

  test('look up the project, basenames and labels', () => {
    const project = makeProject(true, SESSIONS);
    const { g } = globals({ project, sessions: true });
    expect(g.findTreeProject(project.id)).toBe(project);
    expect(g.findTreeProject('other')).toBeNull();
    expect(g.pathBasename('/a/b/c.md')).toBe('c.md');
    expect(g.pathBasename('')).toBe('');
    expect(g.harnessLabel('codex')).toBe('Codex');
    expect(g.harnessLabel('mystery')).toBe('mystery');
    expect(g.renderProjectGitGraphTab()).toBeUndefined();
    expect(g.activePtyIds.size).toBe(3);
  });

  test('made without a project, they use the demo one; icons name their set and size', () => {
    const { g } = globals();
    expect(g.selectedProject().root).toBe(ROOT);
    expect(must(g.PICONS.folder)(12)).toBe('<i class="picon-folder-12"></i>');
    expect(must(g.ICONS.folder)()).toBe('<i class="icon-folder-"></i>');
    expect(g.fileIconHtml('a.md', { dir: true, open: true })).toContain('data-dir data-open');
    expect(g.fileIconHtml('a.md')).not.toContain('data-dir');
  });

  test('record their calls, showing a function as [fn] and a DOM node as {}', () => {
    const { g, log } = globals();
    g.openSession('s1', () => 1, document.createElement('div'), { a: 1 });
    expect(log).toEqual([['openSession', 's1', '[fn]', {}, { a: 1 }]]);
    expect(g.canManageBrowserEntry(ROOT, 'docs/busy.md')).toBe(false);
    expect(g.canManageBrowserEntry(ROOT, 'docs/a.md')).toBe(true);
    expect(g.canManageBrowserEntry(APP, 'docs/busy.md')).toBe(true);
    expect(g.knIsAttached({}, APP)).toBe(true);
    const handlers = g.filesSearchHeadHandlers({}, ROOT, document.body);
    must(handlers['search-clear'])();
    expect(log.at(-1)).toEqual(['search-clear']);
  });

  test('draw a search into an element and open viewers that destroy themselves', async () => {
    const { g, log } = globals();
    const el = document.createElement('div');
    g.renderFilesSearch({}, ROOT, el);
    expect(el.textContent).toBe(`search in ${ROOT}`);
    const host = document.createElement('div');
    const diff = g.createUnifiedMergeViewer(host, 'a', 'b', { filename: '/x.ts' });
    expect(host.querySelector('[data-kind="diff"]')).not.toBeNull();
    diff.destroy();
    const file = g.createReadOnlyViewer(host, 'text', '/y.ts');
    file.destroy();
    expect(log).toContainEqual(['viewer:destroy', '/x.ts']);
    expect(log).toContainEqual(['viewer:destroy', '/y.ts']);
    expect(await g.resolveDefaultSessionOptions({ k: 1 })).toEqual({ model: 'default' });
    expect(await g.launchNewSession({ k: 1 }, {})).toBe('new-1');
    expect(g.gitGraphState('p1').rows).toEqual([]);
  });
});

describe('the recorder and the driver', () => {
  const stub = (over: Partial<View> = {}): View => {
    const view = {
      document,
      dialogs: [{ type: 'alert', message: 'one' }],
      localStorage: { dump: () => ({ 'project-files:a': '1', 'editorTabs:b': '2', 'projectWindowFiles:c': '3', 'files.d': '4', other: '5' }) },
      fake: { take: () => [{ method: 'm', args: [] }], setResult: vi.fn(), emit: vi.fn() },
      html: (selector?: string) => `<html of ${selector}>`,
      click: vi.fn(() => Promise.resolve('clicked')),
      input: vi.fn(() => Promise.resolve('typed')),
      keydown: vi.fn(() => Promise.resolve('key')),
      dispatch: vi.fn(() => Promise.resolve('dispatched')),
      emit: vi.fn(() => Promise.resolve(2)),
      tick: vi.fn(() => Promise.resolve()),
      settle: vi.fn(() => Promise.resolve()),
      run: vi.fn((fn: (win: Record<string, unknown>) => unknown) => Promise.resolve(fn({ document, renderFilesTab: vi.fn(), answer: (...a: unknown[]) => a }))),
      close: vi.fn(),
      ...over,
    };
    return partly<View>(view);
  };

  test('a snapshot keeps the tab, the new dialogs and only the stored keys the tab owns', () => {
    const log: unknown[] = [['a call']];
    const recorder = new Recorder(stub(), log);
    const first = recorder.snap('one');
    expect(first).toMatchObject({ step: 'one', html: '<html of #project-viewer>', alerts: ['alert: one'], page: [['a call']] });
    expect(Object.keys(first.storage)).toEqual(['project-files:a', 'editorTabs:b', 'projectWindowFiles:c', 'files.d']);
    expect(recorder.snap('two').alerts).toEqual([]);
    expect(recorder.snaps).toHaveLength(2);
  });

  test('the driver passes each action to the page', async () => {
    const view = stub();
    const project = makeProject();
    const d = makeDriver(view, [], project);
    await d.click('.x');
    await d.key('.x', 'Enter', { shiftKey: true });
    await d.rightClick('.x');
    await d.type('.x', 'v');
    await d.confirmDialog();
    await d.cancelDialog();
    await d.closeMenu();
    expect(await d.call('answer', 1, 2)).toEqual([1, 2]);
    await d.tick(5);
    expect(await d.emit('evt', 1)).toBe(2);
    d.setResult('m', 1);
    expect(d.row('a/b.md')).toBe('#ws-files-list .ws-file-row[data-rel="a/b.md"]');
    expect(view.dispatch).toHaveBeenCalledWith('.x', 'contextmenu', { clientX: 30, clientY: 40 }, 'MouseEvent');
    expect(view.keydown).toHaveBeenLastCalledWith(document.body, 'Escape');
    d.snap('s');
    expect(d.rec.snaps).toHaveLength(1);
  });

  test('draw runs renderFilesTab into #ws-body and lets the page settle', async () => {
    const renderFilesTab = vi.fn();
    const body = document.createElement('div');
    const view = stub({ run: vi.fn((fn: (win: Record<string, unknown>) => unknown) => Promise.resolve(fn({ document: { getElementById: () => body }, renderFilesTab }))) });
    const project = makeProject();
    await makeDriver(view, [], project).draw();
    expect(renderFilesTab).toHaveBeenCalledWith(project, body);
    expect(view.settle).toHaveBeenCalledTimes(4);
  });

  test('a menu item is clicked by its label, and a missing one is named with the items there are', async () => {
    setHtml(document.body, '<div class="ctx-menu"><div class="ctx-item"><span class="ctx-label">Open</span></div><div class="ctx-item"><span class="ctx-label">Rename</span></div></div>');
    const view = stub();
    const d = makeDriver(view, [], makeProject());
    await d.menuItem('Rename');
    expect(must(vi.mocked(view.click).mock.calls.at(-1))[0]).toBe(document.querySelectorAll('.ctx-item')[1]);
    await expect(d.menuItem('Delete')).rejects.toThrow('no menu item Delete: Open | Rename');
    document.body.replaceChildren();
  });

  test("the constants are the demo project's", () => {
    expect([ROOT, APP, FEATURE]).toEqual(['/work/demo', '/code/app', '/code/app.worktrees/feature']);
    expect(NOW).toBe(Date.UTC(2026, 0, 1, 15, 30));
    expect(makeProject(false).folders).toEqual([]);
  });
});
