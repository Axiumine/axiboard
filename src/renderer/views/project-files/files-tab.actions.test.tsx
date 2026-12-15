// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The project Files tab's actions on an entry: what main's answer does (rename, trash, create, paste, duplicate), Compare, Open
// With, adding a file to a chat or a new chat, and the context menu a row or the empty tree gets.
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

interface MenuRow { label?: string; head?: string; disabled?: boolean; hint?: string; submenu?: MenuRow[] | null; onClick?: () => unknown }
const h = vi.hoisted((): { alerts: unknown[]; prompts: Array<string | null>; menus: unknown[] } => ({ alerts: [], prompts: [], menus: [] }));

vi.mock('../../ui/overlay-target', async (original) => ({ ...(await original<typeof import('../../ui/overlay-target')>()), alertOnTarget: (message: unknown) => { h.alerts.push(message); } }));
vi.mock('../../ui/prompt-dialog', () => ({ showPromptDialog: () => Promise.resolve(h.prompts.shift() ?? null) }));

import { must, setHtml } from '../../../../testing/dom-query';
import { APP, ROOT, installApi, loadTab } from '../../../../testing/files-tab-coverage-world';
import type { TabWorld } from '../../../../testing/files-tab-coverage-world';
import { app } from '../../app/shell/state';

interface Entry { name: string; relativePath: string; type: string; viewable?: boolean }
const FILE: Entry = { name: 'a.md', relativePath: 'docs/a.md', type: 'file', viewable: true };
const DIR: Entry = { name: 'docs', relativePath: 'docs', type: 'directory' };
const result = (action: string, rel: string, to?: string, more: Record<string, unknown> = {}): Record<string, unknown> => ({
  ok: true, action, projectPath: ROOT, relativePath: rel, filePath: `${ROOT}/${rel}`,
  ...(to ? { newProjectPath: ROOT, newRelativePath: to, newFilePath: `${ROOT}/${to}` } : {}), ...more,
});

let world: TabWorld;
beforeEach(async () => {
  h.alerts = [];
  h.prompts = [];
  Object.assign(app, { cachedProjectTreeAll: null });
  world = await loadTab();
  setHtml(world.viewer, '<div class="ws-editor-area"><div id="ws-editor"></div></div><div id="ws-files-list"></div>');
});
afterEach(() => { vi.useRealTimers(); });

const labels = (rows: MenuRow[]): Array<string | undefined> => rows.map(row => row.label ?? row.head);
const rowOf = (rows: MenuRow[], label: string): MenuRow => must(rows.find(row => row.label === label));
const menu = (entry: Entry | null, root = ROOT): MenuRow[] => world.tab.explorerMenuItems(world.project, root, entry);

describe('explorerResult', () => {
  test('a refusal is shown, with a reason of its own or the fallback; a cancel changes nothing', async () => {
    expect(await world.tab.explorerResult(world.project, { ok: false, error: 'Denied' }, 'Fallback')).toBeNull();
    expect(await world.tab.explorerResult(world.project, null, 'Fallback')).toBeNull();
    expect(await world.tab.explorerResult(world.project, { ok: true, cancelled: true }, 'Fallback')).toBeNull();
    expect(h.alerts).toEqual(['Denied', 'Fallback']);
  });

  test('a rename, a trash or a move is told to the session file browser too; a copy is not', async () => {
    const answer = result('rename', 'docs/a.md', 'docs/b.md');
    expect(await world.tab.explorerResult(world.project, answer, 'x')).toBe(answer);
    expect(world.log).toContainEqual(['applyBrowserFileAction', answer]);
    world.log.length = 0;
    const copy = result('copy', 'docs/a.md', 'docs/b.md');
    await world.tab.explorerResult(world.project, copy, 'x');
    expect(world.log.filter(entry => (entry as unknown[])[0] === 'applyBrowserFileAction')).toEqual([]);
  });
});

