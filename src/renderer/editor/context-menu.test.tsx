// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The editor's right-click menu: which entries an editor gets, what each runs, the clipboard and the right-click that
// moves the cursor. The menu itself, the language-server link, the find bars and the formatter are doubles; the editor,
// its commands and the preferences are real.
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { EditorSelection, EditorState } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import { clearApi, setApi } from '../../../testing/editor/window-api';
import { nth } from '../../../testing/nth';

const doubles = vi.hoisted(() => ({
  showEditorMenu: vi.fn<(items: MenuItem[], position: unknown) => void>(),
  openSearch: vi.fn<(view: EditorView, options?: { replace: boolean }) => void>(),
  openGotoLine: vi.fn(),
  openSymbolPicker: vi.fn(),
  goToDefinition: vi.fn(),
  renameSymbol: vi.fn(),
  findUsages: vi.fn(),
  goToImplementation: vi.fn(),
  goToTypeDeclaration: vi.fn(),
  goToSuper: vi.fn(),
  linkOf: vi.fn(),
  formatDocument: vi.fn(),
  formatSelection: vi.fn(),
}));

const asking = vi.hoisted(() => ({ can: false, open: vi.fn() }));
vi.mock('../views/agent-profiles/ask-dialog', () => ({ canAsk: () => asking.can, openAskDialog: asking.open }));
vi.mock('./menu', () => ({ showEditorMenu: doubles.showEditorMenu }));
vi.mock('./find', () => ({ openSearch: doubles.openSearch, openGotoLine: doubles.openGotoLine }));
vi.mock('./symbols', () => ({ openSymbolPicker: doubles.openSymbolPicker }));
vi.mock('./lsp-hook', () => ({ goToDefinition: doubles.goToDefinition, renameSymbol: doubles.renameSymbol, linkOf: doubles.linkOf }));
vi.mock('./navigation', () => ({ findUsages: doubles.findUsages, goToImplementation: doubles.goToImplementation, goToTypeDeclaration: doubles.goToTypeDeclaration, goToSuper: doubles.goToSuper }));
vi.mock('./format', () => ({ formatDocument: doubles.formatDocument, formatSelection: doubles.formatSelection }));

import { editorContextMenu, menuItems } from './context-menu';
import { PREFS, editorContext } from './prefs';
import type { MenuEntry, MenuItem } from './menu';
import { unchecked } from '../../../testing/stand-in';

const views: EditorView[] = [];
const clipboard = { readText: vi.fn(), writeText: vi.fn() };

interface Options {
  doc?: string;
  ranges?: [number, number][];
  readOnly?: boolean;
  editable?: boolean;
  file?: string;
}

function editorOn({ doc = 'hello world', ranges = [[0, 0]], readOnly = false, editable = true, file }: Options = {}): EditorView {
  const host = document.createElement('div');
  document.body.append(host);
  const view = new EditorView({
    doc,
    selection: EditorSelection.create(ranges.map(([anchor, head]) => EditorSelection.range(anchor, head))),
    extensions: [EditorState.allowMultipleSelections.of(true), EditorState.readOnly.of(readOnly), EditorView.editable.of(editable), editorContextMenu, ...(file ? [editorContext.of({ file })] : [])],
    parent: host,
  });
  views.push(view);
  return view;
}

const labels = (items: MenuItem[]): string[] => items.filter((item): item is MenuEntry => !!item && !item.sep).map((item) => item.label);
const entry = (items: MenuItem[], label: string): MenuEntry => {
  const found = items.find((item): item is MenuEntry => !!item && !item.sep && item.label === label);
  if (!found) throw new Error(`no entry ${label}`);
  return found;
};

beforeEach(() => {
  for (const fn of Object.values(doubles)) fn.mockReset();
  doubles.linkOf.mockReturnValue(null);
  clipboard.readText.mockReset();
  clipboard.writeText.mockReset().mockResolvedValue(undefined);
  Object.defineProperty(navigator, 'clipboard', { value: clipboard, configurable: true });
  localStorage.clear();
});

afterEach(() => {
  for (const view of views.splice(0)) view.destroy();
  document.body.replaceChildren();
  vi.restoreAllMocks();
  Reflect.deleteProperty(navigator, 'clipboard');
  clearApi();
});

