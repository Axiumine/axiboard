// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The sidebar's Files tab (files-view.tsx), third part: opening a file in the main area's editor, the editor's own
// callbacks (save, pop out, activate, empty), the files it restores, the file actions of explorers, the file windows,
// and files dropped on the sidebar.
// Each test starts from a fresh copy of the module (its state is the module's) over a page it drives by hand.
import { describe, expect, test, vi } from 'vitest';
import { must } from '../../../../testing/page-doubles/cov12-dom';
import { firstArgs } from '../../../../testing/page-doubles/cov12-files-page';
import type { FakePanel } from '../../../../testing/page-doubles/cov12-files-page';
import { alertOnTarget, api, page, view, file, NONE, fresh, rowFor, editor, settle, setUpFilesView } from '../../../../testing/page-doubles/cov12-files-view';
import type { EditorTab } from './page';
import { callsOf } from '../../../../testing/must';
import { unchecked } from '../../../../testing/stand-in';

setUpFilesView();

const ok = (content = 'text') => ({ ok: true, content });
const tabOf = (path: string): EditorTab => must(editor().find(path));

describe('openFileHere', () => {
  test('reads the file, gives it a tab, brings the viewer forward and marks its row', async () => {
    await fresh({ ...NONE, opened: { opened: [file('/p/a.md')], pinned: [], pinnedProjects: [] } });
    await view.loadFiles();
    api.readFileForPanel.mockResolvedValue(ok('hello'));
    const panel = await view.openFileHere('/p/a.md', { line: 7, column: 2 });
    const tab = tabOf('/p/a.md');
    expect(panel).toBe(tab.panel);
    expect(editor().fill).toHaveBeenCalledWith(tab, 'hello', ok('hello'));
    expect(editor().activate).toHaveBeenCalledWith(tab);
    expect(tab.panel.goToLocation).toHaveBeenCalledWith(7, 2);
    expect(page.hideProjectChrome).toHaveBeenCalledOnce();
    expect(page.el('memory-viewer').style.display).toBe('flex');
    expect(page.el('terminal-area').style.display).toBe('none');
    expect(rowFor('/p/a.md')).toHaveClass('active');
    expect(HTMLElement.prototype.scrollIntoView).toHaveBeenCalledWith({ block: 'nearest' });
  });

  test('a file already open keeps its tab and is not read again; without a line it goes nowhere', async () => {
    await fresh(NONE);
    api.readFileForPanel.mockResolvedValue({ ok: true });
    await view.openFileHere('/p/a.md');
    expect(editor().fill).toHaveBeenCalledWith(tabOf('/p/a.md'), '', { ok: true });
    await view.openFileHere('/p/a.md');
    expect(api.readFileForPanel).toHaveBeenCalledTimes(1);
    expect(tabOf('/p/a.md').panel.goToLocation).not.toHaveBeenCalled();
  });

  test('a file that cannot be read: another viewer may take it, else the reason is shown', async () => {
    await fresh(NONE);
    api.readFileForPanel.mockResolvedValue({ ok: false, error: 'Too big' });
    page.openUnsupportedFile.mockResolvedValueOnce(true);
    await expect(view.openFileHere('/p/big.bin')).resolves.toBeNull();
    expect(alertOnTarget).not.toHaveBeenCalled();
    await expect(view.openFileHere('/p/big.bin')).resolves.toBeNull();
    expect(alertOnTarget).toHaveBeenLastCalledWith('Too big');
    api.readFileForPanel.mockResolvedValue(null);
    await view.openFileHere('/p/none.bin');
    expect(alertOnTarget).toHaveBeenLastCalledWith('Unable to open the file.');
    api.readFileForPanel.mockRejectedValue(new Error('EIO'));
    await view.openFileHere('/p/io.bin');
    expect(alertOnTarget).toHaveBeenLastCalledWith('EIO');
    api.readFileForPanel.mockRejectedValue('plain');
    await view.openFileHere('/p/plain.bin');
    expect(alertOnTarget).toHaveBeenLastCalledWith('Unable to open the file.');
  });

  test('a half-made tab of the file is taken away when it cannot be read', async () => {
    await fresh(NONE);
    api.readFileForPanel.mockResolvedValue({ ok: false, error: 'Gone' });
    await view.openFileHere('/p/a.md');
    const stale = editor().add('/p/a.md');
    await view.openFileHere('/p/a.md');
    expect(editor().remove).toHaveBeenCalledWith(stale);
  });

  test('unsaved text of a file that is gone is shown to be saved again', async () => {
    await fresh(NONE);
    api.readFileForPanel.mockResolvedValue({ ok: false, error: 'Gone' });
    api.getDraft.mockReturnValue({ base: 'draft text' });
    await view.openFileHere('/p/gone.md');
    expect(editor().fill).toHaveBeenCalledWith(tabOf('/p/gone.md'), 'draft text', { missing: true });
    expect(alertOnTarget).not.toHaveBeenCalled();
  });

  test('a page without drafts is read as having none', async () => {
    await fresh(NONE);
    api.readFileForPanel.mockResolvedValue({ ok: false, error: 'Gone' });
    Reflect.deleteProperty(api, 'getDraft');
    await view.openFileHere('/p/gone.md');
    expect(alertOnTarget).toHaveBeenLastCalledWith('Gone');
  });

  test('when two files are asked for, only the last is shown', async () => {
    await fresh(NONE);
    let slow: (value: unknown) => void = () => {};
    api.readFileForPanel
      .mockReturnValueOnce(
        new Promise((resolve) => {
          slow = resolve;
        }),
      )
      .mockResolvedValueOnce(ok('second'));
    const first = view.openFileHere('/p/first.md');
    const second = view.openFileHere('/p/second.md');
    await expect(second).resolves.not.toBeNull();
    slow(ok('first'));
    await expect(first).resolves.toBeNull();
    expect(editor().find('/p/first.md')).toBeUndefined();
  });
});

