// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Moving through the source in an editor (navigation.ts and its parts): usages, implementations, types and supers from the
// server or the code graph, their list, the last edits, methods, problems, the hover link and the usage hints.
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { EditorState } from '@codemirror/state';
import { EditorView, runScopeHandlers } from '@codemirror/view';
import { setDiagnostics } from '@codemirror/lint';
import { history, undo } from '@codemirror/commands';
import { javascript } from '@codemirror/lang-javascript';
import { noRects } from '../../../testing/editor/rects';
import { addApi, clearApi, setApi } from '../../../testing/editor/window-api';
import { nth } from '../../../testing/nth';
import { partly } from '../../../testing/stand-in';
import type { WindowApi } from '../../common/ipc/types';
import type { EditorContext, EditorHooks } from './prefs';
import type { Place } from './places';

vi.hoisted(() => { Object.defineProperty(navigator, 'platform', { value: 'Linux x86_64', configurable: true }); });
const link = vi.hoisted((): { connection: unknown } => ({ connection: null }));
vi.mock('./lsp-hook', async original => ({ ...await original<typeof import('./lsp-hook')>(), linkOf: () => (link.connection ? { connection: link.connection } : null) }));

import { editorContext, prefExtensions, setPref } from './prefs';
import { navigate, navigationSupport } from './navigation';
import { goToRelated } from './go-to';
import { filterPlaces, shortFile, showPlaceList } from './place-list';
import { flash, isAtCursor } from './places';
import { goToScreenBottom, goToScreenTop } from './jumps';

const FILE = '/proj/src/a.ts';
const DOC = 'function alpha() {}\nfunction beta() { alpha(); }\nclass Gamma {\n  delta() {}\n}\n';
type Places = NonNullable<Awaited<ReturnType<WindowApi['editorFindUsages']>>>;

const views: EditorView[] = [];
const settle = async () => { for (let i = 0; i < 8; i++) await new Promise(resolve => setTimeout(resolve, 0)); };
const makeHooks = () => ({ remember: vi.fn(), openLocation: vi.fn(() => Promise.resolve(null)), edits: [] as NonNullable<EditorHooks['edits']> });

function open(context: EditorContext = { file: FILE }, doc = DOC): EditorView {
  const host = document.body.appendChild(document.createElement('div'));
  const view = new EditorView({
    state: EditorState.create({ doc, extensions: [prefExtensions(context), history(), javascript({ typescript: true }), navigationSupport()] }), parent: host,
  });
  views.push(view);
  return view;
}
const caret = (view: EditorView, text: string): void => { view.dispatch({ selection: { anchor: view.state.doc.toString().indexOf(text) } }); };
const headLine = (view: EditorView): number => view.state.doc.lineAt(view.state.selection.main.head).number;
const flashed = (view: EditorView): string => view.dom.querySelector('.cm-ax-flash')?.textContent ?? '';
const press = (view: EditorView, key: string, over: KeyboardEventInit = {}): boolean => runScopeHandlers(view, new KeyboardEvent('keydown', { key, ...over }), 'editor');
const rows = (): string[] => [...document.querySelectorAll('.cm-place-list .cm-symbol-row')].map(row => row.textContent);
const field = (): HTMLInputElement => nth(document.querySelectorAll<HTMLInputElement>('.cm-place-list input'), 0);
const type = (key: string): void => { field().dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true })); };
const place = (file: string, line: number, over: object = {}) => ({ file, line, column: 1, name: 'run', label: 'Function', text: 'alpha();', ...over });
const answering = (answer: Places | null) => vi.fn(() => Promise.resolve(answer));
const server = (places: unknown) => ({ placesAt: vi.fn(() => Promise.resolve(places)), setOpener: vi.fn<(opener: (file: string) => unknown) => void>(), definitionAt: vi.fn(() => Promise.resolve(places)) });

beforeEach(() => {
  localStorage.clear();
  link.connection = null;
  setApi({});
  Element.prototype.scrollIntoView = vi.fn();
  Range.prototype.getClientRects = () => noRects();
  Range.prototype.getBoundingClientRect = () => new DOMRect();
});
afterEach(() => {
  for (const view of views.splice(0)) view.destroy();
  document.body.replaceChildren();
  clearApi();
  vi.restoreAllMocks();
});

