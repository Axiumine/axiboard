// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What an editor does with its language server and its host: Go to Definition (the server's, else the code graph's),
// the menu of several places, Rename, Go Back and Forward, their keys, Cmd/Ctrl+click, and the short message.
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { noRects } from '../../../testing/editor/rects';
import { EditorState } from '@codemirror/state';
import type { Extension } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import type { WindowApi } from '../../common/ipc/types';
import { addApi, clearApi, setApi } from '../../../testing/editor/window-api';
import { nth } from '../../../testing/nth';

// CodeMirror reads the platform once, as it loads: the keymap's win and linux bindings (Alt+Left, Alt+Right) are
// the ones of a Linux computer.
vi.hoisted(() => {
  Object.defineProperty(navigator, 'platform', { value: 'Linux x86_64', configurable: true });
});

type Hook = typeof import('./lsp-hook');
type Prefs = typeof import('./prefs');

/** What the code graph answers to editorFindDefinition. */
type Definition = Awaited<ReturnType<WindowApi['editorFindDefinition']>>;
const FILE = '/proj/src/a.ts';
const DOC = 'const alpha = 1;\nconst beta = alpha;\n';

let hook: Hook;
let prefs: Prefs;
let views: EditorView[] = [];

interface FakeHooks {
  remember: ReturnType<typeof vi.fn>;
  openLocation: ReturnType<typeof vi.fn>;
  back: ReturnType<typeof vi.fn>;
  forward: ReturnType<typeof vi.fn>;
}
const makeHooks = (): FakeHooks => ({ remember: vi.fn(), openLocation: vi.fn(() => Promise.resolve(null)), back: vi.fn(() => true), forward: vi.fn(() => true) });

const settle = async () => {
  for (let i = 0; i < 8; i++) await new Promise((resolve) => setTimeout(resolve, 0));
};

function open(context: Record<string, unknown> = { file: FILE }, extra: Extension[] = [], doc = DOC): EditorView {
  const host = document.createElement('div');
  document.body.appendChild(host);
  const view = new EditorView({
    state: EditorState.create({ doc, extensions: [prefs.editorContext.of(context), hook.languageServerSupport(), ...extra] }),
    parent: host,
  });
  views.push(view);
  view.dom.getBoundingClientRect = () => new DOMRect(0, 0, 100, 100);
  return view;
}

/** What a client's connection answers (the parts the editor uses). */
function connectionAnswering(places: unknown) {
  return { definitionAt: vi.fn(() => Promise.resolve(places)), placesAt: vi.fn<(view: EditorView, relation: string) => Promise<unknown>>(() => Promise.resolve(null)), setOpener: vi.fn<(opener: (file: string) => unknown) => void>(), rename: vi.fn(() => true), format: vi.fn(), release: vi.fn(), extension: [] };
}

/** An editor that has joined a server whose connection is `connection`. */
async function joined(connection: ReturnType<typeof connectionAnswering>, context: Record<string, unknown> = { file: FILE }) {
  const addons = await import('./addons');
  addons.registerLoadedAddon('lsp', { connect: () => connection });
  addApi({ lspOpen: vi.fn(() => Promise.resolve({ sessionId: 's', rootUri: 'file:///proj', languageId: 'typescript' })) });
  const view = open(context);
  await settle();
  return view;
}

const menuLabels = () => [...document.querySelectorAll('.cm-editor-menu .ctx-label')].map((label) => label.textContent);