describe('the entries', () => {
  test('of an editable editor that is not a file on disk', () => {
    const items = menuItems(editorOn());
    expect(labels(items)).toEqual([
      'Go to Symbol…',
      'Go to Line…',
      'Find',
      'Replace',
      'Change All Occurrences',
      'Cut',
      'Copy',
      'Paste',
      'Format Document',
      'Format Selection',
      'Toggle Line Comment',
      'Toggle Block Comment',
      'Sort Lines Ascending',
      'Sort Lines Descending',
      'Delete Duplicate Lines',
      'Join Lines',
      'Trim Trailing Whitespace',
      'Transform to Uppercase',
      'Transform to Lowercase',
      'Transform to Title Case',
      'Fold All',
      'Unfold All',
      'Minimap',
      'Sticky Scroll',
      'Show Whitespace',
      'Usages',
      'Vim Mode',
    ]);
  });

  test('a preference the editor does not have has no entry', () => {
    const vim = PREFS.get('vim');
    PREFS.delete('vim');
    try {
      expect(labels(menuItems(editorOn()))).not.toContain('Vim Mode');
    } finally {
      if (vim) PREFS.set('vim', vim);
    }
  });

  test('of a read-only editor: no editing entry', () => {
    for (const options of [{ readOnly: true }, { editable: false }]) {
      const items = menuItems(editorOn(options));
      expect(labels(items)).toEqual(['Go to Symbol…', 'Go to Line…', 'Find', 'Change All Occurrences', 'Copy', 'Fold All', 'Unfold All', 'Minimap', 'Sticky Scroll', 'Show Whitespace', 'Usages', 'Vim Mode']);
    }
  });

  test('of a file on disk: Go to Definition, and Rename Symbol only when the language server can', () => {
    const file = '/tmp/example.ts';
    expect(labels(menuItems(editorOn({ file })))[0]).toBe('Go to Definition');
    expect(labels(menuItems(editorOn({ file }))).includes('Rename Symbol')).toBe(false);

    doubles.linkOf.mockReturnValue({});
    expect(labels(menuItems(editorOn({ file }))).includes('Rename Symbol')).toBe(false);
    doubles.linkOf.mockReturnValue({ connection: { canRename: () => false } });
    expect(labels(menuItems(editorOn({ file }))).includes('Rename Symbol')).toBe(false);
    doubles.linkOf.mockReturnValue({ connection: { canRename: () => true } });
    const items = menuItems(editorOn({ file }));
    expect(labels(items).slice(0, 6)).toEqual(['Go to Definition', 'Find Usages', 'Go to Implementation', 'Go to Type Declaration', 'Go to What It Implements', 'Rename Symbol']);
    expect(labels(menuItems(editorOn()))).not.toContain('Find Usages');
    const readOnly = menuItems(editorOn({ file, readOnly: true }));
    expect(labels(readOnly).includes('Rename Symbol')).toBe(false);

    const view = editorOn({ file });
    entry(menuItems(view), 'Go to Definition').run();
    expect(doubles.goToDefinition).toHaveBeenCalledWith(view);
    doubles.linkOf.mockReturnValue({ connection: { canRename: () => true } });
    entry(menuItems(view), 'Rename Symbol').run();
    expect(doubles.renameSymbol).toHaveBeenCalledWith(view);
  });

  test.each([
    ['Find Usages', 'findUsages'],
    ['Go to Implementation', 'goToImplementation'],
    ['Go to Type Declaration', 'goToTypeDeclaration'],
    ['Go to What It Implements', 'goToSuper'],
  ] as const)('%s runs its command; the type needs a language server', (label, command) => {
    const view = editorOn({ file: '/tmp/example.ts' });
    expect(labels(menuItems(view)).includes(label)).toBe(command !== 'goToTypeDeclaration');
    doubles.linkOf.mockReturnValue({ connection: { canRename: () => false } });
    entry(menuItems(view), label).run();
    expect(doubles[command]).toHaveBeenCalledWith(view);
  });

  test('show the keys of the platform: Ctrl on Linux, the command key on a Mac', () => {
    const items = menuItems(editorOn());
    expect(entry(items, 'Find').hint).toBe('Ctrl+F');
    expect(entry(items, 'Replace').hint).toBe('Ctrl+H');
    expect(entry(items, 'Join Lines').hint).toBe('');
    vi.spyOn(navigator, 'platform', 'get').mockReturnValue('MacIntel');
    const mac = menuItems(editorOn());
    expect(entry(mac, 'Find').hint).toBe('⌘F');
    expect(entry(mac, 'Join Lines').hint).toBe('⌃J');
  });

  test('disable Cut and Copy while nothing is selected, and tick the preferences that are on', () => {
    const none = menuItems(editorOn());
    expect(entry(none, 'Cut').disabled).toBe(true);
    expect(entry(none, 'Copy').disabled).toBe(true);
    const some = menuItems(editorOn({ ranges: [[0, 5]] }));
    expect(entry(some, 'Cut').disabled).toBe(false);
    expect(entry(some, 'Copy').disabled).toBe(false);
    expect(entry(some, 'Minimap').checked).toBe(true);
    expect(entry(some, 'Show Whitespace').checked).toBe(false);
    entry(some, 'Show Whitespace').run();
    expect(entry(menuItems(editorOn()), 'Show Whitespace').checked).toBe(true);
  });
});