describe('what is tied to the symbol at the cursor', () => {
  test('one usage of the graph opens at once, at its line and column', async () => {
    const editorFindUsages = answering({ locations: [place('/proj/src/b.ts', 4, { column: 3 })] });
    setApi({ editorFindUsages });
    const hooks = makeHooks();
    const view = open({ file: FILE, hooks });
    caret(view, 'beta');
    expect(press(view, 'F12', { shiftKey: true })).toBe(true);
    await settle();
    expect(editorFindUsages).toHaveBeenCalledWith(FILE, { word: 'beta', line: 2 });
    expect(hooks.openLocation).toHaveBeenCalledWith('/proj/src/b.ts', { line: 4, column: 3 });
  });

  test('several are listed, with how many and whether there are more', async () => {
    setApi({ editorFindUsages: answering({ more: true, locations: [place('/proj/src/b.ts', 4), place('/other/x/y/c.ts', 9, { name: '' })] }) });
    navigate(open(), 'usages');
    await settle();
    expect(field().placeholder).toBe('Usages: 2+');
    expect(rows()).toEqual(['alpha();run  b.ts:4', 'alpha();x/y/c.ts:9']);
  });

  test('the server answers first; its places show their lines, read from the editor and from the files', async () => {
    const connection = server([{ file: FILE, line: 1, character: 18 }, { file: '/proj/b.ts', line: 1, character: 0 }, { file: '/proj/gone.ts', line: 0, character: 0 }]);
    link.connection = connection;
    const readFileForPanel = vi.fn((file: unknown) => (file === '/proj/b.ts' ? Promise.resolve({ ok: true, content: 'x\n  alpha(2);\n' }) : Promise.reject(new Error('gone'))));
    setApi({ readFileForPanel });
    const hooks = makeHooks();
    navigate(open({ file: FILE, hooks }), 'usages');
    await settle();
    expect(rows()).toEqual(['function beta() { alpha(); }a.ts:2', 'alpha(2);/proj/b.ts:2', '/proj/gone.ts:1/proj/gone.ts:1']);
    nth(connection.setOpener.mock.calls, 0)[0]('/proj/z.ts');
    expect(hooks.openLocation).toHaveBeenCalledWith('/proj/z.ts', {});
  });

  test('implementations and supers come from the graph; the type only from a server', async () => {
    const editorFindRelatives = answering({ locations: [place(FILE, 0, { column: 0 })] });
    setApi({ editorFindRelatives });
    const view = open();
    expect(press(view, 'F12', { ctrlKey: true })).toBe(true);
    navigate(view, 'super');
    await settle();
    expect(editorFindRelatives.mock.calls).toEqual([[FILE, { word: 'function', line: 1 }, 'implementations'], [FILE, { word: 'function', line: 1 }, 'supers']]);
    navigate(view, 'type');
    await settle();
    expect(flashed(view)).toContain('needs a language server');
  });

  test('nothing found says so: not indexed, unless a server looked; no name; no graph in the window', async () => {
    setApi({ editorFindUsages: answering({ error: 'not-indexed' }) });
    const plain = open();
    navigate(plain, 'usages');
    await settle();
    expect(flashed(plain)).toContain('index the project in Node Knowledge');
    link.connection = server([]);
    const served = open();
    navigate(served, 'usages');
    await settle();
    expect(flashed(served)).toContain('No usages found');
    const blank = open({ file: FILE }, '  ');
    await goToRelated(blank, 'usages', null);
    expect(flashed(blank)).toContain('No name under the cursor');
    clearApi();
    const alone = open();
    await goToRelated(alone, 'implementations', null);
    expect(flashed(alone)).toContain('No implementation found');
  });

  test('an editor with no file leaves the keys alone', () => {
    const view = open({});
    expect([navigate(view, 'usages'), navigate(view, 'lastEdit')]).toEqual([false, false]);
  });

  test('Go to Definition on the definition itself lists its usages', async () => {
    const editorFindUsages = answering({ locations: [place('/proj/src/b.ts', 4), place('/proj/src/c.ts', 5)] });
    setApi({ editorFindDefinition: vi.fn(() => Promise.resolve({ locations: [{ file: FILE, line: 1, column: 10 }] })), editorFindUsages });
    const view = open();
    caret(view, 'alpha');
    expect(press(view, 'b', { ctrlKey: true })).toBe(true);
    await settle();
    expect(rows()).toHaveLength(2);
  });
});