describe('explorerManage', () => {
  test('a rename or a trash of what an open diff holds is refused', async () => {
    const api = installApi({ manageProjectEntry: result('trash', 'docs/a.md') });
    world.globals.canManageBrowserEntry = () => false;
    await world.tab.explorerManage(world.project, ROOT, FILE, 'rename');
    await world.tab.explorerManage(world.project, ROOT, FILE, 'trash');
    expect(h.alerts).toEqual(['Resolve or close the open diff for this item before changing it.', 'Resolve or close the open diff for this item before changing it.']);
    expect(api.manageProjectEntry).not.toHaveBeenCalled();
  });

  test('a rename asks for the new name, and nothing is done for none or the same one', async () => {
    const api = installApi({ manageProjectEntry: result('rename', 'docs/a.md', 'docs/b.md') });
    h.prompts.push(null);
    await world.tab.explorerManage(world.project, ROOT, FILE, 'rename');
    h.prompts.push('a.md');
    await world.tab.explorerManage(world.project, ROOT, FILE, 'rename');
    expect(api.manageProjectEntry).not.toHaveBeenCalled();
    h.prompts.push('b.md');
    await world.tab.explorerManage(world.project, ROOT, FILE, 'rename');
    expect(api.manageProjectEntry).toHaveBeenCalledWith(ROOT, 'docs/a.md', 'rename', 'b.md');
  });

  test('reveal and open-folder only say when they fail; any other action goes through the result', async () => {
    const api = installApi({ manageProjectEntry: { ok: false, error: 'No file manager' } });
    await world.tab.explorerManage(world.project, ROOT, FILE, 'reveal');
    api.manageProjectEntry.mockResolvedValue({ ok: false });
    await world.tab.explorerManage(world.project, ROOT, FILE, 'open-folder');
    api.manageProjectEntry.mockResolvedValue({ ok: true });
    await world.tab.explorerManage(world.project, ROOT, FILE, 'reveal');
    api.manageProjectEntry.mockImplementation(() => { throw new Error('Offline'); });
    await world.tab.explorerManage(world.project, ROOT, FILE, 'trash');
    expect(h.alerts).toEqual(['No file manager', 'Could not show the item.', 'Offline']);
  });
});

describe('explorerNewEntry', () => {
  test('a name asked for; none, or main refusing, makes nothing', async () => {
    const api = installApi({ createProjectEntry: { ok: false, error: 'Exists' } });
    await world.tab.explorerNewEntry(world.project, ROOT, '', 'file');
    h.prompts.push('x.md');
    await world.tab.explorerNewEntry(world.project, ROOT, 'docs', 'file');
    api.createProjectEntry.mockImplementation(() => { throw new Error('Offline'); });
    h.prompts.push('y.md');
    await world.tab.explorerNewEntry(world.project, ROOT, '', 'folder');
    expect(h.alerts).toEqual(['Exists', 'Offline']);
    expect(api.createProjectEntry).toHaveBeenCalledWith(ROOT, 'docs', 'x.md', 'file');
  });

  test('a new file opens the folders on the way and the file in the editor; a new folder opens itself', async () => {
    const api = installApi({
      createProjectEntry: (_root: string, folder: string, name: string, kind: string) => result('create', `${folder}/${name}`, undefined, { relativePath: `${folder}/${name}`, kind }),
      readProjectFile: { ok: true, content: '' },
      listProjectDirectory: { ok: true, entries: [] },
    });
    h.prompts.push('n.md');
    await world.tab.explorerNewEntry(world.project, ROOT, 'docs/deep', 'file');
    const state = world.tab.filesState(world.project, ROOT);
    expect([...state.expanded]).toEqual(['docs', 'docs/deep']);
    expect(state.selected).toBe('docs/deep/n.md');
    expect(api.readProjectFile).toHaveBeenCalledWith(ROOT, 'docs/deep/n.md');
    h.prompts.push('sub');
    await world.tab.explorerNewEntry(world.project, ROOT, 'docs', 'folder');
    expect(state.expanded.has('docs/sub')).toBe(true);
    expect(api.readProjectFile).toHaveBeenCalledTimes(1);
  });

  test('the place named in the prompt is the folder, or the folder of the root', async () => {
    installApi({ createProjectEntry: { ok: false } });
    h.prompts.push(null);
    await world.tab.explorerNewEntry(world.project, ROOT, 'docs', 'file');
    expect(world.log).toEqual([]);
  });
});

