// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The sidebar's Files tab (files-view.tsx), fourth part: the "Opened files" filter (rows that can be closed, a missing
// file asked about), a pinned row moved by dragging, a row in two groups, and the corners of what main answers.
// Each test starts from a fresh copy of the module (its state is the module's) over a page it drives by hand.
import { createEvent, fireEvent } from '@testing-library/react';
import { describe, expect, test, vi } from 'vitest';
import { must } from '../../../../testing/page-doubles/cov12-dom';
import type { FakeTabs } from '../../../../testing/page-doubles/cov12-files-page';
import { confirmOnTarget, api, page, view, file, AGENTS_TWO, NONE, fresh, rows, paths, rowFor, headerOf, labels, lastMenu, item, editor, settle, setUpFilesView } from '../../../../testing/page-doubles/cov12-files-view';
import { callsOf } from '../../../../testing/must';
import { unchecked } from '../../../../testing/stand-in';

setUpFilesView();

const ok = (content = 'text') => ({ ok: true, content });
const openFilter = () => localStorage.setItem('files.filter', 'opened');
const asRect = (top: number, bottom: number): DOMRect => unchecked<DOMRect>({ top, bottom, height: bottom - top });

/** A drag event as a browser makes it: with a data transfer, and where the pointer is. */
function drag(type: 'dragStart' | 'dragOver' | 'drop', target: Element, init: { types?: string[]; data?: string; y?: number } = {}) {
  const dataTransfer = { types: init.types ?? [], setData: vi.fn(), getData: vi.fn(() => init.data ?? ''), effectAllowed: '', dropEffect: '' };
  const event = createEvent[type](target, { dataTransfer });
  Object.defineProperty(event, 'clientY', { value: init.y ?? 0 });
  fireEvent(target, event);
  return dataTransfer;
}

describe('the "Opened files" filter', () => {
  const OPENED = { opened: [file('/p/a.md'), file('/p/b.md', { exists: false })], pinned: [], pinnedProjects: [] };

  test('a row can be closed from its menu, in the editors first', async () => {
    openFilter();
    await fresh({ ...NONE, opened: OPENED });
    await view.loadFiles();
    fireEvent.contextMenu(rowFor('/p/a.md'));
    expect(labels(lastMenu())).toContain('Close');
    api.removeOpenedFile.mockResolvedValue({ opened: [], pinned: [], pinnedProjects: [] });
    await item('Close').onClick?.();
    expect(page.closeFileInEditors).toHaveBeenCalledWith('/p/a.md', expect.any(Array));
    expect(api.removeOpenedFile).toHaveBeenCalledWith('/p/a.md');
  });

  test('a missing file listed here: the question, then closing it without asking again', async () => {
    openFilter();
    await fresh({ ...NONE, opened: OPENED });
    await view.loadFiles();
    api.removeOpenedFile.mockResolvedValue({ opened: [file('/p/a.md')], pinned: [], pinnedProjects: [] });
    fireEvent.click(rowFor('/p/b.md'));
    await settle();
    expect(confirmOnTarget).toHaveBeenCalledWith('b.md is no longer at\n/p/b.md\n\nRemove it from the list?');
    expect(page.closeFileInEditors).toHaveBeenCalledWith('/p/b.md', expect.any(Array));
    expect(api.removeOpenedFile).toHaveBeenCalledWith('/p/b.md');
    expect(confirmOnTarget).toHaveBeenCalledTimes(1);
  });

  test('a missing file that is opened and pinned says it is pinned', async () => {
    await fresh({ ...NONE, opened: { opened: [file('/p/b.md', { exists: false })], pinned: [file('/p/b.md', { exists: false })], pinnedProjects: [] } });
    await view.loadFiles();
    confirmOnTarget.mockReturnValueOnce(false);
    fireEvent.click(rowFor('/p/b.md'));
    await settle();
    expect(confirmOnTarget).toHaveBeenCalledWith('b.md is no longer at\n/p/b.md\n\nIt is pinned. Are you sure you want to remove it from the list?');
    expect(api.removeOpenedFile).not.toHaveBeenCalled();
  });
});

describe('a missing agent file that was also opened', () => {
  test("its row in the project's group is not a listed one: it is taken off the opened list without the editors", async () => {
    const gone = file('/work/demo/AGENTS.md', { exists: false });
    await fresh({ agents: { global: { files: [] }, projects: [{ folder: 'demo', projectPath: '/work/demo', shortName: 'demo', files: [gone] }] }, opened: { opened: [gone], pinned: [], pinnedProjects: [] } });
    await view.loadFiles();
    api.removeOpenedFile.mockResolvedValue({ opened: [], pinned: [], pinnedProjects: [] });
    // The first row of the file is the one under "Opened", which is a listed one; the second is its project's.
    fireEvent.click(must(rows().filter((row) => row.dataset.filepath === '/work/demo/AGENTS.md')[1]));
    await settle();
    expect(confirmOnTarget).toHaveBeenCalledWith('AGENTS.md is no longer at\n/work/demo/AGENTS.md\n\nRemove it from the list?');
    expect(api.removeOpenedFile).toHaveBeenCalledWith('/work/demo/AGENTS.md');
    expect(page.closeFileInEditors).not.toHaveBeenCalled();
  });
});