test('a place of another file opens in a window of its own without a host, and nowhere without the app', async () => {
  const openFileWindow = vi.fn();
  setApi({ openFileWindow, editorFindUsages: answering({ locations: [place('/proj/src/b.ts', 4)] }) });
  navigate(open(), 'usages');
  await settle();
  expect(openFileWindow).toHaveBeenCalledWith('/proj/src/b.ts');
});

test('the message goes away after a few seconds, also when the editor went before it', () => {
  vi.useFakeTimers();
  try {
    const view = open();
    flash(view, 'Nothing here');
    vi.advanceTimersByTime(3500);
    expect(flashed(view)).toBe('');
    flash(view, 'Gone soon');
    view.destroy();
    expect(() => { vi.advanceTimersByTime(3500); }).not.toThrow();
  } finally {
    vi.useRealTimers();
  }
});

test('a place is at the cursor when it is on its line, and in its name when it has a column', () => {
  const view = open();
  caret(view, 'alpha');
  expect(isAtCursor(view, { file: FILE, line: 0 })).toBe(true);
  expect(isAtCursor(view, { file: FILE, line: 0, character: 9 })).toBe(true);
  expect(isAtCursor(view, { file: FILE, line: 0, character: 1 })).toBe(false);
  expect(isAtCursor(view, { file: FILE, line: 1 })).toBe(false);
  expect(isAtCursor(view, { file: '/b.ts', line: 0 })).toBe(false);
  expect(isAtCursor(open({ file: FILE }, ''), { file: FILE, line: 0 })).toBe(false);
});

