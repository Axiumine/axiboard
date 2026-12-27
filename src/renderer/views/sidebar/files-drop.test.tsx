// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Files dragged over the sidebar: a drop zone of two halves (here, in a window of its own), shown while a file is dragged,
// and what a drop opens. Drags inside the app carry no files and are left alone.
import { act } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';

const stubs = vi.hoisted(() => ({ openDroppedFiles: vi.fn() }));
vi.mock('../files/files-view', () => ({ openDroppedFiles: stubs.openDroppedFiles }));

import { startSidebarFileDrop } from './files-drop';
import { setProjectWindowInfo } from '../../app/shell/window-mode';
import { byId } from '../../../../testing/must';
import { unchecked } from '../../../../testing/stand-in';

const w = unchecked<{ api?: { getPathForFile(file: File): string } }>(window);

let sidebar: HTMLElement;

function setBox(top: number, height: number): void {
  sidebar.getBoundingClientRect = () => ({ left: 10, top, width: 200, height, right: 210, bottom: top + height, x: 10, y: top, toJSON: () => ({}) });
}

beforeEach(() => {
  stubs.openDroppedFiles.mockReset();
  setProjectWindowInfo(null);
  document.body.innerHTML = '<div id="sidebar"></div>';
  sidebar = byId('sidebar');
  setBox(100, 400);
  w.api = { getPathForFile: (file: File) => `/dropped/${file.name}` };
});

afterEach(() => {
  document.body.innerHTML = '';
  delete w.api;
});

function drag(type: string, init: { types?: string[]; y?: number; files?: File[]; target?: EventTarget } = {}): DragEvent {
  const event = unchecked<DragEvent>(new Event(type, { bubbles: true, cancelable: true }));
  Object.assign(event, {
    clientY: init.y ?? 0,
    dataTransfer: { types: init.types ?? ['Files'], files: init.files ?? [], dropEffect: 'none' },
  });
  act(() => {
    (init.target ?? sidebar).dispatchEvent(event);
  });
  return event;
}

const zone = (): HTMLElement => byId('sidebar-drop-overlay');
const overHalf = (): string | null => zone().querySelector('.is-over')?.getAttribute('data-drop') ?? null;

test('a project window has no drop zone, and neither has a page without a sidebar', () => {
  setProjectWindowInfo({});
  expect(startSidebarFileDrop()).toBe(false);
  setProjectWindowInfo(null);
  sidebar.remove();
  expect(startSidebarFileDrop()).toBe(false);
});

test('the zone ends the sidebar, hidden, with its two halves', () => {
  expect(startSidebarFileDrop()).toBe(true);
  expect(zone().hidden).toBe(true);
  expect(sidebar.lastElementChild).toBe(zone());
  expect([...zone().querySelectorAll('.sidebar-drop-title')].map((t) => t.textContent)).toEqual(['Open here', 'Open in new window']);
  expect([...zone().querySelectorAll('.sidebar-drop-hint')].map((t) => t.textContent)).toEqual(["In the Files tab's editor", 'An editor of its own']);
  expect(zone().querySelectorAll('svg')).toHaveLength(2);
});

test('a file dragged over the upper half lights it, over the lower half lights the other, and the zone covers the sidebar', () => {
  startSidebarFileDrop();
  const enter = drag('dragenter', { y: 150 });
  expect(enter.defaultPrevented).toBe(true);
  expect(zone().hidden).toBe(false);
  expect(zone().style.left).toBe('10px');
  expect(zone().style.top).toBe('100px');
  expect(zone().style.width).toBe('200px');
  expect(zone().style.height).toBe('400px');
  expect(overHalf()).toBe('here');
  const over = drag('dragover', { y: 450 });
  expect(over.defaultPrevented).toBe(true);
  expect(unchecked<DataTransfer>(over.dataTransfer).dropEffect).toBe('copy');
  expect(overHalf()).toBe('window');
});

test('a drag without files is left alone, and so is any drag over a collapsed sidebar', () => {
  startSidebarFileDrop();
  for (const type of ['dragenter', 'dragover', 'dragleave', 'drop']) {
    const event = drag(type, { types: ['text/plain'] });
    expect(event.defaultPrevented).toBe(false);
  }
  expect(zone().hidden).toBe(true);
  expect(stubs.openDroppedFiles).not.toHaveBeenCalled();
  sidebar.classList.add('collapsed');
  expect(drag('dragenter', { y: 150 }).defaultPrevented).toBe(false);
  expect(drag('dragover', { y: 150 }).defaultPrevented).toBe(false);
  expect(zone().hidden).toBe(true);
});

