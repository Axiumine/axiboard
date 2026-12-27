// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Go to Symbol: the symbols read from the syntax tree of each language and from the lines of the ones without one,
// how a query ranks them, and the list that opens over the editor.
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { noRects } from '../../../testing/editor/rects';
import { EditorState } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import { getLanguageExt, languageNameField, languageName, setLanguageName } from './languages';
import { documentSymbols, filterSymbols, matchScore, openSymbolPicker, symbolKeymap } from './symbols';
import { must } from '../../../testing/must';
import { nth } from '../../../testing/nth';

type DocumentSymbol = ReturnType<typeof documentSymbols>[number];

/** The picker an editor's element keeps (an expando property of the element), when it has one. */
function keptPicker(view: EditorView): { isOpen(): boolean } | undefined {
  const kept: unknown = Reflect.get(must(view.dom.parentElement), '_cmSymbolPicker');
  return isPicker(kept) ? kept : undefined;
}

function isPicker(value: unknown): value is { isOpen(): boolean } {
  return typeof value === 'object' && value !== null && 'isOpen' in value && typeof value.isOpen === 'function';
}

/** The state of a file `name` holding `doc`, in its language (its name known to the state). */
function fileState(name: string, doc: string): EditorState {
  const base = EditorState.create({ doc, extensions: [languageNameField, getLanguageExt(name)] });
  return base.update({ effects: setLanguageName.of(languageName(name)) }).state;
}

/** `[name, kind]` of every symbol, to compare. */
const brief = (symbols: DocumentSymbol[]) => symbols.map((s) => [s.name, s.kind]);

describe('the symbols of code', () => {
  test('JavaScript: classes, functions, methods and the variables that hold a function or a class', () => {
    const doc = ['class Shape {', '  area() { return 1; }', '  handler = () => 2;', '}', 'function draw() {}', 'const make = () => {};', 'const Maker = class {};', 'const plain = 1;', 'let a = 1, b = function () {};', 'var skipped;'].join('\n');
    const symbols = documentSymbols(fileState('a.js', doc));
    expect(brief(symbols)).toEqual([
      ['Shape', 'class'],
      ['area', 'method'],
      ['handler', 'function'],
      ['draw', 'function'],
      ['make', 'function'],
      ['Maker', 'class'],
      ['b', 'function'],
    ]);
    expect(symbols[1]).toMatchObject({ container: 'Shape', depth: 1 });
    expect(symbols[3]).toMatchObject({ container: '', depth: 0 });
    expect(nth(symbols, 0).from).toBe(0);
  });

  test('TypeScript: interfaces, types and enums, and what is nested inside a function', () => {
    const doc = 'interface Point { x: number }\ntype Id = string;\nenum Color { Red }\nfunction outer() {\n  function inner() {}\n}\n';
    const symbols = documentSymbols(fileState('a.ts', doc));
    expect(brief(symbols)).toEqual([
      ['Point', 'interface'],
      ['Id', 'type'],
      ['Color', 'enum'],
      ['outer', 'function'],
      ['inner', 'function'],
    ]);
    expect(symbols[4]).toMatchObject({ container: 'outer', depth: 1 });
  });

  test('a class or function with no name is no symbol', () => {
    const symbols = documentSymbols(fileState('a.js', 'export default class {}\nexport default function () {}\nfunction named() {}'));
    expect(brief(symbols)).toEqual([['named', 'function']]);
  });

  test('Python: classes and functions', () => {
    const symbols = documentSymbols(fileState('a.py', 'class A:\n    def run(self):\n        pass\n\ndef main():\n    pass\n'));
    expect(brief(symbols)).toEqual([
      ['A', 'class'],
      ['run', 'function'],
      ['main', 'function'],
    ]);
    expect(nth(symbols, 1).container).toBe('A');
  });

  test('Rust: structs, enums, traits, impls, functions and modules', () => {
    const doc = 'struct S;\nenum E { A }\ntrait T {}\nimpl S { fn go(&self) {} }\nfn main() {}\nmod m {}\n';
    const symbols = documentSymbols(fileState('a.rs', doc));
    expect(brief(symbols)).toEqual([
      ['S', 'struct'],
      ['E', 'enum'],
      ['T', 'interface'],
      ['S', 'class'],
      ['go', 'function'],
      ['main', 'function'],
      ['m', 'module'],
    ]);
  });

  test('Go: functions, methods and types', () => {
    const symbols = documentSymbols(fileState('a.go', 'package p\n\ntype T struct{}\n\nfunc (t T) Run() {}\n\nfunc main() {}\n'));
    expect(brief(symbols)).toEqual([
      ['T', 'type'],
      ['Run', 'method'],
      ['main', 'function'],
    ]);
  });

  test('C++: classes, structs, namespaces and functions, looked into their declarators', () => {
    const doc = 'namespace ns {\nclass K { public: void run(); };\nstruct P {};\n}\nint main() { return 0; }\nint ns::K::run2() { return 1; }\n';
    const symbols = documentSymbols(fileState('a.cpp', doc));
    const names = symbols.map((s) => s.name);
    expect(names).toEqual(expect.arrayContaining(['ns', 'K', 'P', 'main']));
    expect(symbols.find((s) => s.name === 'main')?.kind).toBe('function');
    expect(symbols.find((s) => s.name === 'ns')?.kind).toBe('module');
  });

  test('C++: a function whose name is not in its declarator is no symbol', () => {
    const symbols = documentSymbols(fileState('a.cpp', 'void (*fp)(int) { }\nint (f)(int) {}\nint named() { return 1; }\n'));
    expect(brief(symbols)).toEqual([['named', 'function']]);
  });
});