describe('cut, copy, paste, duplicate', () => {
  test('copy and cut keep the entry; pasting into a folder, or beside a file, or on the root, asks main with the right folder', async () => {
    const api = installApi({ pasteProjectEntry: result('copy', 'docs/a.md', 'docs/c.md'), listProjectDirectory: { ok: true, entries: [] } });
    await world.tab.explorerPaste(world.project, ROOT, DIR);
    expect(api.pasteProjectEntry).not.toHaveBeenCalled();
    world.tab.explorerClip(world.project, ROOT, FILE, 'copy');
    expect(world.tab.getFilesClipboard()).toEqual({ mode: 'copy', root: ROOT, rel: 'docs/a.md', name: 'a.md', isDir: false });
    await world.tab.explorerPaste(world.project, ROOT, DIR);
    expect(api.pasteProjectEntry).toHaveBeenLastCalledWith(ROOT, 'docs/a.md', ROOT, 'docs', 'copy');
    await world.tab.explorerPaste(world.project, ROOT, FILE);
    expect(api.pasteProjectEntry).toHaveBeenLastCalledWith(ROOT, 'docs/a.md', ROOT, 'docs', 'copy');
    await world.tab.explorerPaste(world.project, ROOT, null);
    expect(api.pasteProjectEntry).toHaveBeenLastCalledWith(ROOT, 'docs/a.md', ROOT, '', 'copy');
    expect(world.tab.getFilesClipboard()).not.toBeNull();
    expect(world.tab.filesState(world.project, ROOT).expanded.has('docs')).toBe(true);
  });

  test('a cut is a move, and the clipboard is empty after it; a failed paste is shown and nothing opens', async () => {
    const api = installApi({ pasteProjectEntry: result('move', 'docs/a.md', 'c.md'), listProjectDirectory: { ok: true, entries: [] } });
    world.tab.explorerClip(world.project, ROOT, FILE, 'cut');
    await world.tab.explorerPaste(world.project, ROOT, null);
    expect(api.pasteProjectEntry).toHaveBeenCalledWith(ROOT, 'docs/a.md', ROOT, '', 'move');
    expect(world.tab.getFilesClipboard()).toBeNull();
    world.tab.explorerClip(world.project, ROOT, DIR, 'copy');
    expect(world.tab.getFilesClipboard()?.isDir).toBe(true);
    api.pasteProjectEntry.mockImplementation(() => { throw new Error('Offline'); });
    await world.tab.explorerPaste(world.project, ROOT, DIR);
    expect(h.alerts).toEqual(['Offline']);
    expect(world.tab.filesState(world.project, ROOT).expanded.has('docs')).toBe(false);
  });

  test('a duplicate is asked of main; a failure is shown', async () => {
    const api = installApi({ duplicateProjectEntry: result('duplicate', 'docs/a.md', 'docs/a copy.md') });
    await world.tab.explorerDuplicate(world.project, ROOT, FILE);
    expect(api.duplicateProjectEntry).toHaveBeenCalledWith(ROOT, 'docs/a.md');
    api.duplicateProjectEntry.mockImplementation(() => { throw new Error('Offline'); });
    await world.tab.explorerDuplicate(world.project, ROOT, FILE);
    api.duplicateProjectEntry.mockResolvedValue({ ok: false });
    await world.tab.explorerDuplicate(world.project, ROOT, FILE);
    expect(h.alerts).toEqual(['Offline', 'Could not duplicate the item.']);
  });
});

