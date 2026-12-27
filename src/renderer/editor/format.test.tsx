// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Format Document and Format Selection: JSON formatted here with its comments kept, other files by the main process
// or the language server, the smallest change, and the keys.
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { noRects } from '../../../testing/editor/rects';
import { EditorState } from '@codemirror/state';
import type { Extension } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import { undo, history } from '@codemirror/commands';
import * as JsoncParser from 'jsonc-parser';
import type { WindowApi } from '../../common/ipc/types';
import { clearApi, setApi } from '../../../testing/editor/window-api';

type Format = typeof import('./format');
type Hook = typeof import('./lsp-hook');
type Prefs = typeof import('./prefs');
type Languages = typeof import('./languages');
type Indentation = typeof import('./indentation');

/** What the main process answers to editorFormat. */
type FormatAnswer = Awaited<ReturnType<WindowApi['editorFormat']>>;

let format: Format;
let hook: Hook;
let prefs: Prefs;
let languages: Languages;
let indentation: Indentation;
let views: EditorView[] = [];

const settle = async () => {
  for (let i = 0; i < 8; i++) await new Promise((resolve) => setTimeout(resolve, 0));
};

interface Options {
  language?: string | null;
  file?: string | null;
  readOnly?: boolean;
  extensions?: Extension[];
  indent?: { insertSpaces: boolean; size: number };
}

function open(doc: string, { language = null, file = null, readOnly = false, extensions = [], indent }: Options = {}): EditorView {
  const host = document.createElement('div');
  document.body.appendChild(host);
  const view = new EditorView({
    state: EditorState.create({
      doc,
      extensions: [prefs.editorContext.of(file ? { file } : {}), languages.languageNameField, indentation.eolField, history(), hook.languageServerSupport(), EditorState.readOnly.of(readOnly), format.formatKeymap, indent ? indentation.indentationConfig(indent) : [], ...extensions],
    }),
    parent: host,
  });
  if (language) view.dispatch({ effects: languages.setLanguageName.of(language) });
  views.push(view);
  return view;
}

const flashed = (view: EditorView) => view.dom.querySelector('.cm-ax-flash')?.textContent ?? '';

beforeEach(async () => {
  localStorage.clear();
  vi.resetModules();
  prefs = await import('./prefs');
  languages = await import('./languages');
  indentation = await import('./indentation');
  hook = await import('./lsp-hook');
  format = await import('./format');
  setApi({});
  Range.prototype.getClientRects = () => noRects();
  Range.prototype.getBoundingClientRect = () => new DOMRect();
});
afterEach(() => {
  for (const view of views) view.destroy();
  views = [];
  document.body.innerHTML = '';
  clearApi();
  vi.doUnmock('jsonc-parser');
  vi.restoreAllMocks();
});

describe('minimalChange', () => {
  test.each([
    ['same', 'same', null],
    ['', '', null],
    ['let a=1;\nlet b=2;\n', 'let a=1;\nlet b = 2;\n', { from: 14, to: 15, insert: ' = ' }],
    ['abc', 'abcd', { from: 3, to: 3, insert: 'd' }],
    ['abcd', 'abc', { from: 3, to: 4, insert: '' }],
    ['ab', 'abab', { from: 2, to: 2, insert: 'ab' }],
    ['abab', 'ab', { from: 2, to: 4, insert: '' }],
    ['xay', 'xby', { from: 1, to: 2, insert: 'b' }],
    ['', 'new', { from: 0, to: 0, insert: 'new' }],
  ])('%j to %j', (current, next, change) => {
    expect(format.minimalChange(current, next)).toEqual(change);
  });
});

