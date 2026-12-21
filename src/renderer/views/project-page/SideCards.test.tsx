// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Overview's side column: the Plan card (progress and the next phase), the Todos card (tick, edit, start, add),
// Recent Files, the attached folders, and the files added to the project (drop, add, open).
import { act, fireEvent, render, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, test, vi } from 'vitest';

interface Todo { line: number; text: string; done: boolean }
const h = vi.hoisted(() => ({
  plan: { phases: [] as unknown[], done: 0, next: null as null | { title: string } },
  todos: [] as Todo[],
  archive: { phases: 0, phasesDone: 0, todos: 0, todosDone: 0 },
  ids: new Map<number, string>(),
  data: null as null | { store: string },
  selected: { id: 'p1' },
  toggle: vi.fn<(...args: unknown[]) => Promise<boolean>>(() => Promise.resolve(true)),
  append: vi.fn<(...args: unknown[]) => Promise<boolean>>(() => Promise.resolve(true)),
  renderSide: vi.fn<(...args: unknown[]) => void>(),
  loadFiles: vi.fn(() => Promise.resolve()),
  loadRecent: vi.fn(() => Promise.resolve()),
  startMenu: vi.fn(),
  editInline: vi.fn<(...args: [project: unknown, kind: string, entry: { id?: string; text: string }, span: unknown, afterSave: () => unknown]) => void>(),
  openFile: vi.fn(),
  showTab: vi.fn<(...args: unknown[]) => void>(),
  renderOverview: vi.fn<(...args: unknown[]) => void>(),
  setTab: vi.fn<(...args: unknown[]) => void>(),
  detach: vi.fn(),
  attach: vi.fn(),
  stateDot: vi.fn((_state: string, extra: string) => `<span class="dot ${extra}"></span>`),
  alert: vi.fn<(message: unknown) => void>(),
  clearCache: vi.fn<() => void>(),
}));

vi.mock('./tabs-calls', () => ({
  own: {
    fileContent: () => null,
    planState: () => ({ data: h.data }),
    toggleFileLine: h.toggle,
    appendTodo: h.append,
    renderSideCards: h.renderSide,
    loadProjectFiles: h.loadFiles,
    loadRecentFiles: h.loadRecent,
    showStartItemMenu: h.startMenu,
    editItemInline: h.editInline,
    openProjectFileInEditor: h.openFile,
    todoPrompt: (_data: unknown, todo: { text: string }) => `todo:${todo.text}`,
  },
}));
vi.mock('./tabs-page', () => ({
  more: { parsePlan: () => h.plan, parseTodos: () => h.todos, filesState: () => ({ cache: { clear: h.clearCache } }) },
  lexical: { filesListTtlMs: () => 0 },
}));
vi.mock('./shell-calls', () => ({ own: { showProjectTab: h.showTab, renderOverview: h.renderOverview, folderModeText: (_project: unknown, folder: { path: string }) => `mode of ${folder.path}` } }));
vi.mock('./shell-page', () => ({
  call: { stateDot: h.stateDot, selectedProject: () => h.selected, setProjectTab: h.setTab, detachFolderFlow: h.detach, attachFolderAsk: h.attach },
}));
vi.mock('./project-files', () => ({
  archivedCounts: () => h.archive,
  planEntryId: (_project: unknown, _name: string, line: number) => h.ids.get(line) ?? null,
}));
vi.mock('../projects/helpers', () => ({ pathBasename: (path: string) => path.split('/').pop() ?? '' }));
vi.mock('../../ui/overlay-target', () => ({ alertOnTarget: h.alert, confirmOnTarget: () => true }));

import { SideCards } from './SideCards';
import { recentFilesByProject } from './recent-files';
import type { RecentFile } from './recent-files';
import type { ShellFolder, ShellProject } from './shell-state';
import { partly } from '../../../../testing/stand-in';
import { instance, must } from '../../../../testing/must';
import type { WindowApi } from '../../../common/ipc/types';

const flush = () => act(async () => { await Promise.resolve(); await Promise.resolve(); });
const folderAt = (path: string, mode = 'direct'): ShellFolder => ({ path, mode });
let project: ShellProject;
let side: HTMLElement;

function drawCards(): HTMLElement {
  return render(<SideCards project={project} side={side} />).container;
}
function pick(root: ParentNode, selector: string, nth = 0): HTMLElement {
  const found = Array.from(root.querySelectorAll<HTMLElement>(selector)).at(nth);
  if (!found) throw new Error(`Nothing matches ${selector}`);
  return found;
}
const textOf = (root: ParentNode, selector: string, nth = 0): string | null => pick(root, selector, nth).textContent;
const todo = (line: number, text: string, done = false): Todo => ({ line, text, done });