describe('compareProjectFiles', () => {
  const left = { root: ROOT, rel: 'a.md', name: 'a.md' };
  const right = { root: APP, rel: 'b.md', name: 'b.md' };

  test('two text files are compared in the editor area', async () => {
    installApi({ readProjectFile: (_root: string, rel: string) => Promise.resolve({ ok: true, content: rel === 'a.md' ? 'one' : 'two' }) });
    await world.tab.compareProjectFiles(world.project, left, right);
    expect(world.log).toContainEqual(['createUnifiedMergeViewer', 'b.md', 'one', 'two', { readOnly: true }]);
    expect(must(world.viewer.querySelector('.ws-diff-view')).textContent).toContain('a.md ↔ b.md');
  });

  test('a file that cannot be read, one that is not text, or a read that throws is said by name, and nothing is compared', async () => {
    const api = installApi({ readProjectFile: () => Promise.resolve({ ok: false, error: 'No such file' }) });
    await world.tab.compareProjectFiles(world.project, left, right);
    api.readProjectFile.mockResolvedValue({ ok: false });
    await world.tab.compareProjectFiles(world.project, left, right);
    api.readProjectFile.mockResolvedValue({ ok: true, content: { binary: true } });
    await world.tab.compareProjectFiles(world.project, left, right);
    api.readProjectFile.mockImplementation((_root, rel) => (rel === 'b.md' ? Promise.reject(new Error('Offline')) : Promise.resolve({ ok: true, content: 'x' })));
    await world.tab.compareProjectFiles(world.project, left, right);
    expect(h.alerts).toEqual(['a.md: No such file', 'a.md: Could not read the file.', 'a.md is not a text file, so it cannot be compared.', 'b.md: Offline']);
    expect(world.viewer.querySelector('.ws-diff-view')).toBeNull();
  });
});

