// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The one editor: what each of the editors the app makes has, the languages that colour late, the merged suggestions,
// the diff editors and the text put into an editor again. Real editors in jsdom.
import { afterEach, describe, expect, test, vi } from 'vitest';
import { EditorState } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import { CompletionContext, completeAnyWord } from '@codemirror/autocomplete';
import type { CompletionResult } from '@codemirror/autocomplete';
import { MergeView } from '@codemirror/merge';
import { createCodeEditor, createEditableViewer, createMergeViewer, createPlanEditor, createReadOnlyViewer, createUnifiedMergeViewer, editorExtensions, editorText, mergedCompletions, setEditorText, editorEolChosen } from './core';
import { loadedAddon } from './addons';
import { languageNameField, setLanguageName } from './languages';
import { changeField } from './change-marks';
import { chooseEol, eolField } from './indentation';

const created: (EditorView | MergeView)[] = [];
const host = (): HTMLElement => {
  const node = document.createElement('div');
  document.body.append(node);
  return node;
};
const track = <T extends EditorView | MergeView>(view: T): T => {
  created.push(view);
  return view;
};

afterEach(() => {
  vi.unstubAllGlobals();
  vi.doUnmock('./addons/lang-elixir');
  for (const view of created.splice(0)) view.destroy();
  document.body.replaceChildren();
});

/** An add-on is compiled when it is first loaded: on a busy computer that takes many seconds, so a wait for it gives up only on a hang. */
const ADDON_LOAD = { timeout: 60_000 };

describe('the editors the app makes', () => {
  test('the plan editor is Markdown, wraps its lines and hears the edits', () => {
    const changes: string[] = [];
    const view = track(createPlanEditor(host(), { onChange: (update) => changes.push(update.state.doc.toString()) }));
    expect(view.state.field(languageNameField)).toBe('Markdown');
    view.dispatch({ changes: { from: 0, insert: 'x' } });
    view.dispatch({ selection: { anchor: 1 } });
    expect(changes).toEqual(['x']);
    expect(view.dom.querySelector('.cm-lineWrapping')).not.toBeNull();
    expect(view._wrapCompartment).toBeDefined();
    track(createPlanEditor(host()));
  });

  test('the read-only viewer cannot be edited, and can be focused', () => {
    const view = track(createReadOnlyViewer(host(), 'const a = 1;', 'a.js'));
    expect(view.state.readOnly).toBe(true);
    expect(view.state.facet(EditorView.editable)).toBe(false);
    expect(view.contentDOM.getAttribute('tabindex')).toBe('0');
    expect(view.state.field(languageNameField)).toBe('JavaScript');
  });

  test('the editable viewer has a status bar, or none, and wraps when asked', () => {
    const plain = track(createEditableViewer(host(), 'a'));
    expect(plain.dom.querySelector('.cm-lineWrapping')).toBeNull();
    expect(plain.dom.querySelector('.cm-status-bar')).not.toBeNull();
    const bare = track(createEditableViewer(host(), 'a', 'a.txt', { wrap: true, statusBar: false, onChange: null }));
    expect(bare.dom.querySelector('.cm-lineWrapping')).not.toBeNull();
    expect(bare.dom.querySelector('.cm-status-bar')).toBeNull();
  });

  test('createCodeEditor takes no options, and a missing doc', () => {
    expect(track(createCodeEditor(host())).state.doc.toString()).toBe('');
    expect(track(createCodeEditor(host(), { doc: null })).state.doc.toString()).toBe('');
  });

  test('the change marks are in an editable editor that asks for them, not in a read-only one or a diff', () => {
    expect(track(createCodeEditor(host(), { doc: 'a', changeMarks: true })).state.field(changeField, false)).toBeDefined();
    expect(track(createCodeEditor(host(), { doc: 'a', changeMarks: true, readOnly: true })).state.field(changeField, false)).toBeUndefined();
    expect(track(createCodeEditor(host(), { doc: 'a', changeMarks: true, merge: { original: 'b' } })).state.field(changeField, false)).toBeUndefined();
    expect(track(createCodeEditor(host(), { doc: 'a' })).state.field(changeField, false)).toBeUndefined();
  });

  test('editorExtensions gives the extensions and the wrap compartment for a Markdown-only, compact, file-backed editor', () => {
    const { extensions, wrapCompartment } = editorExtensions({ language: 'markdown', compact: true, file: '/tmp/a.md', hooks: null });
    expect(extensions.length).toBeGreaterThan(10);
    expect(wrapCompartment).toBeDefined();
    expect(editorExtensions().extensions.length).toBeGreaterThan(10);
  });
});