describe('the editor of the main area', () => {
  test('its panels save agent notes as such and any other file as the file panel does', async () => {
    await fresh({ agents: { global: { files: [file('/h/CLAUDE.md'), file('/h/data.json')] }, projects: [] }, opened: NONE.opened });
    await view.loadFiles();
    api.readFileForPanel.mockResolvedValue(ok());
    await view.openFileHere('/h/CLAUDE.md');
    const tab = tabOf('/h/CLAUDE.md');
    const options = must(editor().options);
    options.createPanel(document.createElement('div'), tab, { shared: true });
    const made: FakePanel['options'] = must(page.newViewerPanel.mock.calls[0])[1];
    expect(made).toMatchObject({ shared: true, copyPath: true, copyContent: true, language: 'auto', previewByDefault: true });
    await made.onSave?.('/h/CLAUDE.md', 'new', undefined);
    expect(api.saveMemory).toHaveBeenCalledWith('/h/CLAUDE.md', 'new');
    await made.onSave?.('/h/CLAUDE.md', 'new', { create: true });
    // With a version read, an agent file is written only over that one.
    await made.onSave?.('/h/CLAUDE.md', 'mine', { expectedVersion: 'v1' });
    await made.onSave?.('/h/data.json', '{}', undefined);
    await made.onSave?.('/other/x.md', 'x', undefined);
    expect(callsOf(api.saveFileForPanel)).toEqual([
      ['/h/CLAUDE.md', 'new', { create: true }],
      ['/h/CLAUDE.md', 'mine', { expectedVersion: 'v1' }],
      ['/h/data.json', '{}', undefined],
      ['/other/x.md', 'x', undefined],
    ]);
    // save-memory says nothing of a kind of line end the user picked: an agent's file opened with no version keeps it.
    await made.onSave?.('/h/CLAUDE.md', 'picked', { eolChosen: true });
    expect(callsOf(api.saveFileForPanel).at(-1)).toEqual(['/h/CLAUDE.md', 'picked', { eolChosen: true }]);
    expect(api.saveMemory).toHaveBeenCalledTimes(1);
  });

  test("a panel's pop-out saves what is typed first, and a panel with no file does nothing", async () => {
    await fresh(NONE);
    api.readFileForPanel.mockResolvedValue(ok());
    await view.openFileHere('/p/a.md');
    const tab = tabOf('/p/a.md');
    editor().options.createPanel(document.createElement('div'), tab, {});
    const made: FakePanel['options'] = must(page.newViewerPanel.mock.calls[0])[1];
    const panel = unchecked<FakePanel>(tab.panel);
    panel.filePath = '/p/a.md';
    made.onPopOut?.();
    expect(panel.flush).not.toHaveBeenCalled();
    expect(api.openFileWindow).toHaveBeenCalledWith('/p/a.md');
    panel.dirty = true;
    made.onPopOut?.();
    expect(panel.flush).toHaveBeenCalledOnce();
    delete panel.filePath;
    api.openFileWindow.mockClear();
    made.onPopOut?.();
    expect(api.openFileWindow).not.toHaveBeenCalled();
  });

  test('Go to Definition opens the other file in a tab of its own', async () => {
    await fresh(NONE);
    api.readFileForPanel.mockResolvedValue(ok());
    await view.openFileHere('/p/a.md');
    editor().options.createPanel(document.createElement('div'), tabOf('/p/a.md'), {});
    const made: FakePanel['options'] = must(page.newViewerPanel.mock.calls[0])[1];
    await made.openFile?.('/p/b.md', { line: 3, column: 1 });
    expect(tabOf('/p/b.md').panel.goToLocation).toHaveBeenCalledWith(3, 1);
  });

  test("selecting a tab opens its file; the tab's project is named by the page; activating marks the row", async () => {
    await fresh({ ...NONE, opened: { opened: [file('/p/a.md')], pinned: [], pinnedProjects: [] } });
    await view.loadFiles();
    api.readFileForPanel.mockResolvedValue(ok());
    await view.openFileHere('/p/a.md');
    const { options } = editor();
    const tab = tabOf('/p/a.md');
    await options.onSelect(tab);
    expect(options.projectName(tab)).toBe('project of /p/a.md');
    options.onActivate(null);
    expect(rowFor('/p/a.md')).not.toHaveClass('active');
    options.onActivate(tab);
    expect(rowFor('/p/a.md')).toHaveClass('active');
  });

  test('the last file closed gives the main area back to the placeholder, once', async () => {
    await fresh(NONE);
    api.readFileForPanel.mockResolvedValue(ok());
    await view.openFileHere('/p/a.md');
    const viewer = page.el('memory-viewer');
    const placeholder = page.el('placeholder');
    editor().options.onEmpty();
    expect(viewer.style.display).toBe('none');
    expect(placeholder.style.display).toBe('');
    placeholder.style.display = 'none';
    editor().options.onEmpty();
    expect(placeholder.style.display).toBe('none');
  });
});