describe('Open With', () => {
  test('the default application: opened, refused with or without a reason, or failing', async () => {
    const api = installApi({ openFileExternally: { ok: true } });
    await world.tab.openWithDefaultApp(ROOT, 'a.md');
    expect(api.openFileExternally).toHaveBeenCalledWith(`${ROOT}/a.md`, ROOT);
    api.openFileExternally.mockResolvedValue({ ok: false, error: 'No app' });
    await world.tab.openWithDefaultApp(ROOT, 'a.md');
    api.openFileExternally.mockResolvedValue(null);
    await world.tab.openWithDefaultApp(ROOT, 'a.md');
    api.openFileExternally.mockImplementation(() => { throw new Error('Offline'); });
    await world.tab.openWithDefaultApp(ROOT, 'a.md');
    api.openFileExternally.mockImplementation(() => { throw new Error(''); });
    await world.tab.openWithDefaultApp(ROOT, 'a.md');
    expect(h.alerts).toEqual(['No app', 'Could not open the file in its default application.', 'Offline', 'Could not open the file in its default application.']);
  });

  test('an application: opened and remembered, refused, or failing', async () => {
    const api = installApi({ openFileWithApp: { ok: true, appPath: '/Apps/Edit.app', appName: 'Edit' } });
    await world.tab.openWithApp(ROOT, 'a.md', null);
    expect(api.openFileWithApp).toHaveBeenCalledWith(`${ROOT}/a.md`, ROOT, null);
    expect(world.tab.recentOpenWithApps()).toEqual([{ path: '/Apps/Edit.app', name: 'Edit' }]);
    api.openFileWithApp.mockResolvedValue({ ok: true });
    await world.tab.openWithApp(ROOT, 'a.md', '/Apps/Edit.app');
    expect(world.tab.recentOpenWithApps()).toHaveLength(1);
    api.openFileWithApp.mockResolvedValue({ ok: false, error: 'Refused' });
    await world.tab.openWithApp(ROOT, 'a.md', null);
    api.openFileWithApp.mockImplementation(() => { throw new Error('Offline'); });
    await world.tab.openWithApp(ROOT, 'a.md', null);
    api.openFileWithApp.mockResolvedValue(null);
    api.openFileWithApp.mockImplementation(() => Promise.resolve(null));
    await world.tab.openWithApp(ROOT, 'a.md', null);
    expect(h.alerts).toEqual(['Refused', 'Offline', 'Could not open the file.']);
  });

  test('the menu: the editor (not for a file with no preview), the default application, and on macOS the recent ones', async () => {
    installApi({ readProjectFile: { ok: true, content: '' } });
    let rows = world.tab.openWithItems(world.project, ROOT, FILE) ;
    expect(labels(rows)).toEqual(['Axiboard Editor', 'Default Application']);
    expect(rows[0]).toMatchObject({ disabled: false, hint: '' });
    await rows[0]?.onClick?.();
    expect(world.tab.filesState(world.project, ROOT).selected).toBe('docs/a.md');
    rows = world.tab.openWithItems(world.project, ROOT, { ...FILE, viewable: false }) ;
    expect(rows[0]).toMatchObject({ disabled: true, hint: 'no preview' });
    const api = installApi({ openFileExternally: { ok: true }, openFileWithApp: { ok: true } }, 'darwin');
    world.tab.rememberOpenWithApp({ path: '/Apps/Edit.app', name: 'Edit' });
    rows = world.tab.openWithItems(world.project, ROOT, FILE) ;
    expect(labels(rows)).toEqual(['Axiboard Editor', 'Default Application', undefined, 'Edit', undefined, 'Other Application…']);
    await rowOf(rows, 'Edit').onClick?.();
    await rowOf(rows, 'Other Application…').onClick?.();
    await rowOf(rows, 'Default Application').onClick?.();
    expect(api.openFileWithApp).toHaveBeenCalledTimes(2);
    expect(api.openFileExternally).toHaveBeenCalledTimes(1);
    localStorage.clear();
    expect(labels(world.tab.openWithItems(world.project, ROOT, FILE) )).toEqual(['Axiboard Editor', 'Default Application', undefined, 'Other Application…']);
  });
});