beforeEach(() => {
  for (const mock of [h.toggle, h.append, h.renderSide, h.loadFiles, h.loadRecent, h.startMenu, h.editInline, h.openFile, h.showTab, h.renderOverview, h.setTab, h.detach, h.attach, h.stateDot, h.alert, h.clearCache]) mock.mockClear();
  h.toggle.mockResolvedValue(true);
  h.append.mockResolvedValue(true);
  h.plan = { phases: [], done: 0, next: null };
  h.todos = [];
  h.archive = { phases: 0, phasesDone: 0, todos: 0, todosDone: 0 };
  h.ids.clear();
  h.data = null;
  h.selected = { id: 'p1' };
  recentFilesByProject.clear();
  project = partly<ShellProject>({ id: 'p1', name: 'Alpha', root: '/demo/alpha', folders: [], addedFiles: [] });
  side = document.createElement('div');
});

describe('the Plan card', () => {
  test('a project with no plan says so, and Open goes to the Plan tab', () => {
    const root = drawCards();
    expect([textOf(root, '.ws-card-meta'), pick(root, '.ws-card-text').textContent]).toEqual(['', expect.stringContaining('No plan yet') as string]);
    fireEvent.click(pick(root, '#ws-plan-open'));
    expect(h.showTab).toHaveBeenCalledWith(project, 'plan');
  });

  test('the archive counts with the plan, and the next phase is named', () => {
    h.plan = { phases: [{}, {}], done: 1, next: { title: 'Ship it' } };
    h.archive = { phases: 1, phasesDone: 1, todos: 0, todosDone: 0 };
    const root = drawCards();
    expect(textOf(root, '.ws-card-meta')).toBe('2 of 3 phases');
    expect(pick(root, '.ws-progress-fill').style.width).toBe('67%');
    expect(textOf(root, '.ws-card-strong')).toBe('Next: Ship it');
    expect(h.stateDot).toHaveBeenCalledWith('', 'proj-dot--next');
  });

  test('without a next phase it says whether every phase is done', () => {
    h.plan = { phases: [{}], done: 1, next: null };
    expect(textOf(drawCards(), '.ws-card-strong')).toBe('Every phase is done');
    document.body.replaceChildren();
    h.plan = { phases: [{}, {}], done: 1, next: null };
    expect(textOf(drawCards(), '.ws-card-strong')).toBe('No active phase');
    expect(h.stateDot).toHaveBeenCalledWith('', 'proj-dot--done');
  });
});