describe('the symbols of text and data', () => {
  test('Markdown: the headings, at their level, ATX or underlined, without their hashes', () => {
    const doc = '# One\n\n## Two ##\n\nThree\n=====\n\nFour\n-----\n\n#\n\n### Deep\n';
    const symbols = documentSymbols(fileState('a.md', doc));
    expect(symbols.map((s) => [s.name, s.depth])).toEqual([
      ['One', 0],
      ['Two', 1],
      ['Three', 0],
      ['Four', 1],
      ['Deep', 2],
    ]);
    expect(symbols.every((s) => s.kind === 'heading')).toBe(true);
  });

  test('JSON: the keys of the top object only', () => {
    const symbols = documentSymbols(fileState('a.json', '{"name": "x", "nested": {"inner": 1}, "list": [{"deep": 2}]}'));
    expect(brief(symbols)).toEqual([
      ['name', 'key'],
      ['nested', 'key'],
      ['list', 'key'],
    ]);
    expect(documentSymbols(fileState('a.json', '[{"a": 1}]'))).toEqual([]);
    expect(brief(documentSymbols(fileState('a.json', '{ : 1, "b": 2 }')))).toEqual([
      ['', 'key'],
      ['b', 'key'],
    ]);
  });

  test('YAML: the keys of the top mapping only', () => {
    const symbols = documentSymbols(fileState('a.yaml', 'name: x\nnested:\n  inner: 1\nlist:\n  - a: 1\n'));
    expect(brief(symbols)).toEqual([
      ['name', 'key'],
      ['nested', 'key'],
      ['list', 'key'],
    ]);
    expect(brief(documentSymbols(fileState('a.yaml', ': value\na: 1\n')))).toEqual([['a', 'key']]);
  });

  test('CSS: the rules by their selectors, a rule inside a rule inside its container', () => {
    const doc = 'a  >  b,\n.c {\n  color: red;\n}\n@media print {\n  .d { margin: 0 }\n}\n{ color: blue }\n';
    const symbols = documentSymbols(fileState('a.css', doc));
    expect(symbols.map((s) => [s.name, s.kind])).toEqual(
      expect.arrayContaining([
        ['a > b, .c', 'selector'],
        ['.d', 'selector'],
      ]),
    );
    expect(symbols.some((s) => s.name === '')).toBe(false);
  });

  test('a rule at the end of a nest is a sibling, not a child, of the one before', () => {
    const symbols = documentSymbols(fileState('a.css', '.a { .b { x: 1 } }\n.c { y: 2 }\n'));
    expect(symbols.find((s) => s.name === '.c')).toMatchObject({ container: '', depth: 0 });
  });
});

