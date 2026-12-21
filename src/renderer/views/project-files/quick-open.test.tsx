// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Go to File (quick-open.tsx): the shortcut, the list while it is typed in, the keys, and the file it opens.
import { act, fireEvent } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

const h = vi.hoisted(() => ({
  root: '/work/shop',
  ui: { root: '/work/shop' },
  opened: vi.fn(() => Promise.resolve()),
  drawn: vi.fn(() => Promise.resolve()),
  viewer: null as HTMLElement | null,
  selected: null as { id: string } | null,
}));
vi.mock('./files-tab', () => ({
  currentFilesRoot: () => h.root,
  filesUi: () => h.ui,
  filesRoots: () => [{ path: '/work/shop', label: 'Project' }, { path: '/work/api', label: 'api' }],
  openFileInProjectEditor: h.opened,
  renderFilesTab: h.drawn,
}));
vi.mock('../project-page/shell-state', () => ({ projectViewerEl: () => h.viewer }));
vi.mock('../projects/helpers-island', () => ({ projectHelpers: () => ({ selectedProject: () => h.selected }) }));

import { must, pick, pickOf } from '../../../../testing/dom-query';
import { goToFile } from './go-to-file';
import { onQuickOpenShortcut } from './quick-open';
import { installProjectFilesSearch } from './search-island';

const project = { id: 'p1' };
const listProjectFileNames = vi.fn();
const scrolled = vi.fn();
let body: HTMLElement;

const press = (over: KeyboardEventInit = {}): KeyboardEvent => {
  const event = new KeyboardEvent('keydown', { code: 'KeyP', ctrlKey: true, cancelable: true, ...over });
  act(() => { onQuickOpenShortcut(event); });
  return event;
};
const dialog = (): Element | null => document.querySelector('.quick-open-overlay');
const input = (): HTMLInputElement => pickOf(document.body, '.quick-open-overlay input', HTMLInputElement);
const rows = (): (string | null)[] => [...document.querySelectorAll('.quick-open-overlay [role="option"]')].map(row => row.textContent);
const chosen = (): string | null => pick(document.body, '.quick-open-overlay [aria-selected="true"]').textContent;
const message = (): string | null => pick(document.body, '.quick-open-overlay .cmdp-empty').textContent;
const open = async (query = ''): Promise<void> => {
  press();
  await act(() => Promise.resolve());
  if (query) fireEvent.change(input(), { target: { value: query } });
};

beforeEach(() => {
  Element.prototype.scrollIntoView = scrolled;
  document.body.innerHTML = '<div id="viewer"><button id="before">x</button><div class="ws-body ws-body--files"></div></div>';
  h.viewer = pick(document.body, '#viewer');
  body = pick(document.body, '.ws-body--files');
  Object.defineProperty(body, 'offsetParent', { value: h.viewer, configurable: true });
  h.selected = project;
  h.root = h.ui.root = '/work/shop';
  h.opened.mockClear();
  h.drawn.mockClear();
  listProjectFileNames.mockReset().mockResolvedValue([
    { folder: '/work/shop', files: ['notes.md', 'src/view.ts'] },
    { folder: '/work/api', files: ['.env', 'lib/view.ts'] },
  ]);
  (window as unknown as { api: unknown }).api = { platform: 'linux', listProjectFileNames };
});
afterEach(() => {
  if (dialog()) fireEvent.keyDown(input(), { key: 'Escape' });
  delete (window as unknown as { api?: unknown }).api;
});