describe('the Todos card', () => {
  test('the open todos are listed, with what is open and done in its head; Nothing open when none is', () => {
    h.todos = [todo(1, 'call'), todo(2, 'write', true)];
    h.archive = { ...h.archive, todos: 2 };
    const root = drawCards();
    expect(textOf(root, '#ws-todos .ws-todo-text')).toBe('call');
    expect(textOf(root, '.ws-card-meta', 1)).toBe('1 open · 3 done');
    document.body.replaceChildren();
    h.todos = [];
    h.archive = { ...h.archive, todos: 0 };
    const empty = drawCards();
    expect([textOf(empty, '.ws-card-meta', 1), textOf(empty, '#ws-todos')]).toEqual(['', 'Nothing open. Any session can add a todo.']);
  });

  test('only eight show, and the others are a click away', () => {
    h.todos = Array.from({ length: 11 }, (_, n) => todo(n + 1, `todo ${n + 1}`));
    const root = drawCards();
    expect(root.querySelectorAll('#ws-todos .ws-todo')).toHaveLength(8);
    fireEvent.click(pick(root, '#ws-todo-more'));
    expect([textOf(root, '#ws-todo-more'), h.showTab.mock.calls]).toEqual(['+ 3 more', [[project, 'todos']]]);
  });

  test('a tick goes through the page, and the cards are drawn again; a refused one frees the box', async () => {
    h.todos = [todo(4, 'call')];
    const root = drawCards();
    const box = instance(pick(root, '#ws-todos input'), HTMLInputElement);
    fireEvent.click(box);
    await flush();
    expect([h.toggle.mock.calls, h.renderSide.mock.calls]).toEqual([[[project, 'todos.md', 4, true]], [[project, side]]]);
    h.toggle.mockResolvedValue(false);
    fireEvent.click(box);
    await flush();
    expect([h.renderSide.mock.calls.length, box.disabled]).toEqual([1, false]);
  });

  test('a plan that is only read cannot be ticked, edited or added to', () => {
    h.todos = [todo(4, 'call')];
    h.data = { store: 'files' };
    const root = drawCards();
    expect([(instance(pick(root, '#ws-todos input'), HTMLInputElement)).disabled, root.querySelector('#ws-todo-add'), pick(root, '#ws-todos .ws-todo-text').getAttribute('title')]).toEqual([true, null, null]);
  });

  test('Start opens the menu of CLIs with the todo as the first prompt, and a double-click edits it', async () => {
    h.todos = [todo(4, 'call')];
    h.ids.set(4, 't4');
    const root = drawCards();
    const start = pick(root, '.ws-item-start');
    fireEvent.click(start);
    expect(h.startMenu).toHaveBeenCalledWith(project, 'todos', 'call', 'todo:call', start);
    fireEvent.doubleClick(pick(root, '#ws-todos .ws-todo-text'));
    const [, kind, entry, , afterSave] = must(h.editInline.mock.calls[0]);
    expect([kind, entry.id, entry.text]).toEqual(['todos', 't4', 'call']);
    await afterSave();
    expect(h.loadFiles).toHaveBeenCalledWith(project, { force: true });
  });

  test('Add opens a field: Enter appends the todo, Escape takes the field away', async () => {
    const root = drawCards();
    fireEvent.click(pick(root, '#ws-todo-add'));
    const field = instance(pick(root, '.ws-todo-input'), HTMLInputElement);
    field.value = 'phone Sam';
    fireEvent.keyDown(field, { key: 'Enter' });
    await flush();
    expect([h.append.mock.calls, h.renderSide.mock.calls]).toEqual([[[project, 'phone Sam']], [[project, side]]]);
    h.append.mockResolvedValue(false);
    fireEvent.keyDown(pick(root, '.ws-todo-input'), { key: 'Enter' });
    field.value = 'again';
    fireEvent.keyDown(field, { key: 'Enter' });
    await flush();
    expect(h.renderSide.mock.calls).toHaveLength(1);
    fireEvent.keyDown(pick(root, '.ws-todo-input'), { key: 'Escape' });
    expect(root.querySelector('.ws-todo-input')).toBeNull();
  });
});

describe('Recent Files', () => {
  const FILE = { relativePath: 'notes/a.md', name: 'a.md', added: Date.UTC(2026, 0, 2) };
  const entry = (more: Partial<{ files: RecentFile[] | null; error: string | null }>): void => {
    recentFilesByProject.set('p1', { at: 0, files: [], error: null, ...more });
  };

  test('says what it is doing: looking, a failure, or nothing yet', () => {
    expect(textOf(drawCards(), '#ws-recent-files')).toBe('Looking for files…');
    document.body.replaceChildren();
    entry({ files: null });
    expect(textOf(drawCards(), '#ws-recent-files')).toBe('Looking for files…');
    document.body.replaceChildren();
    entry({ error: 'No access' });
    expect(textOf(drawCards(), '#ws-recent-files')).toBe('No access');
    document.body.replaceChildren();
    entry({});
    expect(textOf(drawCards(), '#ws-recent-files')).toContain('Nothing yet besides the brief');
  });

  test('lists the files with their folder, opens one in the editor, and All files goes to the Files tab', () => {
    entry({ files: [FILE, { relativePath: 'b.md', name: 'b.md', added: Date.UTC(2026, 0, 3) }] });
    const root = drawCards();
    expect([textOf(root, '.ws-recent-file-name', 0), textOf(root, '.ws-recent-file-dir')]).toEqual(['a.md', 'notes']);
    expect(root.querySelectorAll('.ws-recent-file-dir')).toHaveLength(1);
    fireEvent.click(pick(root, '.ws-recent-file', 1));
    expect(h.openFile).toHaveBeenCalledWith(project, 'b.md');
    fireEvent.click(pick(root, '#ws-recent-files-all'));
    expect([h.setTab.mock.calls, h.renderOverview.mock.calls.length]).toEqual([[[project, 'files']], 1]);
  });

  test('the listing that arrives draws the card again, unless the user went to another project', async () => {
    h.loadRecent.mockImplementation(() => { entry({ files: [FILE] }); return Promise.resolve(); });
    const root = drawCards();
    await flush();
    expect(textOf(root, '.ws-recent-file-name')).toBe('a.md');
    recentFilesByProject.clear();
    h.selected = { id: 'p2' };
    const other = render(<SideCards project={project} side={side} />).container;
    await flush();
    expect(textOf(other, '#ws-recent-files')).toBe('Looking for files…');
    h.loadRecent.mockImplementation(() => Promise.resolve());
  });
});

