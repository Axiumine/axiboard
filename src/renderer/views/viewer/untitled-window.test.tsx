// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A new untitled file's window (untitled-window.tsx, file-window.tsx): what is
// typed or pasted is in no file until it is saved where the dialog says; then
// the window is that file's editor. Closing it with text asks first.
import { act } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { bindPageVendors } from '../../app/page-vendors';
import { resetKeymapForTests } from '../../app/keymap/keymap';
import { startFileWindow } from './file-window';
import { byId, callsOf, first, must } from '../../../../testing/must';
import { unchecked } from '../../../../testing/stand-in';

interface FakeView {
  options: Record<string, unknown>;
  text: string;
  focused: number;
  destroyed: boolean;
  dom: HTMLElement;
  state: unknown;
  dispatch: ReturnType<typeof vi.fn>;
  focus(): void;
  destroy(): void;
}

let made: FakeView[];
let closeAsked: () => void;
const openSearch = vi.fn();
const api = {
  platform: 'darwin',
  saveUntitledFile: vi.fn(),
  setUntitledDirty: vi.fn(),
  answerUntitledClose: vi.fn(),
  acknowledgeUntitledClose: vi.fn(),
  confirmUnsavedChanges: vi.fn(),
  writeClipboard: vi.fn(),
  onUntitledCloseAsked: (callback: () => void) => {
    closeAsked = callback;
    return () => {};
  },
  readFileForPanel: vi.fn(),
  getFileChangeBase: vi.fn(() => Promise.resolve({ base: null })),
  watchFile: vi.fn(),
  unwatchFile: vi.fn(),
  onFileChanged: vi.fn(),
  onDraftChanged: vi.fn(),
  getDraft: vi.fn(() => null),
  setDraft: vi.fn(() => ({ ok: true })),
  removeDraft: vi.fn(),
  getLanguageServers: vi.fn(() => Promise.resolve({})),
};

/** A document as the viewer reads one, for text of one or more lines. */
function docOf(text: string) {
  const lines = text.split('\n');
  const line = (number: number) => {
    const from = lines.slice(0, number - 1).join('\n').length + (number > 1 ? 1 : 0);
    const length = lines[number - 1]?.length ?? 0;
    return { number, from, to: from + length, length };
  };
  return { length: text.length, lines: lines.length, toString: () => text, line, lineAt: (at: number) => line(text.slice(0, at).split('\n').length) };
}

function makeEditor(parent: Element, options: { doc?: string } & Record<string, unknown>): FakeView {
  const dom = document.createElement('div');
  parent.appendChild(dom);
  const view: FakeView = {
    options,
    text: options.doc ?? '',
    focused: 0,
    destroyed: false,
    dom,
    dispatch: vi.fn(),
    get state() {
      return { doc: docOf(view.text), selection: { main: { head: view.text.length } } };
    },
    focus() {
      view.focused += 1;
    },
    destroy() {
      view.destroyed = true;
      dom.remove();
    },
  };
  made.push(view);
  return view;
}

/** The editor on show (mounting in a test makes each one twice: StrictMode). */
const shown = (): FakeView => unchecked<FakeView>(made.at(-1));

/** What the user types or pastes: the whole text now. */
function write(text: string): void {
  const view = shown();
  view.text = text;
  act(() => {
    unchecked<(update: unknown) => void>(view.options['onChange'])({ state: view.state });
  });
}

const settle = () =>
  act(async () => {
    await new Promise((resolve) => {
      setTimeout(resolve, 0);
    });
  });
const button = (title: string) => must(document.querySelector<HTMLButtonElement>(`.viewer-toolbar button[title="${title}"]`));
const save = async () => {
  act(() => {
    button('Save changes').click();
  });
  await settle();
};

beforeEach(async () => {
  made = [];
  vi.clearAllMocks();
  localStorage.clear();
  localStorage.setItem('viewerFontStep', '2');
  vi.stubGlobal('alert', vi.fn());
  Object.assign(window, { api });
  bindPageVendors(() => ({
    createCodeEditor: makeEditor,
    createEditableViewer: (parent: Element, doc: string, filename: string, options: Record<string, unknown> = {}) => makeEditor(parent, { doc, filename, ...options }),
    cmGetText: (view: FakeView) => view.text,
    cmOpenSearch: openSearch,
  }));
  history.replaceState(null, '', '/file-window.html?untitled=Untitled-1');
  document.body.innerHTML = '<div id="file-window"></div><button id="tool-window-pin"></button>';
  await act(async () => {
    await startFileWindow();
  });
});

afterEach(() => {
  resetKeymapForTests();
  bindPageVendors(null);
  vi.unstubAllGlobals();
});

test("an empty Markdown editor, ready to paste in, with the app's toolbar and pin", () => {
  expect(document.title).toBe('Untitled-1');
  expect(document.querySelector('.viewer-toolbar-title')).toHaveTextContent('Untitled-1');
  expect(shown().options).toMatchObject({ doc: '', filename: 'Untitled-1.md', wrap: true });
  expect(shown().options).not.toHaveProperty('file');
  expect(shown().focused).toBe(1);
  expect(document.querySelector('.viewer-toolbar-controls #tool-window-pin')).not.toBeNull();
  expect(byId('file-window').style.getPropertyValue('--viewer-font-step')).toBe('2');
  expect(api.readFileForPanel).not.toHaveBeenCalled();
});

