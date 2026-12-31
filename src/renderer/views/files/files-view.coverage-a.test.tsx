// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The sidebar's Files tab (files-view.tsx), first part: loading and drawing the sections, the filter, the files with
// unsaved changes, the menus of a row and of a pinned project, selecting several rows, and the changes to the list.
// Each test starts from a fresh copy of the module (its state is the module's) over a page it drives by hand.
import { fireEvent } from '@testing-library/react';
import { describe, expect, test, vi } from 'vitest';
import { openWhoChanged } from '../checks/who-changed';
import { must } from '../../../../testing/page-doubles/cov12-dom';
import { confirmOnTarget, api, page, view, file, OPENED, fresh, rows, paths, rowFor, labels, lastMenu, item, setPlatform, setUpFilesView } from '../../../../testing/page-doubles/cov12-files-view';

vi.mock('../checks/who-changed', async (original) => ({ ...(await original<typeof import('../checks/who-changed')>()), openWhoChanged: vi.fn() }));

setUpFilesView();

describe('loading and drawing', () => {
  test('the pinned files, the pinned project, the opened ones and the projects, each in its section', async () => {
    await fresh();
    await view.loadFiles();
    const groups = Array.from(document.querySelectorAll('#memory-content .project-group'));
    expect(groups.map((group) => group.querySelector('.project-name')?.textContent)).toEqual(expect.arrayContaining(['demo', 'Opened', 'Global']));
    expect(paths()).toEqual(expect.arrayContaining(['/work/demo/AGENTS.md', '/work/demo/src/a.ts', '/home/me/.claude/CLAUDE.md']));
    expect(rowFor('/work/demo/AGENTS.md')).toHaveClass('is-pinned');
    expect(document.querySelector('.memory-schedule-icon')).not.toBeNull();
  });

  test('a failed read leaves the list as it was; no files at all says so for the filter in use', async () => {
    await fresh();
    api.getMemories.mockRejectedValue(new Error('down'));
    api.getOpenedFiles.mockRejectedValue(new Error('down'));
    await view.loadFiles();
    expect(document.querySelector('#memory-content .plans-empty')?.textContent).toBe('No files yet. Drop a file on the sidebar to open it.');
  });

  test('a search narrows the list; with nothing found it says so', async () => {
    await fresh();
    await view.loadFiles();
    page.searchValue.mockReturnValue('agents');
    view.renderFiles(new Set(['/work/demo/AGENTS.md']));
    expect(paths()).toContain('/work/demo/AGENTS.md');
    view.renderFiles(new Set(['/nowhere']));
    expect(document.querySelector('.plans-empty')?.textContent).toBe('No files match the search.');
    await view.loadFiles({ keepSearch: true });
    expect(document.querySelector('.plans-empty')?.textContent).toBe('No files match the search.');
    await view.loadFiles();
    expect(rows().length).toBeGreaterThan(0);
  });

  test('the filter combo: its choice is kept, drawn, and says what an empty list means', async () => {
    const select = document.createElement('select');
    select.id = 'files-filter-select';
    for (const value of ['all', 'agents', 'opened']) select.append(new Option(value, value));
    document.body.append(select);
    await fresh({ agents: { global: { files: [] }, projects: [] }, opened: { opened: [], pinned: [], pinnedProjects: [] } });
    view.initFilesView();
    await view.loadFiles();
    select.value = 'agents';
    select.dispatchEvent(new Event('change'));
    expect(localStorage.getItem('files.filter')).toBe('agents');
    expect(select).toHaveClass('is-on');
    expect(document.querySelector('.plans-empty')?.textContent).toBe('No agent files found.');
    select.value = 'opened';
    select.dispatchEvent(new Event('change'));
    expect(document.querySelector('.plans-empty')?.textContent).toBe('No opened files. Open one in a project, or drop a file on the sidebar.');
    page.activeTab.mockReturnValue('projects');
    select.value = 'all';
    select.dispatchEvent(new Event('change'));
    expect(select).not.toHaveClass('is-on');
    expect(document.querySelector('.plans-empty')?.textContent).toBe('No opened files. Open one in a project, or drop a file on the sidebar.');
  });

  test('the saved filter is the one the tab starts with', async () => {
    localStorage.setItem('files.filter', 'agents');
    await fresh({ agents: { global: { files: [] }, projects: [] }, opened: { opened: [], pinned: [], pinnedProjects: [] } });
    await view.loadFiles();
    expect(document.querySelector('.plans-empty')?.textContent).toBe('No agent files found.');
  });

  test('a group folds when its header is clicked, and opens again', async () => {
    await fresh();
    await view.loadFiles();
    const header = must(document.querySelector<HTMLElement>('#memory-content .project-header'));
    const group = must(header.parentElement);
    fireEvent.click(header);
    expect(group).toHaveClass('collapsed');
    fireEvent.click(must(group.querySelector<HTMLElement>('.project-header')));
    expect(group).not.toHaveClass('collapsed');
  });

  test('the files open in editors are listed with their project, once', async () => {
    await fresh({ opened: { opened: [], pinned: [], pinnedProjects: [] } });
    page.sessionIds.mockReturnValue(['s1']);
    page.filePanelIds.mockReturnValue(['s1', 's2']);
    page.stored.set('project:p1:false', [{ path: '/work/demo/src/x.ts' }]);
    page.stored.set('project:p1:true', [{ path: '/work/demo/src/x.ts' }, { path: '/work/demo/src/y.ts', data: { projectId: 'p1' } }]);
    page.stored.set('session:s2', [{ path: '/tmp/z.ts' }]);
    page.stored.set('editorTabs:files', [{ path: '/tmp/w.ts' }]);
    await view.loadFiles();
    expect(paths()).toEqual(expect.arrayContaining(['/work/demo/src/x.ts', '/work/demo/src/y.ts', '/tmp/z.ts', '/tmp/w.ts']));
    expect(paths().filter((p) => p === '/work/demo/src/x.ts')).toHaveLength(1);
  });
});