describe('chats', () => {
  const sessions = [
    { sessionId: 's1', runtime: 'claude', title: 'Older', projectPath: ROOT, modified: '2026-01-01T10:00:00.000Z' },
    { sessionId: 's2', runtime: 'codex', title: 'Newer chat with a rather long title to cut', projectPath: ROOT, modified: '2026-01-01T12:00:00.000Z' },
    { sessionId: 's3', runtime: 'claude', title: 'A shell', projectPath: ROOT, modified: '2026-01-01T13:00:00.000Z', type: 'terminal' },
    { sessionId: 's4', runtime: 'claude', title: 'Not running', projectPath: ROOT, modified: '2026-01-01T14:00:00.000Z' },
  ];

  test('the running chats of the project, the newest first, without the terminals and the ones not running', () => {
    world.globals.projectSessionsAll = () => sessions;
    world.globals.activePtyIds = new Set(['s1', 's2', 's3']);
    expect(world.tab.runningChatsOf(world.project).map(s => s.sessionId)).toEqual(['s2', 's1']);
    world.globals.activePtyIds = undefined;
    expect(world.tab.runningChatsOf(world.project)).toEqual([]);
    world.globals.activePtyIds = new Set(['s1', 's2']);
    world.globals.sessionEventTime = () => 0;
    expect(world.tab.runningChatsOf(world.project).map(s => s.sessionId)).toEqual(['s2', 's1']);
    world.globals.projectSessionsAll = () => [{ sessionId: 's1' }, { sessionId: 's2' }];
    expect(world.tab.runningChatsOf(world.project).map(s => s.sessionId)).toEqual(['s1', 's2']);
    world.globals.projectSessionsAll = () => [{ sessionId: 's1', modified: 'not a date' }, { sessionId: 's2', modified: '2026-01-01T00:00:00.000Z' }];
    expect(world.tab.runningChatsOf(world.project).map(s => s.sessionId)).toEqual(['s2', 's1']);
  });

  test('a file is added to a chat as a mention, and the chat is opened', () => {
    const api = installApi({ sendInput: undefined });
    const session = must(sessions[0]);
    world.tab.addFileToChat(session, `${ROOT}/docs/a b.md`);
    expect(api.sendInput).toHaveBeenCalledWith('s1', '@"docs/a b.md" ');
    expect(world.log).toContainEqual(['openSession', session]);
  });

  test('the menu: no chat is disabled, one is named, several are a list; a new chat per CLI', () => {
    world.globals.activePtyIds = new Set<string>();
    world.globals.projectSessionsAll = () => sessions;
    let rows = world.tab.chatMenuItems(world.project, ROOT, FILE) ;
    expect(rows[0]).toMatchObject({ label: 'Add File to Chat', disabled: true, hint: 'no running chat' });
    expect(labels(rows)).toEqual(['Add File to Chat', 'Add File to New Chat']);
    expect(labels(rowOf(rows, 'Add File to New Chat').submenu ?? [])).toEqual(['Claude', 'Codex', 'OpenCode']);
    world.globals.activePtyIds = new Set(['s2']);
    rows = world.tab.chatMenuItems(world.project, ROOT, DIR) ;
    expect(rows[0]).toMatchObject({ label: 'Add Folder to Chat', hint: 'Newer chat with a rather lon' });
    installApi({ sendInput: undefined });
    rows[0]?.onClick?.();
    world.globals.activePtyIds = new Set(['s1', 's2']);
    rows = world.tab.chatMenuItems(world.project, ROOT, FILE) ;
    expect(labels(rows[0]?.submenu ?? [])).toEqual(['Newer chat with a rather long title to cut', 'Older']);
    rows[0]?.submenu?.[0]?.onClick?.();
  });

  test('a new chat is started with the options, and gets the mention once its CLI has gone quiet; or after twenty seconds', async () => {
    vi.useFakeTimers();
    const listeners: Array<(id: unknown) => void> = [];
    const api = installApi({ sendInput: undefined, onTerminalData: (listener: (id: unknown) => void) => { listeners.push(listener); } });
    await world.tab.addFileToNewChat(world.project, `${ROOT}/docs/a.md`, 'codex');
    expect(world.log).toContainEqual(['launchNewSession', expect.objectContaining({ projectPath: ROOT }), { model: 'default', runtime: 'codex' }]);
    expect(world.tab.chatPrefills.has('new-1')).toBe(true);
    listeners[0]?.('someone-else');
    listeners[0]?.('new-1');
    await vi.advanceTimersByTimeAsync(899);
    expect(api.sendInput).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(api.sendInput).toHaveBeenCalledWith('new-1', 'docs/a.md ');
    expect(world.tab.chatPrefills.has('new-1')).toBe(false);
    world.tab.sendChatPrefill('new-1');
    expect(api.sendInput).toHaveBeenCalledTimes(1);
    world.tab.prefillChatWhenReady('late', 'text ');
    expect(listeners).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(20000);
    expect(api.sendInput).toHaveBeenLastCalledWith('late', 'text ');
  });

  test('output after the deadline sends at once; a session that did not start gets no mention', async () => {
    vi.useFakeTimers();
    const listeners: Array<(id: unknown) => void> = [];
    const api = installApi({ sendInput: undefined, onTerminalData: (listener: (id: unknown) => void) => { listeners.push(listener); } });
    world.tab.prefillChatWhenReady('s9', 'x ');
    await vi.advanceTimersByTimeAsync(19000);
    vi.setSystemTime(Date.now() + 5000);
    listeners[0]?.('s9');
    await vi.advanceTimersByTimeAsync(0);
    expect(api.sendInput).toHaveBeenCalledWith('s9', 'x ');
    world.globals.launchNewSession = () => Promise.resolve(undefined);
    await world.tab.addFileToNewChat(world.project, `${ROOT}/a.md`, 'claude');
    expect(world.tab.chatPrefills.size).toBe(0);
  });

  test('without a terminal feed there is no listening, only the deadline', async () => {
    vi.useFakeTimers();
    const api = installApi({ sendInput: undefined });
    world.tab.prefillChatWhenReady('s9', 'x ');
    await vi.advanceTimersByTimeAsync(20000);
    expect(api.sendInput).toHaveBeenCalledWith('s9', 'x ');
  });
});