describe('the diff editors', () => {
  test('two columns: the original side is read-only, with the unchanged lines collapsed unless asked otherwise', () => {
    const split = track(createMergeViewer(host(), 'a\nb', 'a\nc', 'f.txt'));
    expect(split).toBeInstanceOf(MergeView);
    expect(split.a.state.readOnly).toBe(true);
    expect(split.b.state.doc.toString()).toBe('a\nc');
    const open = track(createCodeEditor(host(), { doc: 'x', merge: { original: null, layout: 'split', collapse: false } }));
    expect(open.a.state.doc.toString()).toBe('');
  });

  test('one column: accept and reject buttons when editable, none when read-only', () => {
    const lines = Array.from({ length: 30 }, (_, i) => `line ${i}`);
    const original = lines.join('\n');
    const modified = [...lines.slice(0, 15), 'changed', ...lines.slice(16)].join('\n');
    const editable = track(createUnifiedMergeViewer(host(), original, modified, { filename: 'f.txt' }));
    expect(editable.dom.querySelector('.cm-deletedChunk button, .cm-chunkButtons')).not.toBeNull();
    const heard: string[] = [];
    const readOnly = track(createUnifiedMergeViewer(host(), original, modified, { filename: 'f.txt', readOnly: true, onDocChange: (update) => heard.push(update.state.doc.toString()) }));
    expect(readOnly.state.readOnly).toBe(true);
    expect(readOnly.dom.querySelector('.cm-chunkButtons')).toBeNull();
    expect(readOnly.dom.textContent).toContain('unchanged lines');
    const expanded = track(createUnifiedMergeViewer(host(), original, modified, { filename: 'f.txt', collapse: false, mergeControls: false }));
    expect(expanded.dom.textContent).not.toContain('unchanged lines');
    const noOriginal = track(createCodeEditor(host(), { doc: 'x', merge: { original: null } }));
    expect(noOriginal.state.doc.toString()).toBe('x');
  });
});

describe('a kind of line end picked in the status bar', () => {
  test('is told, also the one the text has already, until the text is read again', () => {
    const view = track(createCodeEditor(host(), { doc: 'a\r\nb' }));
    expect(editorEolChosen(view)).toBe(false);
    view.dispatch({ effects: chooseEol.of('\r\n') });
    expect(editorEolChosen(view)).toBe(true);
    // The same text read again changes nothing, and what was picked for the one before is gone.
    expect(setEditorText(view, 'a\r\nb')).toBe(false);
    expect(editorEolChosen(view)).toBe(false);
    view.dispatch({ effects: chooseEol.of('\n') });
    expect(setEditorText(view, 'a\r\nb')).toBe(true);
    expect(editorEolChosen(view)).toBe(false);
  });

  test('is heard as a change, though the lines stay, and a cursor move is not', () => {
    let heard = 0;
    const view = track(createCodeEditor(host(), { doc: 'a\r\nb\n', onChange: () => (heard += 1) }));
    view.dispatch({ selection: { anchor: 1 } });
    expect(heard).toBe(0);
    view.dispatch({ effects: chooseEol.of('\r\n') });
    expect(heard).toBe(1);
  });

  test('is that of the edited side of a side by side view, and none without an editor', () => {
    const merge = track(createMergeViewer(host(), 'a', 'b'));
    merge.b.dispatch({ effects: chooseEol.of('\r\n') });
    expect(editorEolChosen(merge)).toBe(true);
    expect(editorText(merge)).toBe('b');
    expect(editorEolChosen(null)).toBe(false);
  });
});

describe('setEditorText', () => {
  test('changes only what differs, keeping the cursor', () => {
    const view = track(createCodeEditor(host(), { doc: 'hello world' }));
    view.dispatch({ selection: { anchor: 11 } });
    expect(setEditorText(view, 'hello brave world')).toBe(true);
    expect(view.state.doc.toString()).toBe('hello brave world');
    expect(view.state.selection.main.head).toBe(17);
    expect(setEditorText(view, 'hello brave world')).toBe(false);
  });

  test('takes the line breaks of the file, even when only they differ', () => {
    const view = track(createCodeEditor(host(), { doc: 'a\nb' }));
    expect(view.state.field(eolField)).toBe('\n');
    expect(setEditorText(view, 'a\r\nb')).toBe(true);
    expect(view.state.doc.toString()).toBe('a\nb');
    expect(view.state.field(eolField)).toBe('\r\n');
    expect(editorText(view)).toBe('a\r\nb');
    expect(setEditorText(view, 'a\r\nc')).toBe(true);
    expect(editorText(view)).toBe('a\r\nc');
  });

  test('puts an empty text for nothing', () => {
    const view = track(createCodeEditor(host(), { doc: 'abc' }));
    expect(setEditorText(view, null)).toBe(true);
    expect(view.state.doc.toString()).toBe('');
    expect(setEditorText(view, undefined)).toBe(false);
  });
});

