// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Search view's corners the goldens do not drive: the details toggle closing again, ArrowDown with no result to go to, a
// summary or a results list that is not there, a match opened from a row the view did not draw, and the shortcut with an
// editor selection that is empty or over several lines.
import { fireEvent } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

const h = vi.hoisted(() => ({
  states: new Map<string, Record<string, unknown>>(),
  ui: {},
  editors: new Map<string, unknown>(),
  side: 'explorer',
  opened: [] as unknown[][],
  setSide: vi.fn(),
  viewer: null as HTMLElement | null,
  selected: null as { id: string } | null,
}));

vi.mock('./files-tab', () => ({
  filesState: (_project: unknown, root: string) => {
    let state = h.states.get(root);
    if (!state) { state = {}; h.states.set(root, state); }
    return state;
  },
  filesUi: () => h.ui,
  currentFilesRoot: () => '/demo/alpha',
  filesSideView: () => h.side,
  setFilesSideView: h.setSide,
  openFileInProjectEditor: (...args: unknown[]) => { h.opened.push(args); return Promise.resolve(); },
  projectEditors: h.editors,
}));
vi.mock('../project-page/shell-state', () => ({ projectViewerEl: () => h.viewer }));
vi.mock('../projects/helpers-island', () => ({ projectHelpers: () => ({ selectedProject: () => h.selected }) }));
vi.mock('../project-page/routing', () => ({ showProjectTab: vi.fn() }));
vi.mock('../viewer/file-actions', () => ({ projectEntryPath: (root: string, rel: string) => `${root}/${rel}` }));
vi.mock('../../ui/context-menu', () => ({ showContextMenu: vi.fn() }));
vi.mock('../../ui/overlay-target', () => ({ alertOnTarget: vi.fn(), confirmOnTarget: () => true }));

import { must, pick, pickOf } from '../../../../testing/dom-query';
import * as search from './search';
import type { SearchState } from './search';
import type { FilesProject } from '../files-common/paths';

const project = { id: 'p1', name: 'Alpha', root: '/demo/alpha' } as unknown as FilesProject;
const ROOT = '/demo/alpha';

beforeEach(() => {
  h.states.clear();
  h.ui = {};
  h.editors.clear();
  h.side = 'explorer';
  h.opened = [];
  h.setSide.mockClear();
  h.viewer = null;
  h.selected = project;
  (window as unknown as { api: unknown }).api = { platform: 'linux', searchProjectFiles: () => Promise.resolve({ ok: true, files: [] }) };
  document.body.replaceChildren();
});
afterEach(() => {
  vi.useRealTimers();
  delete (window as unknown as { api?: unknown }).api;
});

function formIn(): HTMLElement {
  const container = document.createElement('div');
  container.id = 'ws-search';
  document.body.appendChild(container);
  search.renderFilesSearch(project, ROOT, container);
  return container;
}

describe('the query form', () => {
  test('the details toggle opens the include field with the focus and closes it again', () => {
    const container = formIn();
    fireEvent.click(pick(container, '.ws-search-details-toggle'));
    expect(search.filesSearchState(project, ROOT).showDetails).toBe(true);
    expect(document.activeElement).toBe(pick(container, '.ws-search-include'));
    fireEvent.click(pick(container, '.ws-search-details-toggle'));
    expect(search.filesSearchState(project, ROOT).showDetails).toBe(false);
  });

  test('ArrowDown in the query goes to the first result, and stays put when there is none', () => {
    const container = formIn();
    const input = pickOf(container, '.ws-search-input', HTMLInputElement);
    const down = new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true, cancelable: true });
    input.dispatchEvent(down);
    expect(down.defaultPrevented).toBe(false);
    const list = pick(container, '.ws-search-results');
    const row = document.createElement('div');
    row.tabIndex = 0;
    list.appendChild(row);
    const again = new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true, cancelable: true });
    input.dispatchEvent(again);
    expect(again.defaultPrevented).toBe(true);
    expect(document.activeElement).toBe(row);
  });
});