describe('the symbols of languages read by lines', () => {
  test('Shell: functions, with or without the keyword', () => {
    const symbols = documentSymbols(fileState('run.sh', 'build() {\n  echo\n}\nfunction deploy {\n  echo\n}\nfunction clean() {\n}\necho done\n'));
    expect(brief(symbols)).toEqual([
      ['build', 'function'],
      ['deploy', 'function'],
      ['clean', 'function'],
    ]);
  });

  test('TOML: tables and arrays of tables', () => {
    const symbols = documentSymbols(fileState('a.toml', '[package]\nname = "x"\n[[bin]]\n[ deps.dev ]\n'));
    expect(brief(symbols)).toEqual([
      ['package', 'module'],
      ['bin', 'module'],
      ['deps.dev', 'module'],
    ]);
  });

  test('Dockerfile: the stages, by their name or by their whole line', () => {
    const symbols = documentSymbols(fileState('Dockerfile', 'FROM node:20 AS build\nRUN x\nFROM nginx\nfrom alpine as final\n'));
    expect(brief(symbols)).toEqual([
      ['build', 'module'],
      ['FROM nginx', 'module'],
      ['final', 'module'],
    ]);
  });

  test('Diff: the files', () => {
    const symbols = documentSymbols(fileState('a.diff', '--- a/x.js\n+++ b/x.js\n@@ -1 +1 @@\n-a\n+b\n+++ c/y.js\n'));
    expect(brief(symbols)).toEqual([
      ['x.js', 'file'],
      ['c/y.js', 'file'],
    ]);
  });

  test('a language with no rule has no symbols, and neither does an editor that does not know its language', () => {
    expect(documentSymbols(fileState('a.sql', 'select 1'))).toEqual([]);
    expect(documentSymbols(EditorState.create({ doc: 'plain' }))).toEqual([]);
  });

  test('a line that matches a rule with no name is skipped', () => {
    expect(documentSymbols(fileState('Dockerfile', 'FROM'))).toEqual([]);
  });
});

describe('a parse that is not finished', () => {
  test('takes the tree there is, and does not wait', () => {
    const doc = Array.from({ length: 40000 }, (_, i) => `function f${i}() { return ${i}; }`).join('\n');
    const symbols = documentSymbols(fileState('big.js', doc), { timeout: 0 });
    expect(Array.isArray(symbols)).toBe(true);
    expect(symbols.length).toBeLessThanOrEqual(40000);
  });
});

describe('matchScore and filterSymbols', () => {
  test.each([
    ['anything', '', 0],
    ['render', 'ren', 1000 - 6],
    ['Render', 'REN', 1000 - 6],
    ['prerender', 'ren', 500 - 3],
    ['readEnv', 'ren', 100 - 7],
    ['xyz', 'abc', -1],
    ['ab', 'abc', -1],
  ])('%s against %j scores %i', (name, query, score) => {
    expect(matchScore(name, query)).toBe(score);
  });

  const symbols = (...names: string[]): DocumentSymbol[] => names.map((name, i) => ({ name, kind: 'function', from: i * 10, depth: 0, container: '' }));

  test("an empty query keeps every symbol in the document's order", () => {
    const all = symbols('b', 'a');
    expect(filterSymbols(all, '')).toBe(all);
  });

  test("a query keeps the ones it matches, best first, the document's order among equals", () => {
    const found = filterSymbols(symbols('xrender', 'render', 'other', 'readEnvironment', 'renderAll', 'again render'), 'ren');
    expect(found.map((s) => s.name)).toEqual(['render', 'renderAll', 'xrender', 'again render', 'readEnvironment']);
    expect(filterSymbols(symbols('same', 'same'), 'sam').map((s) => s.from)).toEqual([0, 10]);
  });
});