describe('what the entries run', () => {
  test('the symbol picker, go to line, find and replace of the bars', () => {
    const view = editorOn();
    const items = menuItems(view);
    entry(items, 'Go to Symbol…').run();
    entry(items, 'Go to Line…').run();
    entry(items, 'Find').run();
    entry(items, 'Replace').run();
    expect(doubles.openSymbolPicker).toHaveBeenCalledWith(view);
    expect(doubles.openGotoLine).toHaveBeenCalledWith(view);
    expect(doubles.openSearch.mock.calls).toEqual([[view], [view, { replace: true }]]);
  });

  test('Change All Occurrences selects every occurrence of the word', () => {
    const view = editorOn({ doc: 'foo bar foo', ranges: [[1, 1]] });
    entry(menuItems(view), 'Change All Occurrences').run();
    expect(view.state.selection.ranges).toHaveLength(2);
  });

  test('the formatters', () => {
    const view = editorOn();
    const items = menuItems(view);
    entry(items, 'Format Document').run();
    entry(items, 'Format Selection').run();
    expect(doubles.formatDocument).toHaveBeenCalledWith(view);
    expect(doubles.formatSelection).toHaveBeenCalledWith(view);
  });

  test("the commands on lines and on case, on the editor's text", () => {
    const run = (doc: string, label: string, ranges: [number, number][] = [[0, doc.length]]) => {
      const view = editorOn({ doc, ranges });
      entry(menuItems(view), label).run();
      return view.state.doc.toString();
    };
    expect(run('b\na\nc', 'Sort Lines Ascending')).toBe('a\nb\nc');
    expect(run('b\na\nc', 'Sort Lines Descending')).toBe('c\nb\na');
    expect(run('a\na\nb', 'Delete Duplicate Lines')).toBe('a\nb');
    expect(run('a\nb', 'Join Lines')).toBe('a b');
    expect(run('a  \nb\t', 'Trim Trailing Whitespace')).toBe('a\nb');
    expect(run('hello world', 'Transform to Uppercase')).toBe('HELLO WORLD');
    expect(run('HELLO World', 'Transform to Lowercase')).toBe('hello world');
    expect(run('hello world', 'Transform to Title Case')).toBe('Hello World');
  });

  test('the comments, and folding, run on the editor with no language', () => {
    const view = editorOn({ doc: 'text' });
    const items = menuItems(view);
    for (const label of ['Toggle Line Comment', 'Toggle Block Comment', 'Fold All', 'Unfold All']) entry(items, label).run();
    expect(view.state.doc.toString()).toBe('text');
  });
});