describe('Include ignored files', () => {
  test('the button is always on the form; it searches again with the files Git ignores, and the choice is kept', async () => {
    const searchProjectFiles = vi.fn(() => Promise.resolve({ ok: true, files: [] }));
    (window as unknown as { api: unknown }).api = { platform: 'linux', searchProjectFiles };
    const container = formIn();
    const s = search.filesSearchState(project, ROOT);
    s.query = 'API_KEY';
    await search.runFilesSearch(project, ROOT, container);
    expect(searchProjectFiles).toHaveBeenLastCalledWith(ROOT, expect.objectContaining({ query: 'API_KEY', includeIgnored: false }));
    expect(pick(container, '.ws-search-summary').textContent).toBe('No results found. Files ignored by Git are not searched: turn on “Include ignored files” to look in them too.');
    const button = pick(container, '.ws-search-opt[data-opt="includeIgnored"]');
    expect(button.textContent).toBe('Include ignored files');
    fireEvent.click(button);
    expect(button.getAttribute('aria-pressed')).toBe('true');
    await vi.waitFor(() => { expect(searchProjectFiles).toHaveBeenLastCalledWith(ROOT, expect.objectContaining({ includeIgnored: true })); });
    await vi.waitFor(() => { expect(pick(container, '.ws-search-summary').textContent).toBe('No results found. Check the files to include and to exclude.'); });
    expect(search.filesSearchState(project, '/demo/beta').includeIgnored).toBe(true);
    search.renderFilesSearch(project, ROOT, container);
    expect(pick(container, '.ws-search-ignored').classList.contains('on')).toBe(true);
  });

  test('a search handed over by another view opens with what it looks for', () => {
    search.openFilesSearch(project, { root: ROOT, include: '*.env', find: { query: 'API_KEY', isRegex: true, includeIgnored: true } });
    expect(search.filesSearchState(project, ROOT)).toMatchObject({ query: 'API_KEY', isRegex: true, includeIgnored: true, include: '*.env', showDetails: true, pending: true });
  });
});

describe('painting the summary and the results', () => {
  test('without a container, or without a summary or results element, there is nothing to draw', () => {
    const s = search.filesSearchState(project, ROOT);
    expect(() => search.paintSearchSummary(s, null)).not.toThrow();
    expect(() => search.paintSearchSummary(s, undefined)).not.toThrow();
    const bare = document.createElement('div');
    expect(() => search.paintSearchSummary(s, bare)).not.toThrow();
    expect(() => search.paintSearchResults(project, ROOT, null)).not.toThrow();
    expect(() => search.paintSearchResults(project, ROOT, bare)).not.toThrow();
    expect(bare.innerHTML).toBe('');
  });

  test('a summary element shows the text and flags an error', () => {
    const container = document.createElement('div');
    container.innerHTML = '<div class="ws-search-summary"></div>';
    const s: SearchState = { ...search.filesSearchState(project, ROOT), error: 'Bad regular expression' };
    search.paintSearchSummary(s, container);
    expect(pick(container, '.ws-search-summary').classList.contains('is-error')).toBe(true);
  });
});

describe('opening a match', () => {
  const file = { path: 'src/a.ts' };
  const match = { line: 3, column: 4, length: 2, text: 'ab', before: '', after: '' };

  test('with no row, or a row the view did not draw, nothing is picked in a list; the editor is asked for the match', async () => {
    const selectRange = vi.fn();
    h.editors.set('p1', { root: ROOT, rel: 'src/a.ts', panel: { selectRange } });
    await search.openSearchMatch(project, ROOT, file, match);
    expect(h.opened).toEqual([[project, 'src/a.ts', { root: ROOT }]]);
    expect(selectRange).toHaveBeenCalledWith(3, 4, 2);
    const stray = document.createElement('div');
    await search.openSearchMatch(project, ROOT, file, match, stray);
    expect(stray.classList.contains('selected')).toBe(true);
    const list = document.createElement('div');
    list.className = 'ws-search-results';
    const row = document.createElement('div');
    list.appendChild(row);
    await search.openSearchMatch(project, ROOT, file, match, row);
    expect(row.classList.contains('selected')).toBe(true);
  });

  test('a row of a drawn list is the one picked, with no key when the row has none', async () => {
    const container = formIn();
    const s = search.filesSearchState(project, ROOT);
    s.results = { ok: true, files: [{ path: 'src/a.ts', matches: [match] }] };
    search.paintSearchResults(project, ROOT, container);
    const list = pick(container, '.ws-search-results');
    const drawn = pick(list, '[data-key^="m:"]');
    await search.openSearchMatch(project, ROOT, file, match, drawn);
    expect(pick(list, '[data-key^="m:"]').classList.contains('selected')).toBe(true);
    const keyless = document.createElement('div');
    list.appendChild(keyless);
    await search.openSearchMatch(project, ROOT, file, match, keyless);
    expect(list.querySelector('.selected')).toBeNull();
  });

  test('an editor on another file, or none, is left alone', async () => {
    const selectRange = vi.fn();
    h.editors.set('p1', { root: ROOT, rel: 'src/other.ts', panel: { selectRange } });
    await search.openSearchMatch(project, ROOT, file, match);
    h.editors.set('p1', { root: ROOT, rel: 'src/a.ts' });
    await search.openSearchMatch(project, ROOT, file, match);
    expect(selectRange).not.toHaveBeenCalled();
  });
});