describe('formatJson', () => {
  test("uses the file's indentation, keeps its comments, and its final newline", () => {
    const text = '{"a":1, // one\n"b":[1,2]}\n';
    expect(format.formatJson(text, { insertSpaces: true, size: 4 }, JsoncParser)).toBe('{\n    "a": 1, // one\n    "b": [\n        1,\n        2\n    ]\n}\n');
    expect(format.formatJson('{"a":{"b":1}}', { insertSpaces: false, size: 4 }, JsoncParser)).toBe('{\n\t"a": {\n\t\t"b": 1\n\t}\n}');
    expect(format.formatJson('{"a":1}')).toBe('{\n  "a": 1\n}');
  });

  test('formats only the range asked for', () => {
    const text = '{"keep":   1,\n"fix":{"x":2}}';
    const from = text.indexOf('"fix"');
    const out = format.formatJson(text, { range: { from, to: text.length - 1 } }, JsoncParser);
    expect(out?.startsWith('{"keep":   1,')).toBe(true);
    expect(out).toMatch(/"fix": \{\n\s+"x": 2\n\s*}/);
  });

  test('writes the line break asked for', () => {
    expect(format.formatJson('{"a":1}', { eol: '\r\n' })).toBe('{\r\n  "a": 1\r\n}');
  });

  test('without a parser there is nothing to do', () => {
    expect(format.formatJson('{}', {}, null)).toBeNull();
  });
});