describe('the clipboard', () => {
  test('Copy writes the selected text, the ranges joined by a line break, through the app when it has the API', () => {
    const view = editorOn({
      doc: 'one two three',
      ranges: [
        [0, 3],
        [8, 13],
      ],
    });
    entry(menuItems(view), 'Copy').run();
    expect(clipboard.writeText).toHaveBeenCalledWith('one\nthree');
    const writeClipboard = vi.fn(() => Promise.resolve());
    setApi({ writeClipboard });
    entry(menuItems(view), 'Copy').run();
    expect(writeClipboard).toHaveBeenCalledWith('one\nthree');
    expect(clipboard.writeText).toHaveBeenCalledTimes(1);
    setApi({});
    entry(menuItems(view), 'Copy').run();
    expect(clipboard.writeText).toHaveBeenCalledTimes(2);
  });

  test('Cut copies and deletes the selection, and does nothing without one', () => {
    const view = editorOn({ doc: 'one two', ranges: [[0, 4]] });
    entry(menuItems(view), 'Cut').run();
    expect(clipboard.writeText).toHaveBeenCalledWith('one ');
    expect(view.state.doc.toString()).toBe('two');
    const empty = editorOn({ doc: 'one two' });
    entry(menuItems(empty), 'Cut').run();
    expect(empty.state.doc.toString()).toBe('one two');
    expect(clipboard.writeText).toHaveBeenCalledTimes(1);
  });

  test('Paste puts the clipboard text in place of the selection', async () => {
    const view = editorOn({ doc: 'one two', ranges: [[0, 3]] });
    clipboard.readText.mockResolvedValue('1');
    await entry(menuItems(view), 'Paste').run();
    expect(view.state.doc.toString()).toBe('1 two');
  });

  test('Paste does nothing when the clipboard is empty or cannot be read', async () => {
    const view = editorOn({ doc: 'abc' });
    clipboard.readText.mockResolvedValue('');
    await entry(menuItems(view), 'Paste').run();
    clipboard.readText.mockRejectedValue(new Error('denied'));
    await entry(menuItems(view), 'Paste').run();
    expect(view.state.doc.toString()).toBe('abc');
  });
});

describe('a right-click', () => {
  function rightClick(view: EditorView, pos: number | null, at = { clientX: 12, clientY: 34 }): MouseEvent {
    vi.spyOn(view, 'posAtCoords').mockReturnValue(pos);
    const event = new MouseEvent('contextmenu', { bubbles: true, cancelable: true, ...at });
    view.contentDOM.dispatchEvent(event);
    return event;
  }

  test('opens the menu where it was made, and moves the cursor there when it is outside the selection', () => {
    const view = editorOn({ doc: 'hello world', ranges: [[0, 2]] });
    const event = rightClick(view, 8);
    expect(event.defaultPrevented).toBe(true);
    expect(view.state.selection.main.head).toBe(8);
    expect(doubles.showEditorMenu).toHaveBeenCalledTimes(1);
    const [items, position] = nth(doubles.showEditorMenu.mock.calls, 0);
    expect(position).toEqual({ x: 12, y: 34 });
    expect(labels(items)).toContain('Find');
  });

  test('leaves the selection when the click is inside it, or on no position at all', () => {
    const view = editorOn({ doc: 'hello world', ranges: [[0, 5]] });
    rightClick(view, 3);
    expect(view.state.selection.main.to).toBe(5);
    rightClick(view, 5);
    expect(view.state.selection.main.to).toBe(5);
    rightClick(view, null);
    expect(view.state.selection.main.from).toBe(0);
    expect(doubles.showEditorMenu).toHaveBeenCalledTimes(3);
  });
});

describe('Ask an agent', () => {
  const ask = (items: readonly unknown[]) => items.find((item) => (Object(item) as { label?: string }).label === 'Ask an agent…');

  const pressAsk = (view: EditorView): void => {
    const entry = unchecked<{ run: () => void }>(ask(menuItems(view)));
    entry.run();
  };

  afterEach(() => {
    asking.can = false;
  });

  test('takes the selected text, with the file it is from', () => {
    asking.can = true;
    pressAsk(editorOn({ ranges: [[0, 5]], file: '/tmp/example.ts' }));
    expect(asking.open).toHaveBeenCalledWith({ selection: 'hello', filePath: '/tmp/example.ts' });
    pressAsk(editorOn({ ranges: [[6, 11]] }));
    expect(asking.open).toHaveBeenLastCalledWith({ selection: 'world' });
  });

  test('is not there without a selection, or in a window that cannot ask', () => {
    expect(ask(menuItems(editorOn({ ranges: [[0, 5]] })))).toBeUndefined();
    asking.can = true;
    expect(ask(menuItems(editorOn()))).toBeUndefined();
  });
});