describe('the list of places', () => {
  const PLACES: Place[] = Array.from({ length: 12 }, (_, i) => ({ file: `/proj/src/f${i}.ts`, line: i, text: i === 3 ? 'needle' : 'hay' }));
  const active = (): string | null | undefined => document.querySelector('.cm-place-list .active')?.textContent;

  test('moves with the keys, stops at its ends, and opens the one chosen', async () => {
    const hooks = makeHooks();
    showPlaceList(open({ file: FILE, hooks }), PLACES, 'Usages');
    type('ArrowUp');
    expect(active()).toBe('hayf0.ts:1');
    type('ArrowDown');
    type('PageDown');
    expect(active()).toBe('hayf11.ts:12');
    type('PageUp');
    expect(active()).toBe('hayf1.ts:2');
    type('x');
    type('Enter');
    await settle();
    expect(hooks.openLocation).toHaveBeenCalledWith('/proj/src/f1.ts', { line: 2, column: 1 });
    expect(rows()).toEqual([]);
  });

  test('is filtered by file, text and name; with none left Enter does nothing, and Escape closes it', () => {
    const view = open();
    showPlaceList(view, PLACES, 'Usages');
    field().value = 'NEEDLE f3';
    field().dispatchEvent(new Event('input'));
    expect(rows()).toEqual(['needlef3.ts:4']);
    field().value = 'nothing';
    field().dispatchEvent(new Event('input'));
    expect(document.querySelector('.cm-symbol-empty')?.textContent).toBe('No matching places');
    type('Enter');
    expect(document.querySelector('.cm-place-list')).not.toBeNull();
    type('Escape');
    expect(document.querySelector('.cm-place-list')).toBeNull();
    expect(filterPlaces([{ file: 'a', line: 0, name: 'run' }, { file: 'b', line: 0 }], 'run')).toHaveLength(1);
  });

  test('a click opens a place, losing the focus closes it, and a second list takes the place of the first', async () => {
    const hooks = makeHooks();
    const view = open({ file: FILE, hooks });
    showPlaceList(view, PLACES, 'One');
    showPlaceList(view, PLACES, 'Two');
    expect(document.querySelectorAll('.cm-place-list')).toHaveLength(1);
    nth(document.querySelectorAll('.cm-place-list .cm-symbol-row'), 2).dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
    await settle();
    expect(hooks.openLocation).toHaveBeenCalledWith('/proj/src/f2.ts', { line: 3, column: 1 });
    showPlaceList(view, PLACES, 'Three');
    field().dispatchEvent(new FocusEvent('blur'));
    expect(document.querySelector('.cm-place-list')).toBeNull();
  });

  test('the blur a browser sends as the list goes does not close it twice', async () => {
    const hooks = makeHooks();
    showPlaceList(open({ file: FILE, hooks }), PLACES, 'Usages');
    const box = nth(document.querySelectorAll<HTMLElement>('.cm-place-list'), 0);
    const input = field();
    const remove = vi.spyOn(box, 'remove').mockImplementation(() => { input.dispatchEvent(new FocusEvent('blur')); box.parentElement?.removeChild(box); });
    type('Enter');
    await settle();
    expect(remove).toHaveBeenCalledTimes(1);
    expect(hooks.openLocation).toHaveBeenCalledWith('/proj/src/f0.ts', { line: 1, column: 1 });
  });

  test('an editor out of the page has no list; a positioned parent keeps its position', () => {
    const loose = new EditorView({ doc: '' });
    views.push(loose);
    showPlaceList(loose, PLACES, 'Usages');
    expect(document.querySelector('.cm-place-list')).toBeNull();
    const view = open();
    const parent = view.dom.parentElement;
    if (parent) parent.style.position = 'absolute';
    showPlaceList(view, PLACES, 'Usages');
    expect(parent?.style.position).toBe('absolute');
  });

  test('a file is named by its name in the editor folder, else by its last folders, on Windows too', () => {
    expect(shortFile('/p/a.ts', '/p/b.ts')).toBe('b.ts');
    expect(shortFile('/p/a.ts', '/p/q/b.ts')).toBe('p/q/b.ts');
    expect(shortFile(null, 'b.ts')).toBe('b.ts');
    expect(shortFile(String.raw`C:\p\a.ts`, String.raw`C:\p\b.ts`)).toBe('b.ts');
  });
});

describe('the last edits', () => {
  const edit = (view: EditorView, at: number, insert = 'x', userEvent = 'input.type'): void => { view.dispatch({ changes: { from: at, insert }, selection: { anchor: at + insert.length }, userEvent }); };

  test('are kept one for each line, and the key goes to the last, then to the one before, round and round', async () => {
    const hooks = makeHooks();
    const view = open({ file: FILE, hooks });
    edit(view, 0);
    edit(view, 1);
    edit(view, view.state.doc.line(3).from);
    expect(hooks.edits).toEqual([{ filePath: FILE, line: 1, column: 3 }, { filePath: FILE, line: 3, column: 2 }]);
    caret(view, 'delta');
    expect(press(view, 'Backspace', { ctrlKey: true, shiftKey: true })).toBe(true);
    await settle();
    expect(headLine(view)).toBe(3);
    navigate(view, 'lastEdit');
    expect(headLine(view)).toBe(1);
    navigate(view, 'lastEdit');
    expect(headLine(view)).toBe(3);
  });

  test('an undo counts, a change that is not the user own does not, and 50 are kept', () => {
    const hooks = makeHooks();
    const view = open({ file: FILE, hooks }, '\n'.repeat(60));
    view.dispatch({ changes: { from: 0, insert: 'x' } });
    expect(hooks.edits).toEqual([]);
    expect(navigate(view, 'lastEdit')).toBe(false);
    for (let n = 1; n <= 55; n++) edit(view, view.state.doc.line(n).from);
    expect(hooks.edits).toHaveLength(50);
    undo(view);
    expect(hooks.edits.length).toBeGreaterThan(0);
  });
});