describe('editorText', () => {
  test('is the text with its line breaks, of the edited side of a merge view, or empty for no editor', () => {
    const view = track(createCodeEditor(host(), { doc: 'a\r\nb' }));
    expect(editorText(view)).toBe('a\r\nb');
    const split = track(createMergeViewer(host(), 'x', 'y\r\nz'));
    expect(editorText(split)).toBe('y\r\nz');
    expect(editorText(null)).toBe('');
    expect(editorText(undefined)).toBe('');
  });
});

describe('the suggestions', () => {
  const context = (doc: string, sources: unknown[]) => {
    const state = EditorState.create({ doc, extensions: EditorState.languageData.of(() => sources.map((autocomplete) => ({ autocomplete }))) });
    return new CompletionContext(state, doc.length, true);
  };
  const labels = (result: CompletionResult | null) => result?.options.map((option) => option.label);

  test("of an editable editor have the words of the file next to the language's, those of a read-only one have none", () => {
    const editable = track(createCodeEditor(host(), { doc: 'alpha alp' }));
    expect(editable.state.languageDataAt('autocomplete', 0)).toContain(completeAnyWord);
    const viewer = track(createReadOnlyViewer(host(), 'alpha alp'));
    expect(viewer.state.languageDataAt('autocomplete', 0)).not.toContain(completeAnyWord);
  });

  test('are none when no source has any', async () => {
    expect(await mergedCompletions(context('x', []))).toBeNull();
    expect(await mergedCompletions(context('x', [() => null, () => ({ from: 0, options: [] })]))).toBeNull();
  });

  test("join the language's list and function, then the words of the file, each name once", async () => {
    const fromFunction = (c: CompletionContext): CompletionResult => ({ from: c.pos - 2, options: [{ label: 'foo', type: 'function' }, { label: 'fob' }] });
    const result = await mergedCompletions(context('foo fo', [completeAnyWord, fromFunction, ['foz', 'fob']]));
    expect(labels(result)).toEqual(['foo', 'fob', 'foz']);
    expect(result?.options[0]?.type).toBe('function');
    expect(result?.from).toBe(4);
  });

  test('leave out a source that starts elsewhere or fails', async () => {
    const elsewhere = (): CompletionResult => ({ from: 0, options: [{ label: 'other' }] });
    const result = await mergedCompletions(
      context('ab', [
        () => ({ from: 1, options: [{ label: 'kept' }] }),
        elsewhere,
        () => {
          throw new Error('broken');
        },
      ]),
    );
    expect(labels(result)).toEqual(['kept']);
  });
});

describe('the languages that colour late', () => {
  const wait = () => new Promise<void>((resolve) => setTimeout(resolve, 20));

  function makeOn(name: string, doc = ''): EditorView {
    return track(createCodeEditor(host(), { doc, filename: name }));
  }

  test('colour a Ruby file once its add-on is loaded, and a second Ruby file at once', async () => {
    const first = makeOn('a.rb', 'puts 1');
    expect(first.state.field(languageNameField)).toBe('Ruby');
    await vi.waitFor(() => expect(loadedAddon('lang-ruby')).not.toBeNull(), ADDON_LOAD);
    await wait();
    const second = makeOn('b.rb', 'puts 2');
    await wait();
    expect(second.state.field(languageNameField)).toBe('Ruby');
  });

  test('leave a file alone that is not of a late language, or whose language the status bar changed meanwhile', async () => {
    const plain = makeOn('a.txt');
    plain.dispatch({ effects: setLanguageName.of('Python') });
    plain.dispatch({ effects: setLanguageName.of('Python') });
    const late = makeOn('a.zig');
    late.dispatch({ effects: setLanguageName.of('Plain Text') });
    await vi.waitFor(() => expect(loadedAddon('lang-zig')).not.toBeNull(), ADDON_LOAD);
    await wait();
    expect(late.state.field(languageNameField)).toBe('Plain Text');
  });

  test('start colouring when the status bar switches a file to a late language', async () => {
    const view = makeOn('a.txt');
    view.dispatch({ effects: setLanguageName.of('Kotlin') });
    await vi.waitFor(() => expect(loadedAddon('languages')).not.toBeNull(), ADDON_LOAD);
    await wait();
    expect(view.state.field(languageNameField)).toBe('Kotlin');
  });

  test('go on plain when the add-on cannot be loaded', async () => {
    vi.doMock('./addons/lang-elixir', () => {
      throw new Error('no chunk');
    });
    const view = makeOn('a.ex', 'IO.puts 1');
    await wait();
    expect(loadedAddon('lang-elixir')).toBeNull();
    expect(view.state.doc.toString()).toBe('IO.puts 1');
  });

  test('do nothing without a page to load into', () => {
    const view = makeOn('a.txt');
    vi.stubGlobal('document', undefined);
    view.dispatch({ effects: setLanguageName.of('Kotlin') });
    vi.unstubAllGlobals();
    expect(view.state.field(languageNameField)).toBe('Kotlin');
  });
});