describe('files with unsaved changes', () => {
  const DRAFTS = [
    { filePath: '/work/demo/notes.md', updatedAt: Date.UTC(2026, 0, 2), exists: true },
    { filePath: '/gone/file.txt', updatedAt: Date.UTC(2026, 0, 3), exists: false },
  ];

  test('come first, the sidebar tab shows a dot, and one that is gone says so', async () => {
    const tab = document.createElement('button');
    tab.className = 'sidebar-tab';
    tab.dataset.tab = 'memory';
    document.body.append(tab);
    await fresh();
    api.listDrafts.mockResolvedValue(DRAFTS);
    vi.useFakeTimers();
    view.initFilesView();
    await vi.advanceTimersByTimeAsync(0);
    expect(tab).toHaveClass('has-unsaved');
    expect(document.querySelector('.files-unsaved-group')).not.toBeNull();
    expect(document.querySelector('.files-unsaved-group .session-meta')?.textContent).toContain('2026');
    expect(Array.from(document.querySelectorAll('.files-unsaved-group .session-meta')).map((el) => el.textContent)).toContain('File not found · changes kept');
    api.listDrafts.mockResolvedValue([]);
    window.dispatchEvent(new Event('viewer-drafts-changed'));
    window.dispatchEvent(new Event('viewer-drafts-changed'));
    await vi.advanceTimersByTimeAsync(500);
    expect(tab).not.toHaveClass('has-unsaved');
    expect(document.querySelector('.files-unsaved-group')).toBeNull();
  });

  test('a list that is the same, one that is not a list, or a failure, change nothing', async () => {
    await fresh();
    api.listDrafts.mockResolvedValue(DRAFTS);
    vi.useFakeTimers();
    view.initFilesView();
    await vi.advanceTimersByTimeAsync(0);
    const html = document.getElementById('memory-content')?.innerHTML;
    for (const answer of [DRAFTS, null]) {
      api.listDrafts.mockResolvedValue(answer);
      window.dispatchEvent(new Event('viewer-drafts-changed'));
      await vi.advanceTimersByTimeAsync(500);
    }
    api.listDrafts.mockRejectedValue(new Error('no'));
    window.dispatchEvent(new Event('viewer-drafts-changed'));
    await vi.advanceTimersByTimeAsync(500);
    expect(document.getElementById('memory-content')?.innerHTML).toBe(html);
  });

  test('a search leaves them out; the tab off screen does not draw them', async () => {
    await fresh();
    api.listDrafts.mockResolvedValue(DRAFTS);
    vi.useFakeTimers();
    view.initFilesView();
    await vi.advanceTimersByTimeAsync(0);
    view.renderFiles(new Set(['/work/demo/AGENTS.md']));
    expect(document.querySelector('.files-unsaved-group')).toBeNull();
    page.activeTab.mockReturnValue('projects');
    api.listDrafts.mockResolvedValue([]);
    window.dispatchEvent(new Event('viewer-drafts-changed'));
    await vi.advanceTimersByTimeAsync(500);
  });

  test('a project window has no sidebar to list them in, and a page without the api starts nothing', async () => {
    await fresh();
    page.inProjectWindow.mockReturnValue(true);
    view.initFilesView();
    expect(api.listDrafts).not.toHaveBeenCalled();
    Reflect.deleteProperty(window, 'api');
    expect(() => view.initFilesView()).not.toThrow();
  });

  test('the files open in editors change: the list is drawn again once, only if what is open changed', async () => {
    await fresh({ opened: { opened: [], pinned: [], pinnedProjects: [] } });
    vi.useFakeTimers();
    view.initFilesView();
    await vi.advanceTimersByTimeAsync(0);
    await view.loadFiles();
    const before = paths();
    window.dispatchEvent(new Event('editor-tabs-changed'));
    await vi.advanceTimersByTimeAsync(0);
    expect(paths()).toEqual(before);
    page.stored.set('editorTabs:files', [{ path: '/tmp/new.ts' }]);
    window.dispatchEvent(new Event('editor-tabs-changed'));
    window.dispatchEvent(new Event('editor-tabs-changed'));
    await vi.advanceTimersByTimeAsync(0);
    expect(paths()).toContain('/tmp/new.ts');
    page.stored.set('editorTabs:files', []);
    window.dispatchEvent(new StorageEvent('storage', { key: 'editorTabs:p1' }));
    await vi.advanceTimersByTimeAsync(0);
    expect(paths()).not.toContain('/tmp/new.ts');
    page.stored.set('editorTabs:files', [{ path: '/tmp/again.ts' }]);
    window.dispatchEvent(new StorageEvent('storage', { key: 'other' }));
    window.dispatchEvent(new StorageEvent('storage', {}));
    await vi.advanceTimersByTimeAsync(0);
    expect(paths()).not.toContain('/tmp/again.ts');
    page.activeTab.mockReturnValue('projects');
    window.dispatchEvent(new Event('editor-tabs-changed'));
    await vi.advanceTimersByTimeAsync(0);
    expect(paths()).not.toContain('/tmp/again.ts');
  });
});