test('main knows whether there is text to lose, and no copy of it is written', () => {
  const dot = first(document, '.viewer-toolbar-dirty');
  expect(dot.hidden).toBe(true);
  write('a');
  write('ab');
  expect(dot.hidden).toBe(false);
  write('');
  expect(dot.hidden).toBe(true);
  expect(callsOf(api.setUntitledDirty)).toEqual([[true], [false]]);
  expect(api.setDraft).not.toHaveBeenCalled();
});

test('the toolbar finds in the text and copies it', () => {
  write('hello');
  act(() => {
    button('Find and replace (Ctrl+F)').click();
  });
  expect(openSearch).toHaveBeenCalledWith(shown());
  act(() => {
    button('Copy raw content').click();
  });
  expect(api.writeClipboard).toHaveBeenCalledWith('hello');
});

test("saved, the window is the file's editor, where the cursor was, and stays in the editor", async () => {
  localStorage.setItem('markdownPreviewMode', 'true');
  write('# Title\nbody');
  const untitled = shown();
  api.saveUntitledFile.mockResolvedValue({ ok: true, filePath: '/work/notes.md' });
  api.readFileForPanel.mockResolvedValue({ ok: true, content: '# Title\nbody' });
  await save();
  expect(api.saveUntitledFile).toHaveBeenCalledWith('# Title\nbody');
  expect(untitled.destroyed).toBe(true);
  expect(shown()).not.toBe(untitled);
  expect(shown().options).toMatchObject({ doc: '# Title\nbody', file: '/work/notes.md' });
  expect(shown().dispatch).toHaveBeenCalledWith({ selection: { anchor: 12 }, scrollIntoView: true });
  expect(shown().focused).toBe(1);
  expect(document.title).toBe('notes.md');
  expect(location.search).toBe('?file=%2Fwork%2Fnotes.md');
  expect(document.querySelectorAll('.viewer-toolbar')).toHaveLength(1);
  expect(document.querySelector('.viewer-toolbar-path')).toHaveTextContent('/work/notes.md');
  expect(document.querySelector('.viewer-toolbar-controls #tool-window-pin')).not.toBeNull();
  // The choice of preview for other files is the user's: this did not change it.
  expect(localStorage.getItem('markdownPreviewMode')).toBe('true');
});

test('Cmd/Ctrl+S saves from the editor and from the toolbar, one dialog at a time', async () => {
  let picked: (result: unknown) => void = () => {};
  api.saveUntitledFile.mockImplementation(
    () =>
      new Promise((resolve) => {
        picked = resolve;
      }),
  );
  act(() => {
    shown().dom.dispatchEvent(new CustomEvent('cm-save', { bubbles: true }));
  });
  const press = (over: KeyboardEventInit) =>
    act(() => {
      document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 's', bubbles: true, cancelable: true, ...over }));
    });
  press({ metaKey: true });
  expect(api.saveUntitledFile).toHaveBeenCalledTimes(1);
  picked({ canceled: true });
  await settle();
  press({});
  press({ metaKey: true, shiftKey: true });
  press({ ctrlKey: true });
  api.platform = 'linux';
  press({ metaKey: true });
  expect(api.saveUntitledFile).toHaveBeenCalledTimes(1);
  press({ ctrlKey: true });
  expect(api.saveUntitledFile).toHaveBeenCalledTimes(2);
  picked({ canceled: true });
  await settle();
  api.platform = 'darwin';
  expect(shown().destroyed).toBe(false);
});

test('a file that cannot be written says why, and the text stays', async () => {
  write('text');
  api.saveUntitledFile.mockResolvedValue({ ok: false, error: 'EACCES: permission denied' });
  await save();
  expect(window.alert).toHaveBeenCalledWith('EACCES: permission denied');
  expect(shown().destroyed).toBe(false);
});

test.each([
  ['cancel', null, [[false]]],
  ['discard', null, [[true]]],
  ['save', { ok: true, filePath: '/work/notes.md' }, [[true]]],
  ['save', { canceled: true }, [[false]]],
])('closing with text: %s answers %j as it should', async (choice, saved, answers) => {
  write('text');
  api.confirmUnsavedChanges.mockResolvedValue(choice);
  if (saved) api.saveUntitledFile.mockResolvedValue(saved);
  const untitled = shown();
  closeAsked();
  await settle();
  expect(api.confirmUnsavedChanges).toHaveBeenCalledWith('Untitled-1');
  expect(api.acknowledgeUntitledClose).toHaveBeenCalledTimes(1);
  expect(callsOf(api.answerUntitledClose)).toEqual(answers);
  expect(api.saveUntitledFile).toHaveBeenCalledTimes(saved ? 1 : 0);
  // The window is going: it does not become the file's editor first.
  expect(shown()).toBe(untitled);
});

test('the page says it got the question before the user has answered it', () => {
  write('text');
  api.confirmUnsavedChanges.mockReturnValue(new Promise(() => {}));
  closeAsked();
  expect(api.acknowledgeUntitledClose).toHaveBeenCalledTimes(1);
  expect(api.answerUntitledClose).not.toHaveBeenCalled();
});