test('a drag without a transfer is no file drag', () => {
  startSidebarFileDrop();
  const event = new Event('dragenter', { bubbles: true, cancelable: true });
  act(() => {
    sidebar.dispatchEvent(event);
  });
  expect(event.defaultPrevented).toBe(false);
  const bare = Object.assign(new Event('dragover', { bubbles: true, cancelable: true }), { dataTransfer: { types: undefined } });
  act(() => {
    sidebar.dispatchEvent(bare);
  });
  expect(bare.defaultPrevented).toBe(false);
});

test('leaving the sidebar hides the zone only when the last element entered was left', () => {
  startSidebarFileDrop();
  drag('dragenter', { y: 150 });
  drag('dragenter', { y: 150 });
  drag('dragleave', { types: ['text/plain'] });
  drag('dragleave');
  expect(zone().hidden).toBe(false);
  drag('dragleave');
  expect(zone().hidden).toBe(true);
  drag('dragleave');
  expect(zone().hidden).toBe(true);
});

test('dropping on the upper half opens the files here, on the lower half in a window; the zone goes', () => {
  startSidebarFileDrop();
  drag('dragenter', { y: 150 });
  const a = new File(['x'], 'a.txt');
  const b = new File(['y'], 'b.txt');
  const here = drag('drop', { y: 150, files: [a, b] });
  expect(here.defaultPrevented).toBe(true);
  expect(stubs.openDroppedFiles).toHaveBeenCalledWith(['/dropped/a.txt', '/dropped/b.txt'], 'here');
  expect(zone().hidden).toBe(true);
  expect(overHalf()).toBeNull();

  drag('dragenter', { y: 450 });
  drag('drop', { y: 450, files: [a] });
  expect(stubs.openDroppedFiles).toHaveBeenLastCalledWith(['/dropped/a.txt'], 'window');
});

test('a file whose path cannot be read is left out, and a drop with no files opens none', () => {
  startSidebarFileDrop();
  w.api = {
    getPathForFile: (file: File) => {
      if (file.name === 'bad') throw new Error('no path');
      return file.name === 'empty' ? '' : `/p/${file.name}`;
    },
  };
  drag('drop', { y: 150, files: [new File([''], 'bad'), new File([''], 'empty'), new File([''], 'ok')] });
  expect(stubs.openDroppedFiles).toHaveBeenLastCalledWith(['/p/ok'], 'here');
  drag('drop', { y: 150 });
  expect(stubs.openDroppedFiles).toHaveBeenLastCalledWith([], 'here');
  const noTransfer = Object.assign(new Event('drop', { bubbles: true, cancelable: true }), { clientY: 150, dataTransfer: { types: ['Files'] } });
  act(() => {
    sidebar.dispatchEvent(noTransfer);
  });
  expect(stubs.openDroppedFiles).toHaveBeenLastCalledWith([], 'here');
});

test('a drop on a sidebar that collapsed meanwhile opens nothing', () => {
  startSidebarFileDrop();
  drag('dragenter', { y: 150 });
  sidebar.classList.add('collapsed');
  drag('drop', { y: 150, files: [new File([''], 'a')] });
  expect(stubs.openDroppedFiles).not.toHaveBeenCalled();
  expect(zone().hidden).toBe(true);
});

test('a drag that ends elsewhere takes the zone with it: dragend, a window blur, a drop anywhere', () => {
  startSidebarFileDrop();
  drag('dragenter', { y: 150 });
  act(() => {
    window.dispatchEvent(new Event('dragend'));
  });
  expect(zone().hidden).toBe(true);

  drag('dragenter', { y: 150 });
  act(() => {
    window.dispatchEvent(new Event('blur'));
  });
  expect(zone().hidden).toBe(true);
  // A blur or a drop while no zone is shown changes nothing.
  act(() => {
    window.dispatchEvent(new Event('blur'));
  });
  act(() => {
    document.dispatchEvent(new Event('drop'));
  });
  expect(zone().hidden).toBe(true);

  drag('dragenter', { y: 150 });
  act(() => {
    document.dispatchEvent(new Event('drop'));
  });
  expect(zone().hidden).toBe(true);
});

test('a drag whose transfer is gone by the time the effect is set is still accepted', () => {
  startSidebarFileDrop();
  let reads = 0;
  const event = unchecked<DragEvent>(new Event('dragover', { bubbles: true, cancelable: true }));
  Object.defineProperty(event, 'dataTransfer', { get: () => (reads++ === 0 ? { types: ['Files'], files: [] } : null) });
  Object.defineProperty(event, 'clientY', { value: 150 });
  act(() => {
    sidebar.dispatchEvent(event);
  });
  expect(event.defaultPrevented).toBe(true);
  expect(zone().hidden).toBe(false);
});