describe('restoring and following the editor', () => {
  test('the last file used comes back when the main area is empty and the tabs were saved', async () => {
    await fresh(NONE);
    api.readFileForPanel.mockResolvedValue(ok());
    const placeholder = page.el('placeholder');
    placeholder.style.display = 'none';
    view.restoreFilesEditor();
    expect(page.newEditorTabs).not.toHaveBeenCalled();
    placeholder.style.display = '';
    view.restoreFilesEditor();
    expect(page.newEditorTabs).not.toHaveBeenCalled();
    localStorage.setItem('editorTabs:files', '[]');
    view.restoreFilesEditor();
    expect(api.readFileForPanel).not.toHaveBeenCalled();
    editor().stored = { path: '/p/last.md' };
    view.restoreFilesEditor();
    await settle();
    expect(api.readFileForPanel).toHaveBeenCalledWith('/p/last.md');
  });

  const moveTrashed = (path: string): string | null => {
    if (path.includes('moved')) return '/q/moved.md';
    return path.includes('trashed') ? null : path;
  };

  test('a file renamed or moved keeps its tab at the new place; one trashed loses it; the others stay', async () => {
    await fresh(NONE);
    api.readFileForPanel.mockResolvedValue(ok());
    for (const name of ['kept', 'moved', 'trashed']) await view.openFileHere(`/p/${name}.md`);
    page.remapFileActionPath.mockImplementation(moveTrashed);
    const moved = tabOf('/p/moved.md');
    const trashed = tabOf('/p/trashed.md');
    await view.applyFilesViewFileAction(unchecked({ type: 'move' }));
    expect(editor().relocate).toHaveBeenCalledWith(moved, '/q/moved.md');
    expect(editor().remove).toHaveBeenCalledWith(trashed, { discard: true });
    expect(editor().relocate).toHaveBeenCalledTimes(1);
  });
});

describe('file windows', () => {
  test('a file opens in a window of its own; a file that is gone says so, and so does a failure', async () => {
    await fresh({ ...NONE, opened: { opened: [file('/p/a.md')], pinned: [], pinnedProjects: [] } });
    await view.loadFiles();
    await view.openFileInWindow('/p/a.md');
    expect(alertOnTarget).not.toHaveBeenCalled();
    api.openFileWindow.mockResolvedValueOnce(false);
    await view.openFileInWindow('/p/gone.md');
    expect(alertOnTarget).toHaveBeenLastCalledWith('Could not open gone.md in a window: it is no longer there.');
    api.openFileWindow.mockRejectedValueOnce(new Error('No display'));
    await view.openFileInWindow('/p/a.md');
    expect(alertOnTarget).toHaveBeenLastCalledWith('No display');
    api.openFileWindow.mockRejectedValueOnce(undefined);
    await view.openFileInWindow('/p/a.md');
    expect(alertOnTarget).toHaveBeenLastCalledWith('Could not open the window.');
  });
});