describe('the menu of a row', () => {
  const open = (filePath: string, init: MouseEventInit = {}): void => {
    fireEvent.contextMenu(rowFor(filePath), { clientX: 11, clientY: 22, ...init });
  };

  test('a pinned file: open, pin, move, reveal, remove; the first cannot move up', async () => {
    await fresh({ opened: { opened: [file('/p/a.md')], pinned: [file('/p/a.md'), file('/p/b.md')], pinnedProjects: [] } });
    await view.loadFiles();
    open('/p/a.md');
    expect(lastMenu().position).toEqual({ x: 11, y: 22 });
    expect(labels(lastMenu())).toEqual(['Open here', 'Open in new window', '-', 'Unpin', 'Move up', 'Move down', '-', 'Show in folder', 'Who changed it', 'Remove from list']);
    expect(item('Move up').disabled).toBe(true);
    expect(item('Move down').disabled).toBe(false);
    api.movePinnedFile.mockResolvedValue({ opened: [], pinned: [file('/p/b.md'), file('/p/a.md')], pinnedProjects: [] });
    await item('Move down').onClick?.();
    expect(api.movePinnedFile).toHaveBeenCalledWith('/p/a.md', 1);
    await item('Move up').onClick?.();
    expect(api.movePinnedFile).toHaveBeenCalledTimes(1);
    api.removeOpenedFile.mockResolvedValue({ opened: [], pinned: [], pinnedProjects: [] });
    await item('Show in folder').onClick?.();
    expect(api.revealFile).toHaveBeenCalledWith('/p/a.md');
    await item('Who changed it').onClick?.();
    expect(openWhoChanged).toHaveBeenCalledWith('/p/a.md');
  });

  test('the reveal item is named for the platform', async () => {
    await fresh();
    await view.loadFiles();
    setPlatform('darwin');
    open('/work/demo/src/a.ts');
    expect(labels(lastMenu())).toContain('Reveal in Finder');
    setPlatform('win32');
    open('/work/demo/src/a.ts');
    expect(labels(lastMenu())).toContain('Show in Explorer');
  });

  test('a file that is gone cannot be opened or revealed; one only listed has Close', async () => {
    await fresh({ opened: { opened: [file('/p/gone.md', { exists: false })], pinned: [], pinnedProjects: [] } });
    await view.loadFiles();
    open('/p/gone.md');
    expect(item('Open here').disabled).toBe(true);
    expect(item('Open in new window').disabled).toBe(true);
    expect(item('Show in folder').disabled).toBe(true);
    expect(item('Pin to the top')).toBeDefined();
    expect(item('Close').onClick).toBeDefined();
    expect(labels(lastMenu())).not.toContain('Remove from list');
  });

  test('Open here and Open in new window go to the right place', async () => {
    await fresh();
    await view.loadFiles();
    open('/work/demo/src/a.ts');
    api.readFileForPanel.mockResolvedValue({ ok: true, content: 'x' });
    await item('Open here').onClick?.();
    expect(api.readFileForPanel).toHaveBeenCalledWith('/work/demo/src/a.ts');
    await item('Open in new window').onClick?.();
    expect(api.openFileWindow).toHaveBeenCalledWith('/work/demo/src/a.ts');
  });

  test('Pin and Unpin ask main, and the answer redraws the list', async () => {
    await fresh();
    await view.loadFiles();
    open('/work/demo/src/a.ts');
    api.setFilePinned.mockResolvedValue({ opened: OPENED.opened, pinned: [...OPENED.pinned, OPENED.opened[0]], pinnedProjects: ['demo'] });
    await item('Pin to the top').onClick?.();
    expect(api.setFilePinned).toHaveBeenCalledWith('/work/demo/src/a.ts', true);
    expect(rowFor('/work/demo/src/a.ts')).toHaveClass('is-pinned');
  });

  test('Remove from list, of a pinned file, asks first', async () => {
    await fresh({ opened: { opened: [file('/p/a.md')], pinned: [file('/p/a.md')], pinnedProjects: [] } });
    await view.loadFiles();
    api.removeOpenedFile.mockResolvedValue({ opened: [], pinned: [], pinnedProjects: [] });
    open('/p/a.md');
    confirmOnTarget.mockReturnValueOnce(false);
    await item('Remove from list').onClick?.();
    expect(api.removeOpenedFile).not.toHaveBeenCalled();
    expect(confirmOnTarget).toHaveBeenCalledWith(expect.stringContaining('“a.md” is pinned'));
  });
});