describe('the shortcut', () => {
  test('Ctrl+P opens it over the Files tab, once, with the focus in the field and the files of every folder asked for', async () => {
    const event = press();
    expect(event.defaultPrevented).toBe(true);
    expect(document.activeElement).toBe(input());
    expect(message()).toBe('Reading the files…');
    expect(press().defaultPrevented).toBe(true);
    expect(document.querySelectorAll('.quick-open-overlay')).toHaveLength(1);
    expect(listProjectFileNames.mock.calls).toEqual([[['/work/shop', '/work/api']]]);
    await act(() => Promise.resolve());
    expect(message()).toBe('Type a part of a file’s name or path.');
  });

  test('on a Mac it is Cmd+P, and Ctrl+P stays the editor’s', () => {
    (window as unknown as { api: unknown }).api = { platform: 'darwin', listProjectFileNames };
    expect(press().defaultPrevented).toBe(false);
    expect(press({ ctrlKey: false, metaKey: true }).defaultPrevented).toBe(true);
  });

  test('with other keys, off the Files tab, or without a project it does nothing', () => {
    expect(press({ shiftKey: true }).defaultPrevented).toBe(false);
    expect(press({ altKey: true }).defaultPrevented).toBe(false);
    expect(press({ code: 'KeyO' }).defaultPrevented).toBe(false);
    h.selected = null;
    expect(press().defaultPrevented).toBe(false);
    h.selected = project;
    Object.defineProperty(body, 'offsetParent', { value: null, configurable: true });
    expect(press().defaultPrevented).toBe(false);
    h.viewer = null;
    expect(press().defaultPrevented).toBe(false);
    expect(dialog()).toBeNull();
  });
});

describe('the button', () => {
  test('opens the same finder as the keys, for the project of the tab it is in', () => {
    installProjectFilesSearch();
    act(() => { goToFile.run?.({ id: 'p1', root: '/work/shop' }, body); });
    expect(document.activeElement).toBe(input());
  });
});

describe('the list', () => {
  test('shows each file with its folder; the arrows go round and Enter opens the one chosen', async () => {
    await open('view');
    expect(rows()).toEqual(['view.tsapi · lib', 'view.tsProject · src']);
    expect(chosen()).toBe('view.tsapi · lib');
    fireEvent.keyDown(input(), { key: 'ArrowUp' });
    expect(chosen()).toBe('view.tsProject · src');
    fireEvent.keyDown(input(), { key: 'ArrowDown' });
    expect(chosen()).toBe('view.tsapi · lib');
    fireEvent.keyDown(input(), { key: 'ArrowDown' });
    expect(scrolled).toHaveBeenLastCalledWith({ block: 'nearest' });
    fireEvent.keyDown(input(), { key: 'a' });
    await act(() => { fireEvent.keyDown(input(), { key: 'Enter' }); return Promise.resolve(); });
    expect(dialog()).toBeNull();
    expect(h.drawn).not.toHaveBeenCalled();
    expect(h.opened).toHaveBeenCalledWith(project, 'src/view.ts', { root: '/work/shop' });
  });

  test('a file of another folder brings that folder to the front first', async () => {
    await open('.env');
    expect(rows()).toEqual(['.envapi']);
    await act(() => { fireEvent.click(must(document.querySelector('.quick-open-overlay [role="option"]'))); return Promise.resolve(); });
    expect(h.ui.root).toBe('/work/api');
    expect(h.drawn).toHaveBeenCalledWith(project, body);
    expect(h.opened).toHaveBeenCalledWith(project, '.env', { root: '/work/api' });
  });

  test('nothing alike says so, and Enter then opens nothing', async () => {
    await open('zzz');
    expect(message()).toBe('No file matches.');
    fireEvent.keyDown(input(), { key: 'ArrowDown' });
    fireEvent.keyDown(input(), { key: 'Enter' });
    expect(dialog()).not.toBeNull();
    expect(h.opened).not.toHaveBeenCalled();
  });

  test('files that cannot be read are said', async () => {
    listProjectFileNames.mockRejectedValue(new Error('gone'));
    await open('view');
    expect(message()).toBe('Could not read the files of the project.');
  });
});

describe('closing', () => {
  test('Escape and a press outside close it and give the focus back; a press inside does not', async () => {
    const before = pick(document.body, '#before');
    before.focus();
    await open();
    fireEvent.mouseDown(pick(document.body, '.quick-open'));
    expect(dialog()).not.toBeNull();
    fireEvent.keyDown(input(), { key: 'Escape' });
    expect(dialog()).toBeNull();
    expect(document.activeElement).toBe(before);
    await open();
    fireEvent.mouseDown(must(dialog()));
    expect(dialog()).toBeNull();
  });
});