describe('files dropped on the sidebar', () => {
  const sidebarTab = () => {
    const tab = document.createElement('button');
    tab.className = 'sidebar-tab';
    tab.dataset.tab = 'memory';
    document.body.append(tab);
    return tab;
  };
  const dropped = (over: object = {}) => ({ opened: [file('/d/a.md')], pinned: [], pinnedProjects: [], added: ['/d/a.md'], ...over });

  test('nothing dropped, or nothing answered, does nothing; a failure says so', async () => {
    await fresh(NONE);
    await view.openDroppedFiles([], 'here');
    expect(api.addOpenedFiles).not.toHaveBeenCalled();
    api.addOpenedFiles.mockResolvedValueOnce(null);
    await view.openDroppedFiles(['/d/a.md'], 'here');
    api.addOpenedFiles.mockRejectedValueOnce(new Error('No permission'));
    await view.openDroppedFiles(['/d/a.md'], 'here');
    expect(alertOnTarget).toHaveBeenLastCalledWith('No permission');
    api.addOpenedFiles.mockRejectedValueOnce(0);
    await view.openDroppedFiles(['/d/a.md'], 'here');
    expect(alertOnTarget).toHaveBeenLastCalledWith('Could not open the files.');
    expect(api.readFileForPanel).not.toHaveBeenCalled();
  });

  test('the files rejected are listed, one or several; none added ends there', async () => {
    await fresh(NONE);
    api.addOpenedFiles.mockResolvedValueOnce(dropped({ added: [], rejected: [{ filePath: '/d/x.bin', reason: 'Too big' }] }));
    await view.openDroppedFiles(['/d/x.bin'], 'here');
    expect(alertOnTarget).toHaveBeenLastCalledWith('This item could not be opened:\n\nx.bin: Too big');
    api.addOpenedFiles.mockResolvedValueOnce(
      dropped({
        added: [],
        opened: [],
        rejected: [
          { filePath: '/d/x.bin', reason: 'Too big' },
          { filePath: '/d/y.bin', reason: 'Not a file' },
        ],
      }),
    );
    await view.openDroppedFiles(['/d/x.bin', '/d/y.bin'], 'here');
    expect(alertOnTarget).toHaveBeenLastCalledWith('These items could not be opened:\n\nx.bin: Too big\ny.bin: Not a file');
    api.addOpenedFiles.mockResolvedValueOnce({ opened: [], pinned: [] });
    await view.openDroppedFiles(['/d/x.bin'], 'here');
    expect(api.readFileForPanel).not.toHaveBeenCalled();
  });

  test('dropped to open here: the Files tab comes forward, the list shows them, each opens in a tab', async () => {
    const tab = sidebarTab();
    const clicked = vi.fn();
    tab.addEventListener('click', clicked);
    await fresh(NONE);
    api.readFileForPanel.mockResolvedValue(ok());
    page.activeTab.mockReturnValue('projects');
    api.addOpenedFiles.mockResolvedValueOnce(dropped({ added: ['/d/a.md', '/d/b.md'], opened: [file('/d/a.md'), file('/d/b.md')] }));
    await view.openDroppedFiles(['/d/a.md', '/d/b.md'], 'here');
    expect(clicked).toHaveBeenCalledOnce();
    expect(firstArgs(api.readFileForPanel)).toEqual(['/d/a.md', '/d/b.md']);
    page.activeTab.mockReturnValue('memory');
    api.addOpenedFiles.mockResolvedValueOnce(dropped());
    await view.openDroppedFiles(['/d/a.md'], 'here');
    expect(rowFor('/d/a.md')).toBeDefined();
    expect(clicked).toHaveBeenCalledOnce();
  });

  test('with the Files tab missing, nothing is clicked; with the agent filter on, it goes back to all', async () => {
    localStorage.setItem('files.filter', 'agents');
    await fresh(NONE);
    api.readFileForPanel.mockResolvedValue(ok());
    page.activeTab.mockReturnValue('projects');
    api.addOpenedFiles.mockResolvedValueOnce(dropped());
    await view.openDroppedFiles(['/d/a.md'], 'here');
    expect(localStorage.getItem('files.filter')).toBe('all');
  });

  test('dropped to open in windows: each in a window of its own, the tab left as it is', async () => {
    await fresh(NONE);
    api.addOpenedFiles.mockResolvedValueOnce(dropped({ added: ['/d/a.md', '/d/b.md'], opened: [file('/d/a.md'), file('/d/b.md')] }));
    await view.openDroppedFiles(['/d/a.md', '/d/b.md'], 'window');
    expect(firstArgs(api.openFileWindow)).toEqual(['/d/a.md', '/d/b.md']);
    expect(api.readFileForPanel).not.toHaveBeenCalled();
  });
});