describe('a pinned row moved by dragging', () => {
  const PINNED = { opened: [file('/p/a.md'), file('/p/b.md'), file('/p/c.md')], pinned: [file('/p/a.md'), file('/p/b.md'), file('/p/c.md')], pinnedProjects: [] };

  test('dropped on another pinned row, it takes that place', async () => {
    await fresh({ ...NONE, opened: PINNED });
    await view.loadFiles();
    api.movePinnedFile.mockResolvedValue({ ...PINNED, pinned: [file('/p/b.md'), file('/p/c.md'), file('/p/a.md')] });
    const started = drag('dragStart', rowFor('/p/a.md'));
    const [type] = unchecked<[string, string]>(must(callsOf(started.setData)[0]));
    drag('drop', rowFor('/p/c.md'), { types: [type], data: '/p/a.md', y: 5 });
    await settle();
    expect(api.movePinnedFile).toHaveBeenCalledWith('/p/a.md', 2);
    drag('dragOver', rowFor('/p/b.md'), { types: [type] });
  });

  test("a pinned project's group is moved the same way", async () => {
    await fresh({ agents: AGENTS_TWO, opened: { opened: [], pinned: [], pinnedProjects: ['demo', 'other'] } });
    await view.loadFiles();
    api.movePinnedFilesProject.mockResolvedValue({ opened: [], pinned: [], pinnedProjects: ['other', 'demo'] });
    drag('drop', must(headerOf('other').parentElement), { types: ['application/x-axiboard-pinned-files-project'], data: 'demo', y: 5 });
    await settle();
    expect(api.movePinnedFilesProject).toHaveBeenCalledWith('demo', 1);
  });
});

describe('the corners of what main answers', () => {
  test('a name that ends in a slash is its own path; a draft with such a name is listed', async () => {
    const tab = document.createElement('button');
    tab.className = 'sidebar-tab';
    tab.dataset.tab = 'memory';
    document.body.append(tab);
    await fresh(NONE);
    api.listDrafts.mockResolvedValue([
      { filePath: '/work/dir/', updatedAt: 1, exists: true },
      { filePath: '', updatedAt: 2, exists: true },
    ]);
    view.initFilesView();
    await settle();
    expect(rowFor('/work/dir/').querySelector('.session-summary')?.textContent).toBe('/work/dir/');
    expect(rowFor('').querySelector('.session-summary')?.textContent).toBe('');
  });

  test('agent files that main does not list at all, and no order of pinned projects', async () => {
    await fresh({ agents: {}, opened: { opened: [file('/p/a.md')], pinned: [] } });
    await view.loadFiles();
    expect(paths()).toEqual(['/p/a.md']);
    expect(rowFor('/p/a.md').querySelector('.memory-brain-icon')).toBeNull();
  });

  test('a file listed twice: the row in sight is the one scrolled to, else the first', async () => {
    await fresh({ agents: AGENTS_TWO, opened: { opened: [file('/work/demo/AGENTS.md')], pinned: [], pinnedProjects: [] } });
    await view.loadFiles();
    api.readFileForPanel.mockResolvedValue(ok());
    const both = rows().filter((row) => row.dataset.filepath === '/work/demo/AGENTS.md');
    expect(both).toHaveLength(2);
    const scroll = unchecked<ReturnType<typeof vi.fn>>(HTMLElement.prototype.scrollIntoView);
    const view0 = asRect(0, 100);
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
      if (this.id === 'memory-content') return view0;
      if (this === both[0]) return asRect(-30, -10);
      if (this === both[1]) return asRect(20, 40);
      return asRect(0, 0);
    });
    await view.openFileHere('/work/demo/AGENTS.md');
    expect(unchecked<unknown[]>(Reflect.get(scroll.mock, 'contexts')).at(-1)).toBe(rows().filter((row) => row.dataset.filepath === '/work/demo/AGENTS.md')[1]);
    vi.mocked(HTMLElement.prototype.getBoundingClientRect).mockImplementation(function (this: HTMLElement) {
      return this.id === 'memory-content' ? view0 : asRect(300, 320);
    });
    await view.openFileHere('/work/demo/AGENTS.md');
    expect(unchecked<unknown[]>(Reflect.get(scroll.mock, 'contexts')).at(-1)).toBe(rows().filter((row) => row.dataset.filepath === '/work/demo/AGENTS.md')[0]);
  });

  test('a tab that another path filled while the file was read is not filled again', async () => {
    await fresh(NONE);
    const tabs = unchecked<(host: HTMLElement, options: never) => FakeTabs>(page.newEditorTabs);
    expect(tabs).toBeDefined();
    api.readFileForPanel.mockResolvedValueOnce(ok());
    await view.openFileHere('/p/a.md');
    const first = must(editor().find('/p/a.md'));
    first.loaded = false;
    api.readFileForPanel.mockImplementationOnce(() => {
      first.loaded = true;
      return Promise.resolve(ok('later'));
    });
    await view.openFileHere('/p/a.md');
    expect(editor().fill).toHaveBeenCalledTimes(1);
  });
});