describe('Format Document on JSON', () => {
  test("formats a JSON file by its language, with the editor's indentation, as one change that undo takes back", async () => {
    const view = open('{"a":1,"b":[1,2]}', { language: 'JSON', indent: { insertSpaces: true, size: 4 } });
    expect(format.formatDocument(view)).toBe(true);
    await settle();
    expect(view.state.doc.toString()).toBe('{\n    "a": 1,\n    "b": [\n        1,\n        2\n    ]\n}');
    undo(view);
    expect(view.state.doc.toString()).toBe('{"a":1,"b":[1,2]}');
  });

  test.each(['/p/a.json', '/p/a.JSONC', '/p/a.json5'])('formats %s by its name, whatever the language says', async (file) => {
    const view = open('{"a":1}', { file });
    format.formatDocument(view);
    await settle();
    expect(view.state.doc.toString()).toBe('{\n  "a": 1\n}');
  });

  test('a text already formatted is left as it is', async () => {
    const view = open('{\n  "a": 1\n}', { language: 'JSON' });
    const dispatch = vi.spyOn(view, 'dispatch');
    format.formatDocument(view);
    await settle();
    expect(dispatch).not.toHaveBeenCalled();
  });

  test("Format Selection formats the selected lines, or the cursor's line", async () => {
    const doc = '{\n"keep":   1,\n"fix":{"x":2}\n}';
    const view = open(doc, { language: 'JSON' });
    const from = doc.indexOf('"fix"');
    view.dispatch({ selection: { anchor: from, head: doc.indexOf('}\n}') + 1 } });
    expect(format.formatSelection(view)).toBe(true);
    await settle();
    expect(view.state.doc.toString()).toContain('"keep":   1,');
    expect(view.state.doc.toString()).toMatch(/"fix": \{\n\s+"x": 2/);
    const other = open(doc, { language: 'JSON' });
    other.dispatch({ selection: { anchor: doc.indexOf('"keep"') + 3 } });
    format.formatSelection(other);
    await settle();
    expect(other.state.doc.toString()).toContain('"keep": 1,');
  });

  test('a parser that fails says so', async () => {
    vi.resetModules();
    vi.doMock('jsonc-parser', () => ({
      format: () => {
        throw new Error('bad input');
      },
      applyEdits: () => '',
    }));
    prefs = await import('./prefs');
    languages = await import('./languages');
    indentation = await import('./indentation');
    hook = await import('./lsp-hook');
    format = await import('./format');
    const view = open('{', { language: 'JSON' });
    format.formatDocument(view);
    await settle();
    expect(flashed(view)).toContain('Could not format: bad input');
    expect(view.state.doc.toString()).toBe('{');
  });

  test('a text that changed meanwhile is not overwritten', async () => {
    let answer: (result: FormatAnswer) => void = () => {};
    setApi({
      editorFormat: vi.fn(
        () =>
          new Promise<FormatAnswer>((resolve) => {
            answer = resolve;
          }),
      ),
    });
    const view = open('let a=1', { file: '/p/a.js' });
    format.formatDocument(view);
    await settle();
    view.dispatch({ changes: { from: 0, insert: '// typed\n' } });
    answer({ formatted: 'let a = 1' });
    await settle();
    expect(view.state.doc.toString()).toBe('// typed\nlet a=1');
  });
});

describe('Format Document by the main process', () => {
  test('sends the file, the text, the range, the indentation and the line break; applies what comes back', async () => {
    const editorFormat = vi.fn(() => Promise.resolve({ formatted: 'let a = 1;\r\nlet b = 2;\r\n' }));
    setApi({ editorFormat });
    const view = open('let a=1;\nlet b=2;\n', { file: '/p/a.js', indent: { insertSpaces: false, size: 8 } });
    view.dispatch({ effects: indentation.setEol.of('\r\n') });
    format.formatDocument(view);
    await settle();
    expect(editorFormat).toHaveBeenCalledWith({
      filePath: '/p/a.js',
      text: 'let a=1;\nlet b=2;\n',
      range: null,
      indentation: { insertSpaces: false, size: 8 },
      eol: '\r\n',
    });
    expect(view.state.doc.toString()).toBe('let a = 1;\nlet b = 2;\n');
  });

  test("Format Selection sends the selection, or the cursor's line", async () => {
    const editorFormat = vi.fn<(request: { range: unknown }) => Promise<{ formatted: string }>>(() => Promise.resolve({ formatted: 'x' }));
    setApi({ editorFormat });
    const view = open('one\ntwo\nthree', { file: '/p/a.js' });
    view.dispatch({ selection: { anchor: 5, head: 9 } });
    format.formatSelection(view);
    view.dispatch({ selection: { anchor: 5 } });
    format.formatSelection(view);
    await settle();
    expect(editorFormat.mock.calls.map(([request]) => request.range)).toEqual([
      { from: 5, to: 9 },
      { from: 4, to: 7 },
    ]);
  });

  test.each<[string, FormatAnswer, string]>([
    ['a file that is ignored', { ignored: true, message: 'Ignored by .prettierignore' }, 'Ignored by .prettierignore'],
    ['an error with its message', { error: 'Syntax error', message: 'Syntax error at 1:1' }, 'Syntax error at 1:1'],
    ['an error without one', { error: 'x' }, 'Could not format'],
  ])('%s is said in a message', async (_name, answer, message) => {
    setApi({ editorFormat: vi.fn(() => Promise.resolve(answer)) });
    const view = open('let a=', { file: '/p/a.js' });
    format.formatDocument(view);
    await settle();
    expect(flashed(view)).toContain(message);
    expect(view.state.doc.toString()).toBe('let a=');
  });

  test.each<[string, FormatAnswer]>([
    ['no answer', null],
    ['a language it does not know', { unsupported: true }],
  ])('%s, with no server: "No formatter for <language>"', async (_name, answer) => {
    setApi({ editorFormat: vi.fn(() => Promise.resolve(answer)) });
    const view = open('x = 1', { file: '/p/a.py', language: 'Python' });
    format.formatDocument(view);
    await settle();
    expect(flashed(view)).toContain('No formatter for Python');
  });

  test('a file with no known language says "this file"', async () => {
    const view = new EditorView({ state: EditorState.create({ doc: 'x', extensions: [prefs.editorContext.of({}), format.formatKeymap] }), parent: document.body });
    views.push(view);
    format.formatDocument(view);
    await settle();
    expect(flashed(view)).toContain('No formatter for this file');
  });

  test('without a file on disk, or without the API, the editor goes straight to the server', async () => {
    const editorFormat = vi.fn();
    setApi({ editorFormat });
    const view = open('x = 1', { language: 'Python' });
    format.formatDocument(view);
    await settle();
    expect(editorFormat).not.toHaveBeenCalled();
    setApi({});
    const withFile = open('x = 1', { file: '/p/a.py', language: 'Python' });
    format.formatDocument(withFile);
    await settle();
    expect(flashed(withFile)).toContain('No formatter for Python');
    clearApi();
    const noApi = open('x = 1', { file: '/p/a.py', language: 'Python' });
    format.formatDocument(noApi);
    await settle();
    expect(flashed(noApi)).toContain('No formatter for Python');
  });
});

describe('Format Document by the language server', () => {
  async function joined(formatAnswer: boolean) {
    const addons = await import('./addons');
    const connection = { extension: [], release: vi.fn(), definitionAt: vi.fn(), rename: vi.fn(), setOpener: vi.fn(), format: vi.fn(() => Promise.resolve(formatAnswer)) };
    addons.registerLoadedAddon('lsp', { connect: () => connection });
    setApi({ lspOpen: vi.fn(() => Promise.resolve({ sessionId: 's', rootUri: 'file:///p', languageId: 'ruby' })), editorFormat: vi.fn(() => Promise.resolve({ unsupported: true })) });
    const view = open('puts 1', { file: '/p/a.rb', language: 'Ruby' });
    await settle();
    return { view, connection };
  }

  test('a language the formatter does not know is formatted by the server, with the range', async () => {
    const { view, connection } = await joined(true);
    view.dispatch({ selection: { anchor: 1, head: 3 } });
    format.formatSelection(view);
    await settle();
    expect(connection.format).toHaveBeenCalledWith(view, { from: 1, to: 3 });
    expect(flashed(view)).toBe('');
  });

  test('a server that formats nothing leaves the message', async () => {
    const { view, connection } = await joined(false);
    format.formatDocument(view);
    await settle();
    expect(connection.format).toHaveBeenCalledWith(view, null);
    expect(flashed(view)).toContain('No formatter for Ruby');
  });
});

describe('the commands and their keys', () => {
  test('a read-only editor has no format command', () => {
    const view = open('{"a":1}', { language: 'JSON', readOnly: true });
    expect(format.formatDocument(view)).toBe(false);
    expect(format.formatSelection(view)).toBe(false);
  });

  const press = (view: EditorView, init: KeyboardEventInit) => {
    const event = new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...init });
    view.contentDOM.dispatchEvent(event);
    return event;
  };

  test('Shift+Alt+F is read by its key, and formats the document', async () => {
    const view = open('{"a":1}', { language: 'JSON' });
    const event = press(view, { key: 'Ï', code: 'KeyF', altKey: true, shiftKey: true });
    expect(event.defaultPrevented).toBe(true);
    await settle();
    expect(view.state.doc.toString()).toBe('{\n  "a": 1\n}');
  });

  test('other combinations of F do not format', async () => {
    const view = open('{"a":1}', { language: 'JSON' });
    for (const init of [
      { code: 'KeyG', altKey: true, shiftKey: true },
      { code: 'KeyF', shiftKey: true },
      { code: 'KeyF', altKey: true },
      { code: 'KeyF', altKey: true, shiftKey: true, metaKey: true },
      { code: 'KeyF', altKey: true, shiftKey: true, ctrlKey: true },
    ]) {
      press(view, { key: 'x', ...init });
    }
    await settle();
    expect(view.state.doc.toString()).toBe('{"a":1}');
  });

  test('in a read-only editor Shift+Alt+F is not taken', async () => {
    const view = open('{"a":1}', { language: 'JSON', readOnly: true });
    press(view, { key: 'Ï', code: 'KeyF', altKey: true, shiftKey: true });
    await settle();
    expect(view.state.doc.toString()).toBe('{"a":1}');
  });

  test('Shift-Alt-f by the keymap, and Ctrl+K Ctrl+F for the selection', async () => {
    const view = open('{"a":1}', { language: 'JSON' });
    press(view, { key: 'f', code: 'KeyF', altKey: true, shiftKey: true });
    await settle();
    expect(view.state.doc.toString()).toBe('{\n  "a": 1\n}');
    const second = open('{"a":1}', { language: 'JSON' });
    press(second, { key: 'k', code: 'KeyK', ctrlKey: true });
    press(second, { key: 'f', code: 'KeyF', ctrlKey: true });
    await settle();
    expect(second.state.doc.toString()).toBe('{\n  "a": 1\n}');
  });
});