describe('the Search shortcut', () => {
  function shown(): HTMLElement {
    const viewer = document.createElement('div');
    viewer.innerHTML = '<div class="ws-body ws-body--files"><div id="ws-search"></div></div>';
    document.body.appendChild(viewer);
    const body = pick(viewer, '.ws-body--files');
    Object.defineProperty(body, 'offsetParent', { value: viewer, configurable: true });
    h.viewer = viewer;
    return body;
  }
  const press = (code: string): KeyboardEvent => {
    const event = new KeyboardEvent('keydown', { code, ctrlKey: true, shiftKey: true, cancelable: true });
    search.onFilesSearchShortcut(event);
    return event;
  };
  const editorWith = (text: string): HTMLElement => {
    const dom = document.createElement('div');
    const field = document.createElement('input');
    dom.appendChild(field);
    document.body.appendChild(dom);
    field.focus();
    h.editors.set('p1', { panel: { editorView: { dom, state: { sliceDoc: () => text, selection: { main: { from: 0, to: text.length } } } } } });
    return dom;
  };

  test('a one-line selection of the editor becomes the query; an empty one or one over several lines does not', () => {
    shown();
    editorWith('needle');
    expect(press('KeyF').defaultPrevented).toBe(true);
    const s = search.filesSearchState(project, ROOT);
    expect(s.query).toBe('needle');
    expect(s.pending).toBe(true);
    expect(s.focusOnRender).toBe(true);
    expect(h.setSide).toHaveBeenCalledWith(project, expect.anything(), 'search');
    s.query = 'kept';
    editorWith('two\nlines');
    press('KeyF');
    expect(s.query).toBe('kept');
    editorWith('');
    press('KeyF');
    expect(s.query).toBe('kept');
  });

  test('with the Search view already open it is drawn again; H adds Replace; E goes back to the Explorer', () => {
    const body = shown();
    h.side = 'search';
    press('KeyH');
    expect(search.filesSearchState(project, ROOT).showReplace).toBe(true);
    expect(body.querySelector('.ws-search-form')).not.toBeNull();
    const row = document.createElement('div');
    row.id = 'ws-files-list';
    row.innerHTML = '<div class="ws-file-row" tabindex="0"></div>';
    body.appendChild(row);
    press('KeyE');
    expect(h.setSide).toHaveBeenCalledWith(project, body, 'explorer');
    expect(document.activeElement).toBe(must(row.querySelector('.ws-file-row')));
  });

  test('anything else is ignored: no modifier, no project, a tab that is not showing', () => {
    shown();
    expect(press('KeyZ').defaultPrevented).toBe(false);
    const plain = new KeyboardEvent('keydown', { code: 'KeyF', cancelable: true });
    search.onFilesSearchShortcut(plain);
    expect(plain.defaultPrevented).toBe(false);
    h.selected = null;
    expect(press('KeyF').defaultPrevented).toBe(false);
    h.selected = project;
    h.viewer = null;
    expect(press('KeyF').defaultPrevented).toBe(false);
  });
});

describe('a replace that ran out of time', () => {
  const answer = (reply: Record<string, unknown>) => {
    (window as unknown as { api: Record<string, unknown> }).api = {
      platform: 'linux',
      searchProjectFiles: () => Promise.resolve({ ok: true, files: [] }),
      replaceInProjectFiles: () => Promise.resolve(reply),
    };
  };

  test('the notice says how much was changed and that it stopped before the end', async () => {
    const container = formIn();
    answer({ ok: true, replaced: 4, files: 2, skipped: [], timedOut: true });
    await search.replaceSearchMatches(project, ROOT, container, []);
    expect(search.filesSearchState(project, ROOT).notice).toBe('Replaced 4 occurrences in 2 files. It took too long and stopped before the end: run it again for the rest.');
  });

  test('a replace that ended says nothing of the sort', async () => {
    const container = formIn();
    answer({ ok: true, replaced: 1, files: 1, skipped: [] });
    await search.replaceSearchMatches(project, ROOT, container, []);
    expect(search.filesSearchState(project, ROOT).notice).toBe('Replaced 1 occurrence in 1 file.');
  });
});