describe('the attached folders', () => {
  test('with none, the card says sessions run in the project folder; Attach asks for one', () => {
    const root = drawCards();
    expect(textOf(root, '.ws-card:nth-child(4) .ws-card-text')).toContain('No folders attached');
    fireEvent.click(pick(root, '#ws-folders-add'));
    expect(h.attach).toHaveBeenCalledWith(project);
  });

  test('each folder shows its name, how it is attached and a way to detach it', () => {
    const docs = folderAt('/demo/docs');
    const wt = folderAt('/demo/alpha-worktrees/fix', 'worktree');
    project.folders = [docs, wt];
    const root = drawCards();
    expect([textOf(root, '.ws-frow-name', 0), textOf(root, '.ws-frow-detail', 1)]).toEqual(['docs', 'mode of /demo/alpha-worktrees/fix']);
    expect(pick(root, '.ws-frow-icon.is-worktree')).not.toBeNull();
    expect(pick(root, '.ws-frow-x').getAttribute('aria-label')).toBe('Detach docs');
    fireEvent.click(pick(root, '.ws-frow-x', 1));
    expect(h.detach).toHaveBeenCalledWith(project, wt);
  });

  test('a folder that is no longer in the project is not detached', () => {
    project.folders = [folderAt('/demo/docs')];
    const root = drawCards();
    delete project.folders;
    fireEvent.click(pick(root, '.ws-frow-x'));
    expect(h.detach).not.toHaveBeenCalled();
  });

  test('a project that has no folders list shows none', () => {
    delete project.folders;
    expect(textOf(drawCards(), '.ws-card:nth-child(4) .ws-card-text')).toContain('No folders attached');
  });
});