describe('the list of symbols', () => {
  let views: EditorView[] = [];
  const DOC = 'class Box {\n  open() {}\n  close() {}\n}\nfunction main() {}\n';

  beforeEach(() => {
    Range.prototype.getClientRects = () => noRects();
    Range.prototype.getBoundingClientRect = () => new DOMRect();
  });
  afterEach(() => {
    for (const view of views) view.destroy();
    views = [];
    document.body.innerHTML = '';
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  function editor(name = 'a.js', doc = DOC): EditorView {
    const host = document.createElement('div');
    document.body.appendChild(host);
    const base = fileState(name, doc);
    const view = new EditorView({ state: EditorState.create({ doc, extensions: [languageNameField, getLanguageExt(name), symbolKeymap], selection: base.selection }), parent: host });
    view.dispatch({ effects: setLanguageName.of(languageName(name)) });
    views.push(view);
    return view;
  }

  const picker = (view: EditorView) => view.dom.parentElement?.querySelector<HTMLElement>('.cm-symbol-picker');
  const input = (view: EditorView) => picker(view)?.querySelector<HTMLInputElement>('input');
  const rows = (view: EditorView) => [...(picker(view)?.querySelectorAll<HTMLElement>('.cm-symbol-row') ?? [])];
  const names = (view: EditorView) => rows(view).map((row) => row.querySelector('.cm-symbol-name')?.textContent);
  const activeRow = (view: EditorView) => rows(view).findIndex((row) => row.classList.contains('active'));
  const key = (view: EditorView, name: string) => {
    const event = new KeyboardEvent('keydown', { key: name, bubbles: true, cancelable: true });
    input(view)?.dispatchEvent(event);
    return event;
  };
  const type = (view: EditorView, text: string) => {
    const field = input(view);
    if (!field) throw new Error('no input');
    field.value = text;
    field.dispatchEvent(new Event('input', { bubbles: true }));
  };

  test('opens over the editor with every symbol, indented by its depth, with its kind and its container', () => {
    const view = editor();
    expect(openSymbolPicker(view)).toBe(true);
    expect(picker(view)?.style.display).toBe('flex');
    expect(names(view)).toEqual(['Box', 'open', 'close', 'main']);
    expect(nth(rows(view), 1).style.paddingLeft).toBe('20px');
    expect(nth(rows(view), 0).style.paddingLeft).toBe('8px');
    expect(nth(rows(view), 1).querySelector('.cm-symbol-kind')?.textContent).toBe('m');
    expect(nth(rows(view), 1).querySelector('.cm-symbol-container')?.textContent).toBe('Box');
    expect(nth(rows(view), 0).querySelector('.cm-symbol-container')).toBeNull();
    expect(document.activeElement).toBe(input(view));
    const kept = keptPicker(view);
    expect(kept?.isOpen()).toBe(true);
    key(view, 'Escape');
    expect(kept?.isOpen()).toBe(false);
  });

  test('starts on the symbol the cursor is in', () => {
    const view = editor();
    view.dispatch({ selection: { anchor: DOC.indexOf('close') + 2 } });
    openSymbolPicker(view);
    expect(activeRow(view)).toBe(2);
  });

  test('typing filters the list; no match, or no symbols at all, says so', () => {
    const view = editor();
    openSymbolPicker(view);
    type(view, 'clo');
    expect(names(view)).toEqual(['close']);
    type(view, 'zzz');
    expect(picker(view)?.querySelector('.cm-symbol-empty')?.textContent).toBe('No matching symbols');
    const bare = editor('a.js', 'const x = 1;');
    openSymbolPicker(bare);
    expect(picker(bare)?.querySelector('.cm-symbol-empty')?.textContent).toBe('No symbols in this file');
  });

  test('Down, Up, Page Down and Page Up move the choice, and stop at the ends; the view follows', () => {
    const view = editor();
    openSymbolPicker(view);
    expect(key(view, 'ArrowDown').defaultPrevented).toBe(true);
    expect(activeRow(view)).toBe(1);
    key(view, 'PageDown');
    expect(activeRow(view)).toBe(3);
    key(view, 'ArrowDown');
    expect(activeRow(view)).toBe(3);
    key(view, 'ArrowUp');
    expect(activeRow(view)).toBe(2);
    key(view, 'PageUp');
    expect(activeRow(view)).toBe(0);
    key(view, 'ArrowUp');
    expect(activeRow(view)).toBe(0);
    expect(key(view, 'a').defaultPrevented).toBe(false);
  });

  test('scrolls the current row into view where the browser can', () => {
    const view = editor();
    const scrollIntoView = vi.fn();
    Element.prototype.scrollIntoView = scrollIntoView;
    openSymbolPicker(view);
    key(view, 'ArrowDown');
    expect(scrollIntoView).toHaveBeenCalledWith({ block: 'nearest' });
    Reflect.deleteProperty(Element.prototype, 'scrollIntoView');
  });

  test('Down with nothing listed goes nowhere, and Enter does nothing', () => {
    const view = editor();
    openSymbolPicker(view);
    type(view, 'zzz');
    key(view, 'ArrowDown');
    key(view, 'Enter');
    expect(picker(view)?.style.display).toBe('flex');
  });

  test('Enter puts the cursor on the symbol and closes the list', () => {
    const view = editor();
    openSymbolPicker(view);
    key(view, 'ArrowDown');
    expect(key(view, 'Enter').defaultPrevented).toBe(true);
    expect(view.state.selection.main.head).toBe(DOC.indexOf('open'));
    expect(picker(view)?.style.display).toBe('none');
  });

  test('a click on a row does the same', () => {
    const view = editor();
    openSymbolPicker(view);
    const press = new MouseEvent('mousedown', { bubbles: true, cancelable: true });
    nth(rows(view), 3).dispatchEvent(press);
    expect(press.defaultPrevented).toBe(true);
    expect(view.state.selection.main.head).toBe(DOC.indexOf('function main'));
    expect(picker(view)?.style.display).toBe('none');
  });

  test('Escape closes the list and puts the cursor back where it was', () => {
    const view = editor();
    view.dispatch({ selection: { anchor: 3 } });
    openSymbolPicker(view);
    key(view, 'ArrowDown');
    key(view, 'ArrowDown');
    const escape = key(view, 'Escape');
    expect(escape.defaultPrevented).toBe(true);
    expect(picker(view)?.style.display).toBe('none');
    expect(view.state.selection.main.head).toBe(3);
    key(view, 'Escape');
    expect(view.state.selection.main.head).toBe(3);
  });

  test('losing the focus to somewhere else closes it, without taking the focus; focus inside keeps it', () => {
    vi.useFakeTimers();
    const view = editor();
    view.dispatch({ selection: { anchor: 3 } });
    openSymbolPicker(view);
    key(view, 'ArrowDown');
    input(view)?.dispatchEvent(new FocusEvent('blur'));
    vi.runAllTimers();
    expect(document.activeElement).toBe(input(view));
    expect(picker(view)?.style.display).toBe('flex');
    const elsewhere = document.createElement('button');
    document.body.appendChild(elsewhere);
    elsewhere.focus();
    input(view)?.dispatchEvent(new FocusEvent('blur'));
    vi.runAllTimers();
    expect(picker(view)?.style.display).toBe('none');
    expect(document.activeElement).toBe(elsewhere);
    expect(view.state.selection.main.head).toBe(3);
  });

  test('opening it again starts afresh; opening it closes the find and go-to-line bars', () => {
    const view = editor();
    const search = { close: vi.fn() };
    const goto = { close: vi.fn() };
    Object.assign(must(view.dom.parentElement), { _cmSearchBar: search, _cmGotoLine: goto });
    openSymbolPicker(view);
    expect(search.close).toHaveBeenCalledWith({ focus: false });
    expect(goto.close).toHaveBeenCalledWith({ focus: false });
    type(view, 'clo');
    key(view, 'Escape');
    openSymbolPicker(view);
    expect(input(view)?.value).toBe('');
    expect(names(view)).toHaveLength(4);
    expect(view.dom.parentElement?.querySelectorAll('.cm-symbol-picker')).toHaveLength(1);
  });

  test('an editor whose parent is placed already keeps its place', () => {
    const view = editor();
    const parent = view.dom.parentElement;
    if (parent) parent.style.position = 'absolute';
    openSymbolPicker(view);
    expect(parent?.style.position).toBe('absolute');
    expect(names(view)).toHaveLength(4);
  });

  test('an editor with no parent cannot open it', () => {
    const view = new EditorView({ state: EditorState.create({ doc: 'x' }) });
    views.push(view);
    expect(openSymbolPicker(view)).toBe(false);
  });

  test('Ctrl+Shift+O opens it', () => {
    const view = editor();
    const event = new KeyboardEvent('keydown', { key: 'o', code: 'KeyO', ctrlKey: true, shiftKey: true, bubbles: true, cancelable: true });
    view.contentDOM.dispatchEvent(event);
    expect(event.defaultPrevented).toBe(true);
    expect(picker(view)?.style.display).toBe('flex');
  });
});