describe('in the file', () => {
  test('the next and previous function or method, a class passed over', () => {
    const view = open();
    expect(navigate(view, 'nextMethod')).toBe(true);
    expect(headLine(view)).toBe(2);
    navigate(view, 'nextMethod');
    expect(headLine(view)).toBe(4);
    expect(navigate(view, 'nextMethod')).toBe(false);
    navigate(view, 'previousMethod');
    expect(headLine(view)).toBe(2);
    navigate(view, 'previousMethod');
    expect(navigate(view, 'previousMethod')).toBe(false);
  });

  test('F8 and Shift+F8 go to the problems', () => {
    const view = open();
    const from = DOC.indexOf('delta');
    view.dispatch(setDiagnostics(view.state, [{ from, to: from + 5, severity: 'error', message: 'no' }]));
    expect(press(view, 'F8')).toBe(true);
    expect(view.state.selection.main.from).toBe(from);
    expect(press(view, 'F8', { shiftKey: true })).toBe(true);
  });

  test('the first and last line wholly on screen', () => {
    const view = open();
    const heights = { top: 0 };
    vi.spyOn(view, 'lineBlockAtHeight').mockImplementation((height) => {
      const line = view.state.doc.line(Math.min(view.state.doc.lines, Math.max(1, Math.floor(height / 10) + 1)));
      return partly<ReturnType<EditorView['lineBlockAtHeight']>>({ from: line.from, to: line.to, top: (line.number - 1) * 10, bottom: line.number * 10 });
    });
    Object.defineProperty(view.scrollDOM, 'scrollTop', { get: () => heights.top });
    Object.defineProperty(view.scrollDOM, 'clientHeight', { value: 25, configurable: true });
    goToScreenTop(view);
    expect(headLine(view)).toBe(1);
    goToScreenBottom(view);
    expect(headLine(view)).toBe(2);
    heights.top = 15;
    goToScreenTop(view);
    expect(headLine(view)).toBe(3);
    goToScreenBottom(view);
    expect(headLine(view)).toBe(4);
    heights.top = 55;
    goToScreenTop(view);
    expect(headLine(view)).toBe(6);
    heights.top = 0;
    Object.defineProperty(view.scrollDOM, 'clientHeight', { value: 5 });
    goToScreenBottom(view);
    expect(headLine(view)).toBe(1);
  });
});

describe('the name under the pointer', () => {
  const linked = (view: EditorView): string | undefined => view.dom.querySelector('.cm-definition-link')?.textContent;
  const move = (view: EditorView, over: MouseEventInit = {}): void => { view.contentDOM.dispatchEvent(new MouseEvent('mousemove', { bubbles: true, clientX: 5, clientY: 5, ...over })); };
  const key = (name: string, ctrlKey: boolean, kind = 'keydown'): void => { window.dispatchEvent(new KeyboardEvent(kind, { key: name, ctrlKey })); };

  test('looks like a link while Ctrl is held, until the key, the pointer, the window or the text goes', () => {
    const view = open();
    vi.spyOn(view, 'posAtCoords').mockReturnValue(DOC.indexOf('alpha') + 1);
    key('Control', true);
    expect(linked(view)).toBeUndefined();
    move(view);
    expect(linked(view)).toBeUndefined();
    key('Control', true);
    expect(linked(view)).toBe('alpha');
    move(view, { ctrlKey: true });
    key('a', false);
    expect(linked(view)).toBe('alpha');
    key('Control', false, 'keyup');
    expect(linked(view)).toBeUndefined();
    move(view, { ctrlKey: true });
    window.dispatchEvent(new Event('blur'));
    expect(linked(view)).toBeUndefined();
    move(view, { ctrlKey: true });
    view.contentDOM.dispatchEvent(new MouseEvent('mouseleave'));
    expect(linked(view)).toBeUndefined();
    move(view, { ctrlKey: true });
    view.dispatch({ changes: { from: 0, insert: ' ' } });
    expect(linked(view)).toBeUndefined();
  });

  test('is a link with Cmd on macOS, and never in an editor with no file or off the text', () => {
    const mac = vi.spyOn(navigator, 'platform', 'get').mockReturnValue('MacIntel');
    const view = open();
    const at = vi.spyOn(view, 'posAtCoords').mockReturnValue(DOC.indexOf('alpha'));
    move(view, { ctrlKey: true });
    expect(linked(view)).toBeUndefined();
    move(view, { metaKey: true });
    expect(linked(view)).toBe('alpha');
    at.mockReturnValue(null);
    move(view, { metaKey: true });
    expect(linked(view)).toBeUndefined();
    mac.mockRestore();
    const loose = open({});
    vi.spyOn(loose, 'posAtCoords').mockReturnValue(DOC.indexOf('alpha'));
    move(loose, { ctrlKey: true });
    expect(linked(loose)).toBeUndefined();
  });
});