describe('explorerMenuItems', () => {
  test('a folder: new entries, search, reveal, terminal, chat, timeline, cut and copy, paste, paths, rename, delete and duplicate', () => {
    const rows = menu(DIR);
    expect(labels(rows)).toEqual([
      'docs', 'New File…', 'New Folder…', undefined, 'Find in Folder…', undefined, 'Reveal in File Manager', 'Open in Integrated Terminal', undefined,
      'Add Folder to Chat', 'Add Folder to New Chat', undefined, 'Open Timeline', undefined, 'Cut', 'Copy', 'Paste', undefined, 'Copy Path', 'Copy Relative Path', undefined,
      'Rename…', 'Delete', undefined, 'Duplicate',
    ]);
    expect(rowOf(rows, 'Paste')).toMatchObject({ disabled: true, hint: '' });
    expect(rowOf(rows, 'Find in Folder…').hint).toBe('Shift+Alt+F');
  });

  test('a file: open to the side and with, compare, symbols in the code graph when its folder has one', () => {
    world.globals.knIsAttached = () => true;
    const rows = menu(FILE);
    expect(labels(rows)).toContain('Open to the Side');
    expect(labels(rows)).toContain('Symbols in Node Knowledge');
    expect(labels(rows)).not.toContain('New File…');
    expect(rowOf(rows, 'Open to the Side').disabled).toBe(false);
    expect(rowOf(rows, 'Open With…').submenu).toHaveLength(2);
    expect(rowOf(rows, 'Select for Compare')).toBeDefined();
    rowOf(rows, 'Symbols in Node Knowledge').onClick?.();
    expect(world.log).toContainEqual(['knOpenFileSymbols', world.project, ROOT, 'docs/a.md']);
    expect(labels(menu(FILE, APP))).toContain('Symbols in Node Knowledge');
    world.globals.knIsAttached = () => false;
    expect(labels(menu(FILE))).not.toContain('Symbols in Node Knowledge');
  });

  test('a file that is not text has no side view and no Open With submenu', () => {
    const rows = menu({ name: 'sock', relativePath: 'sock', type: 'other' });
    expect(rowOf(rows, 'Open to the Side').disabled).toBe(true);
    expect(rowOf(rows, 'Open With…')).toMatchObject({ disabled: true, submenu: null });
    const unviewable = menu({ ...FILE, viewable: false });
    expect(rowOf(unviewable, 'Open to the Side').disabled).toBe(true);
  });

  test('the empty tree acts on the folder: no file rows, Open in the file manager, paste when there is something to paste', async () => {
    const api = installApi({ openPath: { error: 'Nope' } });
    world.tab.setFilesClipboard({ mode: 'copy', root: ROOT, rel: 'a', name: 'a', isDir: false });
    const rows = menu(null);
    expect(rows[0]).toMatchObject({ head: 'demo' });
    expect(labels(rows)).not.toContain('Rename…');
    expect(rowOf(rows, 'Paste')).toMatchObject({ disabled: false, hint: 'Ctrl+V' });
    await rowOf(rows, 'Open in File Manager').onClick?.();
    expect(api.openPath).toHaveBeenCalledWith(ROOT);
    expect(h.alerts).toEqual(['Nope']);
    api.openPath.mockResolvedValue({});
    await rowOf(rows, 'Open in File Manager').onClick?.();
    expect(h.alerts).toHaveLength(1);
  });

  test('the file manager has the name of the platform', () => {
    installApi({}, 'darwin');
    expect(labels(menu(FILE))).toContain('Reveal in Finder');
    installApi({}, 'win32');
    expect(labels(menu(FILE))).toContain('Reveal in Explorer');
  });

  test('Compare: one file is selected, then another is compared with it; the same file is not offered', async () => {
    installApi({ readProjectFile: (_root: string, rel: string) => Promise.resolve({ ok: true, content: rel === 'docs/a.md' ? 'before' : 'after' }) });
    const other: Entry = { name: 'b.md', relativePath: 'docs/b.md', type: 'file', viewable: true };
    rowOf(menu(FILE), 'Select for Compare').onClick?.();
    expect(labels(menu(FILE))).not.toContain('Compare with Selected');
    const rows = menu(other);
    expect(rowOf(rows, 'Compare with Selected').hint).toBe('a.md');
    await rowOf(rows, 'Compare with Selected').onClick?.();
    expect(world.log).toContainEqual(['createUnifiedMergeViewer', 'b.md', 'before', 'after', { readOnly: true }]);
  });

  test('each action of a row goes to its function', async () => {
    const api = installApi({
      writeClipboard: undefined, manageProjectEntry: result('reveal', 'docs/a.md'), duplicateProjectEntry: result('duplicate', 'docs/a.md', 'docs/a copy.md'),
      readProjectFile: { ok: true, content: '' }, pasteProjectEntry: result('copy', 'docs/a.md', 'docs/z.md'), listProjectDirectory: { ok: true, entries: [] },
    });
    const rows = menu(FILE);
    await rowOf(rows, 'Open to the Side').onClick?.();
    rowOf(rows, 'Open in Integrated Terminal').onClick?.();
    expect(world.log).toContainEqual(['launchTerminalSession', expect.objectContaining({ projectPath: `${ROOT}/docs` })]);
    await rowOf(rows, 'Reveal in File Manager').onClick?.();
    expect(api.manageProjectEntry).toHaveBeenCalledWith(ROOT, 'docs/a.md', 'reveal', undefined);
    rowOf(rows, 'Open Timeline').onClick?.();
    rowOf(rows, 'Cut').onClick?.();
    expect(world.tab.getFilesClipboard()?.mode).toBe('cut');
    rowOf(rows, 'Copy').onClick?.();
    expect(world.tab.getFilesClipboard()?.mode).toBe('copy');
    await rowOf(menu(FILE), 'Paste').onClick?.();
    rowOf(rows, 'Copy Path').onClick?.();
    expect(api.writeClipboard).toHaveBeenLastCalledWith(`${ROOT}/docs/a.md`);
    rowOf(rows, 'Copy Relative Path').onClick?.();
    expect(api.writeClipboard).toHaveBeenLastCalledWith('docs/a.md');
    h.prompts.push(null);
    await rowOf(rows, 'Rename…').onClick?.();
    await rowOf(rows, 'Delete').onClick?.();
    expect(api.manageProjectEntry).toHaveBeenLastCalledWith(ROOT, 'docs/a.md', 'trash', undefined);
    await rowOf(rows, 'Duplicate').onClick?.();
    expect(api.duplicateProjectEntry).toHaveBeenCalled();
    const folderRows = menu(DIR);
    h.prompts.push(null);
    await rowOf(folderRows, 'New File…').onClick?.();
    h.prompts.push(null);
    await rowOf(folderRows, 'New Folder…').onClick?.();
    rowOf(folderRows, 'Find in Folder…').onClick?.();
    expect(world.log).toContainEqual(['openFilesSearch', world.project, { root: ROOT, include: 'docs' }]);
  });
});
