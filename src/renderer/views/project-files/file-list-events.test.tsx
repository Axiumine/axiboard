// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Files tab's tree container: the menu and keys of its empty part, and files dragged from outside, moved where they are dropped.
import { createEvent, fireEvent } from '@testing-library/react';
import { beforeEach, describe, expect, test, vi } from 'vitest';
import { pick, setHtml } from '../../../../testing/dom-query';
import { ROOT, installApi, loadTab } from '../../../../testing/files-tab-coverage-world';
import { bindFileList } from './file-list-events';

const flush = async () => {
  for (let i = 0; i < 12; i += 1) await Promise.resolve();
};
const paste = vi.fn(async () => {});
const menu = vi.fn();
const key = vi.fn();
let list: HTMLElement;
let api: ReturnType<typeof installApi<'getPathForFile'>>;

const setup = (platform = 'linux'): void => {
  api = installApi(
    {
      getPathForFile: (file: File) => {
        if (file.name === 'broken') throw new Error('no path');
        return file.name;
      },
    },
    platform,
  );
  setHtml(document.body, '<div id="list"><div class="ws-file-row is-dir" data-rel="docs"><span></span></div><div class="ws-file-row" data-rel="docs/a.md"></div><div class="ws-file-row" data-rel="top.md"></div></div>');
  list = pick(document.body, '#list');
  bindFileList(list, { menu, key, paste });
};
beforeEach(() => {
  paste.mockClear();
  menu.mockClear();
  key.mockClear();
  setup();
});

const at = (rel: string): HTMLElement => pick(list, `[data-rel="${rel}"]`);
const marked = (): string[] => [...document.querySelectorAll<HTMLElement>('.is-drop')].map((el) => el.dataset.rel ?? el.id);
/** A drag of files of these names (their path, to the stand-in), or of something else. */
function drag(type: 'dragEnter' | 'dragOver' | 'dragLeave' | 'drop', target: Element, names: string[] | null, related: Node | null = null) {
  const dataTransfer = { types: names ? ['Files'] : ['text/plain'], files: (names ?? []).map((name) => ({ name })), dropEffect: 'none' };
  const event = createEvent[type](target, { dataTransfer });
  Object.defineProperty(event, 'relatedTarget', { value: related });
  fireEvent(target, event);
  return { event, dataTransfer };
}

describe('the menu and the keys', () => {
  test('a right click on the empty part opens the menu; on a row it does not', () => {
    fireEvent.contextMenu(list, { clientX: 3, clientY: 4 });
    expect(menu).toHaveBeenCalledWith({ x: 3, y: 4 });
    fireEvent.contextMenu(at('top.md'));
    expect(menu).toHaveBeenCalledTimes(1);
  });

  test('a key is heard when the tree itself has the focus, not a row', () => {
    fireEvent.keyDown(list, { key: 'v' });
    fireEvent.keyDown(at('top.md'), { key: 'v' });
    expect(key).toHaveBeenCalledTimes(1);
  });
});

describe('files dragged from outside', () => {
  test("the folder they would go into is outlined: a folder, a file's folder, or the tree; a copy cursor, never a move", () => {
    const over = drag('dragOver', pick(at('docs'), 'span'), []);
    expect(over.event.defaultPrevented).toBe(true);
    expect(over.dataTransfer.dropEffect).toBe('copy');
    expect(marked()).toEqual(['docs']);
    drag('dragEnter', at('docs/a.md'), []);
    expect(marked()).toEqual(['docs']);
    drag('dragOver', at('top.md'), []);
    expect(marked()).toEqual(['list']);
    drag('dragLeave', at('top.md'), [], at('docs'));
    expect(marked()).toEqual(['list']);
    drag('dragLeave', list, []);
    expect(marked()).toEqual([]);
  });

  test('a drag with no files is left alone', () => {
    expect(drag('dragOver', at('docs'), null).event.defaultPrevented).toBe(false);
    expect(drag('drop', at('docs'), null).event.defaultPrevented).toBe(false);
    fireEvent.drop(at('docs'));
    expect(marked()).toEqual([]);
    expect(api.getPathForFile).not.toHaveBeenCalled();
  });

  test('dropped on a folder, each is moved into it, one after the other; one with no path is left out', async () => {
    drag('dragOver', at('docs'), []);
    drag('drop', at('docs'), ['/home/u/x.txt', 'broken', '/top']);
    await flush();
    expect(marked()).toEqual([]);
    const folder = { name: 'docs', relativePath: 'docs', type: 'directory' };
    expect(paste.mock.calls).toEqual([
      [folder, { mode: 'cut', root: '/home/u/', rel: 'x.txt' }],
      [folder, { mode: 'cut', root: '/', rel: 'top' }],
    ]);
  });

  test('dropped on the empty part, they go to the root; a backslash is part of a name, but not on Windows', async () => {
    drag('drop', list, ['/u/a\\b']);
    await flush();
    expect(paste).toHaveBeenLastCalledWith(null, { mode: 'cut', root: '/u/', rel: 'a\\b' });
    setup('win32');
    drag('drop', list, ['C:\\Users\\a.txt']);
    await flush();
    expect(paste).toHaveBeenLastCalledWith(null, { mode: 'cut', root: 'C:\\Users\\', rel: 'a.txt' });
  });
});

describe('in the Files tab', () => {
  test('a file dropped on a folder of the tree is pasted there as a move, and the clipboard is kept', async () => {
    const world = await loadTab();
    const spies = installApi({
      getPathForFile: () => '/home/u/x.txt',
      listProjectDirectory: (_root: string, rel: string) => ({ ok: true, entries: rel ? [] : [{ name: 'docs', relativePath: 'docs', type: 'directory' }] }),
      pasteProjectEntry: { ok: true, action: 'move', projectPath: '/home/u/', relativePath: 'x.txt', filePath: '/home/u/x.txt', newProjectPath: ROOT, newRelativePath: 'docs/x.txt', newFilePath: `${ROOT}/docs/x.txt` },
    });
    const body = pick(world.viewer, '#ws-body');
    await world.tab.renderFilesTab(world.project, body);
    await flush();
    const clip = { mode: 'cut' as const, root: ROOT, rel: 'a', name: 'a', isDir: false };
    world.tab.setFilesClipboard(clip);
    drag('drop', pick(body, '.ws-file-row[data-rel="docs"]'), ['x.txt']);
    await vi.waitFor(() => expect(world.tab.filesState(world.project, ROOT).expanded.has('docs')).toBe(true));
    expect(spies.pasteProjectEntry).toHaveBeenCalledWith('/home/u/', 'x.txt', ROOT, 'docs', 'move');
    expect(world.tab.getFilesClipboard()).toBe(clip);
  });
});