describe('the Added Files card', () => {
  const dropOf = (names: string[]) => ({ dataTransfer: { files: names.map(name => new File(['x'], name)), dropEffect: '' } });
  let api: Pick<WindowApi, 'getPathForFile' | 'addProjectFiles' | 'openPath'>;
  beforeEach(() => {
    api = {
      getPathForFile: (file: unknown) => {
        if (!(file instanceof File)) throw new Error('not a File');
        const { name } = file;
        if (name === 'bad') throw new Error('no path');
        return name === 'gone' ? '' : `/tmp/${name}`;
      },
      addProjectFiles: () => Promise.resolve({ ok: true, files: [{ name: 'a.txt', relativePath: 'added-files/a.txt' }], dirPath: '/demo/alpha/added-files' }),
      openPath: () => Promise.resolve({}),
    };
    window.api = partly<typeof window.api>(api);
  });

  test('a project with no added files has the drop target only', () => {
    delete project.addedFiles;
    const root = drawCards();
    expect([textOf(root, '.ws-added-files-card .ws-card-meta'), root.querySelector('#ws-added-files-open'), root.querySelector('.ws-added-list'), textOf(root, '.ws-added-drop-label')]).toEqual(['', null, null, 'Drop files here']);
  });

  test('the files are listed and counted, and Open shows the folder or tells the user what went wrong', async () => {
    project.addedFiles = [{ name: 'a.txt', relativePath: 'added-files/a.txt' }, { name: 'b.txt', relativePath: 'added-files/b.txt' }];
    project.addedFilesPath = '/demo/alpha/added-files';
    const opened: unknown[] = [];
    api.openPath = (path: unknown) => { opened.push(path); return Promise.resolve(opened.length > 1 ? { error: 'Not there' } : {}); };
    const root = drawCards();
    expect([textOf(root, '.ws-added-files-card .ws-card-meta'), textOf(root, '.ws-added-file-name', 1)]).toEqual(['2 files', 'b.txt']);
    fireEvent.click(pick(root, '#ws-added-files-open'));
    await flush();
    fireEvent.click(pick(root, '#ws-added-files-open'));
    await flush();
    expect([opened, h.alert.mock.calls]).toEqual([['/demo/alpha/added-files', '/demo/alpha/added-files'], [['Not there']]]);
    project.addedFiles = [{ name: 'one', relativePath: 'one' }];
    expect(textOf(drawCards(), '.ws-added-files-card .ws-card-meta')).toBe('1 file');
  });

  test('a drag over the target marks it, and leaving it (through its children too) takes the mark away', () => {
    const drop = pick(drawCards(), '#ws-added-files-drop');
    fireEvent.dragEnter(drop);
    fireEvent.dragEnter(drop);
    expect(drop.className).toContain('is-over');
    const over = { dataTransfer: { dropEffect: '' } };
    fireEvent.dragOver(drop, over);
    expect(over.dataTransfer.dropEffect).toBe('copy');
    fireEvent.dragLeave(drop);
    expect(drop.className).toContain('is-over');
    fireEvent.dragLeave(drop);
    fireEvent.dragLeave(drop);
    expect(drop.className).not.toContain('is-over');
  });

  test('a drop with no file that has a path does nothing', async () => {
    const drop = pick(drawCards(), '#ws-added-files-drop');
    fireEvent.drop(drop, dropOf([]));
    fireEvent.drop(drop, { dataTransfer: {} });
    fireEvent.drop(drop, dropOf(['bad', 'gone']));
    await flush();
    expect([h.renderSide.mock.calls.length, h.alert.mock.calls.length, drop.className]).toEqual([0, 0, 'ws-added-drop']);
  });

  test('a drop copies the files in, keeps the folder and the list, and draws the cards again', async () => {
    const adds: unknown[] = [];
    api.addProjectFiles = (id: unknown, paths: unknown) => { adds.push([id, paths]); return Promise.resolve({ ok: true, files: [{ name: 'a.txt', relativePath: 'added-files/a.txt' }], dirPath: '/demo/alpha/added-files', errors: ['b.txt: too big'] }); };
    const root = drawCards();
    const drop = pick(root, '#ws-added-files-drop');
    fireEvent.drop(drop, dropOf(['a.txt', 'bad', 'b.txt']));
    expect([textOf(drop, '.ws-added-drop-label'), drop.className]).toEqual(['Adding 2 files…', 'ws-added-drop is-busy']);
    await flush();
    expect(adds).toEqual([['p1', ['/tmp/a.txt', '/tmp/b.txt']]]);
    expect([project.addedFiles, project.addedFilesPath, h.clearCache.mock.calls.length, h.renderSide.mock.calls]).toEqual([[{ name: 'a.txt', relativePath: 'added-files/a.txt' }], '/demo/alpha/added-files', 1, [[project, side]]]);
    expect(h.alert).toHaveBeenCalledWith('Some items could not be added:\n\nb.txt: too big');
  });

  test('a drop with one file and a result without a list or errors keeps what was there', async () => {
    api.addProjectFiles = () => Promise.resolve({ ok: true });
    project.addedFilesPath = '/demo/alpha/kept';
    const drop = pick(drawCards(), '#ws-added-files-drop');
    fireEvent.drop(drop, dropOf(['a.txt']));
    expect(textOf(drop, '.ws-added-drop-label')).toBe('Adding 1 file…');
    await flush();
    expect([project.addedFiles, project.addedFilesPath, h.alert.mock.calls.length]).toEqual([[], '/demo/alpha/kept', 0]);
  });

  test('a copy that fails, with a message or without, tells the user and frees the target', async () => {
    const root = drawCards();
    const drop = pick(root, '#ws-added-files-drop');
    api.addProjectFiles = () => Promise.resolve({ ok: false, error: 'Disk full' });
    fireEvent.drop(drop, dropOf(['a.txt']));
    await flush();
    api.addProjectFiles = () => Promise.resolve(undefined);
    fireEvent.drop(drop, dropOf(['a.txt']));
    await flush();
    api.addProjectFiles = () => Promise.reject(new Error('Offline'));
    fireEvent.drop(drop, dropOf(['a.txt']));
    await flush();
    expect(h.alert.mock.calls).toEqual([['Disk full'], ['Could not add the files.'], ['Offline']]);
    expect([textOf(drop, '.ws-added-drop-label'), drop.className, h.renderSide.mock.calls.length]).toEqual(['Drop files here', 'ws-added-drop', 0]);
  });
});

describe('the factory mark of a side todo', () => {
  test('a todo with an id has one, keyed todo:<id>; one without has none', async () => {
    window.api = partly<typeof window.api>({
      getFactoryState: vi.fn().mockResolvedValue({ settings: { enabled: true }, marks: [], jobs: [] }),
      onFactoryChanged: vi.fn(),
    });
    h.todos = [todo(1, 'call'), todo(2, 'write')];
    h.ids.set(1, 't1');
    const root = drawCards();
    await waitFor(() => expect(Array.from(root.querySelectorAll('.fx-mark')).map(mark => mark.getAttribute('data-factory-key'))).toEqual(['todo:t1']));
    Reflect.deleteProperty(window, 'api');
  });
});