beforeEach(async () => {
  localStorage.clear();
  vi.resetModules();
  prefs = await import('./prefs');
  hook = await import('./lsp-hook');
  setApi({});
  Element.prototype.scrollIntoView = vi.fn();
  // jsdom has no layout: the rectangles CodeMirror asks a range for are none.
  Range.prototype.getClientRects = () => noRects();
  Range.prototype.getBoundingClientRect = () => new DOMRect();
});
afterEach(() => {
  for (const view of views) view.destroy();
  views = [];
  document.querySelectorAll('.cm-editor-menu').forEach((menu) => menu.remove());
  document.body.innerHTML = '';
  clearApi();
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('flash', () => {
  test('puts a short message at the top of the editor, and takes it away after a few seconds', () => {
    vi.useFakeTimers();
    const view = open();
    hook.flash(view, 'Could not format');
    expect(view.dom.querySelector('.cm-ax-flash')?.textContent).toContain('Could not format');
    vi.advanceTimersByTime(3499);
    expect(view.dom.querySelector('.cm-ax-flash')).not.toBeNull();
    vi.advanceTimersByTime(1);
    expect(view.dom.querySelector('.cm-ax-flash')).toBeNull();
  });

  test('an editor closed meanwhile is left alone', () => {
    vi.useFakeTimers();
    const view = open();
    hook.flash(view, 'Gone soon');
    view.destroy();
    expect(() => vi.advanceTimersByTime(3500)).not.toThrow();
  });
});

describe('Go to Definition with a server', () => {
  test('one place of the same file moves the cursor there, and the host is told to remember where it was', async () => {
    const hooks = makeHooks();
    const connection = connectionAnswering([{ file: FILE, line: 1, character: 6 }]);
    const view = await joined(connection, { file: FILE, hooks });
    expect(hook.goToDefinition(view)).toBe(true);
    await settle();
    expect(hooks.remember).toHaveBeenCalledTimes(1);
    expect(view.state.selection.main.head).toBe(DOC.indexOf('beta'));
    expect(hooks.openLocation).not.toHaveBeenCalled();
    // The host's opener goes to the server, to open the files it jumps to.
    expect(connection.setOpener).toHaveBeenCalledTimes(1);
    const opener = nth(connection.setOpener.mock.calls, 0)[0];
    opener('/proj/other.ts');
    expect(hooks.openLocation).toHaveBeenCalledWith('/proj/other.ts', {});
  });

  test('a line beyond the document goes to the last, one before the first to the first, a column beyond the line to its end', async () => {
    const connection = connectionAnswering([{ file: FILE, line: 99, character: 99 }]);
    const view = await joined(connection);
    hook.goToDefinition(view);
    await settle();
    expect(view.state.selection.main.head).toBe(view.state.doc.line(view.state.doc.lines).to);
    connection.definitionAt.mockResolvedValue([{ file: FILE, line: -5 }]);
    hook.goToDefinition(view);
    await settle();
    expect(view.state.selection.main.head).toBe(0);
  });

  test('a place in another file is opened through the host, 1-based', async () => {
    const hooks = makeHooks();
    const view = await joined(connectionAnswering([{ file: '/proj/src/b.ts', line: 4, character: 2 }]), { file: FILE, hooks });
    hook.goToDefinition(view);
    await settle();
    expect(hooks.openLocation).toHaveBeenCalledWith('/proj/src/b.ts', { line: 5, column: 3 });
  });

  test('without a host to open it, the file opens in a window of its own; with neither, nothing happens', async () => {
    const openFileWindow = vi.fn();
    const view = await joined(connectionAnswering([{ file: '/proj/src/b.ts', line: 0 }]));
    addApi({ openFileWindow });
    hook.goToDefinition(view);
    await settle();
    expect(openFileWindow).toHaveBeenCalledWith('/proj/src/b.ts');
    clearApi();
    hook.goToDefinition(view);
    await settle();
    expect(openFileWindow).toHaveBeenCalledTimes(1);
  });

  test('several places are listed in a menu at the cursor, named from their folder; a choice opens it', async () => {
    const hooks = makeHooks();
    const places = [
      { file: '/proj/src/b.ts', line: 2, name: 'alpha', label: 'function' },
      { file: '/elsewhere/lib/c.ts', line: 9 },
      { file: FILE, line: 0 },
    ];
    const view = await joined(connectionAnswering(places), { file: FILE, hooks });
    vi.spyOn(view, 'coordsAtPos').mockReturnValue({ left: 30, right: 31, top: 40, bottom: 52 });
    hook.goToDefinition(view);
    await settle();
    expect(menuLabels()).toEqual(['alpha  b.ts:3', 'lib/c.ts:10', 'a.ts:1']);
    expect(document.querySelectorAll('.cm-editor-menu .ctx-hint')).toHaveLength(1);
    const menu = document.querySelector<HTMLElement>('.cm-editor-menu');
    expect([menu?.style.left, menu?.style.top]).toEqual(['30px', '54px']);
    nth(document.querySelectorAll<HTMLElement>('.cm-editor-menu .ctx-item'), 0).click();
    await settle();
    expect(hooks.openLocation).toHaveBeenCalledWith('/proj/src/b.ts', { line: 3, column: 1 });
  });

  test('a menu of places is placed at 100, 102 when the cursor has no coordinates, lists 20 at most, and gives the focus back', async () => {
    const places = Array.from({ length: 25 }, (_, i) => ({ file: `/proj/src/f${i}.ts`, line: i }));
    const view = await joined(connectionAnswering(places));
    vi.spyOn(view, 'coordsAtPos').mockReturnValue(null);
    const focus = vi.spyOn(view, 'focus');
    hook.goToDefinition(view);
    await settle();
    expect(menuLabels()).toHaveLength(20);
    const menu = document.querySelector<HTMLElement>('.cm-editor-menu');
    expect([menu?.style.left, menu?.style.top]).toEqual(['100px', '102px']);
    document.body.dispatchEvent(new Event('pointerdown', { bubbles: true }));
    expect(focus).toHaveBeenCalled();
  });

  test("a file path that is not in the editor's folder is named by its last two folders", async () => {
    const view = await joined(
      connectionAnswering([
        { file: '/x/y/z/deep.ts', line: 0 },
        { file: '/proj/src/b.ts', line: 0 },
      ]),
      { file: '/other/place/lone.ts' },
    );
    vi.spyOn(view, 'coordsAtPos').mockReturnValue(null);
    hook.goToDefinition(view);
    await settle();
    expect(menuLabels()).toEqual(['z/deep.ts:1', 'src/b.ts:1']);
  });
});

describe('Go to Definition by the code graph', () => {
  const find = (answer: Definition) => vi.fn(() => Promise.resolve(answer));

  test('does nothing for an editor with no file', () => {
    const view = open({});
    expect(hook.goToDefinition(view)).toBe(false);
  });

  test('asks the graph for the word at the cursor and goes to its one place, a line at a time from 1', async () => {
    const editorFindDefinition = find({ locations: [{ file: FILE, line: 1 }] });
    setApi({ editorFindDefinition });
    const view = open();
    view.dispatch({ selection: { anchor: DOC.indexOf('alpha;') + 1 } });
    hook.goToDefinition(view);
    await settle();
    expect(editorFindDefinition).toHaveBeenCalledWith(FILE, 'alpha');
    expect(view.state.selection.main.head).toBe(0);
  });

  test('several places are a menu, with their names and labels', async () => {
    setApi({
      editorFindDefinition: find({
        locations: [
          { file: '/proj/src/b.ts', line: 3, name: 'alpha', label: 'Function' },
          { file: FILE, line: 1 },
        ],
      }),
    });
    const view = open();
    vi.spyOn(view, 'coordsAtPos').mockReturnValue(null);
    hook.goToDefinition(view);
    await settle();
    expect(menuLabels()).toEqual(['alpha  b.ts:3', 'a.ts:1']);
  });

  test('a server that has no answer leaves it to the graph', async () => {
    const editorFindDefinition = find({ locations: [{ file: FILE, line: 1 }] });
    setApi({ editorFindDefinition });
    const view = await joined(connectionAnswering(null));
    addApi({ editorFindDefinition });
    hook.goToDefinition(view);
    await settle();
    expect(editorFindDefinition).toHaveBeenCalledTimes(1);
  });

  test.each<[string, Definition, string]>([
    ['no answer', null, 'No definition found'],
    ['an error with its message', { error: 'failed', message: 'The graph is busy', locations: [] }, 'The graph is busy'],
    ['an error without one', { error: 'failed', locations: [] }, 'No definition found'],
    ['a project that is not indexed', { error: 'not-indexed', locations: [] }, 'Not in the code graph: index the project in Node Knowledge'],
  ])('%s says "%s"', async (_name, answer, message) => {
    setApi({ editorFindDefinition: find(answer) });
    const view = open();
    hook.goToDefinition(view);
    await settle();
    expect(view.dom.querySelector('.cm-ax-flash')?.textContent).toContain(message);
  });

  test('a server that answered with no place at all says only that nothing was found', async () => {
    const connection = connectionAnswering([]);
    const view = await joined(connection);
    addApi({ editorFindDefinition: find({ error: 'not-indexed', locations: [] }) });
    hook.goToDefinition(view);
    await settle();
    expect(view.dom.querySelector('.cm-ax-flash')?.textContent).toContain('No definition found');
  });

  test('no word under the cursor says so, and asks nothing', async () => {
    const editorFindDefinition = find({ locations: [] });
    setApi({ editorFindDefinition });
    const view = open({ file: FILE }, [], '   ');
    hook.goToDefinition(view);
    await settle();
    expect(view.dom.querySelector('.cm-ax-flash')?.textContent).toContain('No name under the cursor');
    expect(editorFindDefinition).not.toHaveBeenCalled();
  });

  test("a window without the graph's API does nothing", async () => {
    const view = open();
    hook.goToDefinition(view);
    await settle();
    expect(view.dom.querySelector('.cm-ax-flash')).toBeNull();
    clearApi();
    hook.goToDefinition(view);
    await settle();
    expect(view.dom.querySelector('.cm-ax-flash')).toBeNull();
  });
});

describe('Rename, Back and Forward', () => {
  test("rename is the server's, in an editable editor that has joined one", async () => {
    const connection = connectionAnswering([]);
    const view = await joined(connection);
    expect(hook.renameSymbol(view)).toBe(true);
    expect(connection.rename).toHaveBeenCalledWith(view);
    connection.rename.mockReturnValue(false);
    expect(hook.renameSymbol(view)).toBe(false);
  });

  test('rename is no command without a link, without a server, or in a read-only editor', async () => {
    expect(hook.renameSymbol(open({ file: FILE }))).toBe(false);
    const bare = new EditorView({ state: EditorState.create({ doc: 'x' }), parent: document.body });
    views.push(bare);
    expect(hook.renameSymbol(bare)).toBe(false);
    const connection = connectionAnswering([]);
    const view = await joined(connection);
    view.dispatch({ effects: [] });
    const readOnly = open({ file: '/proj/ro.ts' }, [EditorState.readOnly.of(true)]);
    await settle();
    expect(hook.renameSymbol(readOnly)).toBe(false);
  });

  test("back and forward are the host's, and are no command without one or when it has nowhere to go", () => {
    const hooks = makeHooks();
    const view = open({ file: FILE, hooks });
    expect(hook.goBack(view)).toBe(true);
    expect(hook.goForward(view)).toBe(true);
    expect(hooks.back).toHaveBeenCalledTimes(1);
    expect(hooks.forward).toHaveBeenCalledTimes(1);
    hooks.back.mockReturnValue(false);
    hooks.forward.mockReturnValue(false);
    expect(hook.goBack(view)).toBe(false);
    expect(hook.goForward(view)).toBe(false);
    const alone = open({ file: FILE });
    expect(hook.goBack(alone)).toBe(false);
    expect(hook.goForward(alone)).toBe(false);
    const halfHooked = open({ file: FILE, hooks: { openLocation: vi.fn() } });
    expect(hook.goBack(halfHooked)).toBe(false);
    expect(hook.goForward(halfHooked)).toBe(false);
  });
});

describe('the keys and the click', () => {
  const press = (view: EditorView, init: KeyboardEventInit) => {
    const event = new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...init });
    view.contentDOM.dispatchEvent(event);
    return event;
  };
  const click = (view: EditorView, init: MouseEventInit) => {
    const event = new MouseEvent('mousedown', { bubbles: true, cancelable: true, button: 0, ...init });
    view.contentDOM.dispatchEvent(event);
    return event;
  };

  test('F12, F2 and the Alt arrows run the commands', async () => {
    const hooks = makeHooks();
    const connection = connectionAnswering([{ file: FILE, line: 1 }]);
    const view = await joined(connection, { file: FILE, hooks });
    expect(press(view, { key: 'F12' }).defaultPrevented).toBe(true);
    await settle();
    expect(view.state.selection.main.head).toBe(DOC.indexOf('const beta'));
    expect(press(view, { key: 'F2' }).defaultPrevented).toBe(true);
    expect(connection.rename).toHaveBeenCalledTimes(1);
    press(view, { key: 'ArrowLeft', altKey: true });
    press(view, { key: 'ArrowRight', altKey: true });
    expect(hooks.back).toHaveBeenCalledTimes(1);
    expect(hooks.forward).toHaveBeenCalledTimes(1);
  });

  test('Ctrl+click goes to the definition of what it hits', async () => {
    const editorFindDefinition = vi.fn(() => Promise.resolve({ locations: [{ file: FILE, line: 1 }] }));
    setApi({ editorFindDefinition });
    const view = open();
    vi.spyOn(view, 'posAtCoords').mockReturnValue(DOC.indexOf('alpha;') + 1);
    const event = click(view, { ctrlKey: true, clientX: 5, clientY: 5 });
    expect(event.defaultPrevented).toBe(true);
    await settle();
    expect(editorFindDefinition).toHaveBeenCalledWith(FILE, 'alpha');
    expect(view.state.selection.main.head).toBe(0);
  });

  test('on a Mac it is Cmd+click, and Ctrl+click is not', async () => {
    vi.stubGlobal('navigator', { platform: 'MacIntel' });
    const editorFindDefinition = vi.fn(() => Promise.resolve({ locations: [] }));
    setApi({ editorFindDefinition });
    const view = open();
    vi.spyOn(view, 'posAtCoords').mockReturnValue(2);
    click(view, { ctrlKey: true });
    await settle();
    expect(editorFindDefinition).not.toHaveBeenCalled();
    click(view, { metaKey: true });
    await settle();
    expect(editorFindDefinition).toHaveBeenCalledTimes(1);
  });

  test.each([
    ['another button', { ctrlKey: true, button: 2 }],
    ['no modifier', {}],
    ['Alt held', { ctrlKey: true, altKey: true }],
    ['Shift held', { ctrlKey: true, shiftKey: true }],
  ])('%s: a plain click, no definition asked for', async (_name, init) => {
    const editorFindDefinition = vi.fn(() => Promise.resolve({ locations: [] }));
    setApi({ editorFindDefinition });
    const view = open();
    vi.spyOn(view, 'posAtCoords').mockReturnValue(2);
    click(view, init);
    await settle();
    expect(editorFindDefinition).not.toHaveBeenCalled();
  });

  test('a click on no text, or in an editor with no file, asks for no definition', async () => {
    const editorFindDefinition = vi.fn(() => Promise.resolve({ locations: [] }));
    setApi({ editorFindDefinition });
    const view = open();
    vi.spyOn(view, 'posAtCoords').mockReturnValue(null);
    click(view, { ctrlKey: true });
    const noFile = open({});
    vi.spyOn(noFile, 'posAtCoords').mockReturnValue(2);
    click(noFile, { ctrlKey: true });
    await settle();
    expect(editorFindDefinition).not.toHaveBeenCalled();
  });
});