describe('the usage hints', () => {
  const COUNTS = { symbols: [
    { name: 'alpha', line: 1, users: 3, implementers: 0 }, { name: 'Gamma', line: 3, users: 2, implementers: 1 },
    { name: 'moved', line: 2, users: 5, implementers: 0 }, { name: 'delta', line: 4, users: 0, implementers: 1 }, { name: 'past', line: 99, users: 1, implementers: 0 },
  ] };
  const hints = (view: EditorView): (string | null)[] => [...view.dom.querySelectorAll('.cm-usage-hint')].map(hint => hint.textContent);

  test('say how many use and implement each symbol still on its line; a click lists them', async () => {
    const editorFindUsages = answering({ locations: [place('/proj/src/b.ts', 4), place('/proj/src/c.ts', 5)] });
    setApi({ editorUsageCounts: vi.fn(() => Promise.resolve(COUNTS)), editorFindUsages });
    const view = open();
    await settle();
    expect(hints(view)).toEqual(['used by 3', 'used by 2', 'implemented by 1', 'implemented by 1']);
    const hint = nth(view.dom.querySelectorAll<HTMLElement>('.cm-usage-hint'), 1);
    const pressed = new MouseEvent('mousedown', { bubbles: true, cancelable: true });
    hint.dispatchEvent(pressed);
    expect(pressed.defaultPrevented).toBe(true);
    hint.click();
    await settle();
    expect(editorFindUsages).toHaveBeenCalledWith(FILE, { word: 'Gamma', line: 3 });
    expect(rows()).toHaveLength(2);
  });

  test('follow the graph and the setting, and stay in place as the text changes', async () => {
    const changed: { run: (() => void) | null } = { run: null };
    const stop = vi.fn();
    const editorUsageCounts = vi.fn(() => Promise.resolve<typeof COUNTS | null>(COUNTS));
    setApi({ editorUsageCounts, onKnowledgeChanged: (callback) => { changed.run = () => { callback({}); }; return stop; } });
    const view = open();
    await settle();
    view.dispatch({ changes: { from: 0, insert: '\n' } });
    expect(hints(view)).toHaveLength(4);
    editorUsageCounts.mockRejectedValueOnce(new Error('down'));
    changed.run?.();
    await settle();
    expect(hints(view)).toEqual([]);
    view.dispatch({ changes: { from: 0, to: 1 } });
    changed.run?.();
    changed.run?.();
    await settle();
    expect(hints(view)).toHaveLength(4);
    // The same counts again leave the hints that are there.
    const [shown] = view.dom.querySelectorAll('.cm-usage-hint');
    changed.run?.();
    await settle();
    expect(view.dom.querySelector('.cm-usage-hint')).toBe(shown);
    setPref('usageHints', false);
    setPref('minimap', false);
    await settle();
    expect(hints(view)).toEqual([]);
    changed.run?.();
    view.destroy();
    await settle();
    expect(stop).toHaveBeenCalled();
    const asked = editorUsageCounts.mock.calls.length;
    changed.run?.();
    expect(editorUsageCounts).toHaveBeenCalledTimes(asked);
  });

  test('are not asked for in a small box, a diff or a text with no file', async () => {
    const editorUsageCounts = vi.fn(() => Promise.resolve(COUNTS));
    addApi({ editorUsageCounts });
    for (const context of [{}, { file: FILE, compact: true }, { file: FILE, merge: true }]) open(context);
    await settle();
    expect(editorUsageCounts).not.toHaveBeenCalled();
  });

  test('the context of an editor is the one its hints read', () => {
    expect(open().state.facet(editorContext).file).toBe(FILE);
  });
});
