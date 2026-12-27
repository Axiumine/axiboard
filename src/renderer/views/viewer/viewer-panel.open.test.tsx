// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The viewer panel (viewer-panel.ts), opening a text file: the editor each page can make, a file opened again or
// another one, wrap, the Markdown and JSON previews, the buttons a file kind shows, syntax and unsaved changes.
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

vi.mock('../../ui/overlay-target', () => ({ alertOnTarget: () => {} }));

import { must } from '../../../../testing/test-dom';
import type { ViewerSyntax } from './viewer-panel';
import { editorOf, installPanelWorld, makePanel, removePanelWorld } from './viewer-panel.scenarios';
import type { PanelWorld } from './viewer-panel.scenarios';
import { callsOf } from '../../../../testing/must';
import { unchecked } from '../../../../testing/stand-in';

let world: PanelWorld;

beforeEach(() => {
  localStorage.clear();
  world = installPanelWorld();
});

afterEach(() => {
  removePanelWorld();
  document.body.replaceChildren();
  vi.restoreAllMocks();
});

describe('the editor of a file', () => {
  test('is made with the text, the file, the language and the marks of a file that can be saved', () => {
    const panel = makePanel({ language: 'auto' });
    panel.open('app.js', '/repo/app.js', 'let a;');
    const options = editorOf(panel).options;
    expect([options.doc, options.filename, options.language, options.wrap, options.changeMarks, options.file]).toEqual(['let a;', '/repo/app.js', 'auto', false, true, '/repo/app.js']);
    expect(Object.keys(unchecked<object>(options.hooks))).toEqual(['openLocation', 'remember', 'edits', 'back', 'forward']);
    expect(editorOf(panel).dom.parentElement).toBe(panel.editorEl);
  });

  test('is told of a file on a Windows drive, and not of one that is not a path', () => {
    const win = makePanel({ language: 'markdown', autosaveMs: 500 });
    win.open('a.txt', 'C:\\repo\\a.txt', 'x');
    expect([editorOf(win).options.file, editorOf(win).options.language, editorOf(win).options.changeMarks]).toEqual(['C:\\repo\\a.txt', 'markdown', false]);
    const bare = makePanel({ noSave: true });
    bare.open('Note', 'note', 'x');
    expect([editorOf(bare).options.file, editorOf(bare).options.changeMarks]).toEqual([null, false]);
    const none = makePanel();
    none.open('Note', '', 'x');
    expect(editorOf(none).options.file).toBeNull();
  });

  test('is an editable viewer in a page without the code editor, a plan editor for Markdown', () => {
    world.without('createCodeEditor');
    const auto = makePanel({ language: 'auto' });
    auto.open('a.txt', '/a.txt', 'text');
    expect([editorOf(auto).options.name, editorOf(auto).text]).toEqual(['/a.txt', 'text']);
    const plan = makePanel({ language: 'markdown' });
    plan.open('a.md', '/a.md', 'plan text');
    expect(editorOf(plan).text).toBe('plan text');
    plan.open('empty.md', '/empty.md', '');
    expect(editorOf(plan).text).toBe('');
    const blank = makePanel({ language: 'markdown' });
    blank.open('b.md', '/b.md', '');
    expect(editorOf(blank).dispatched.filter((spec) => spec.changes)).toEqual([]);
  });

  test('takes the same file again as new text in the same editor, with or without the editor module to set it', () => {
    const panel = makePanel();
    panel.open('a.txt', '/a.txt', 'one');
    const view = editorOf(panel);
    panel.open('a.txt', '/a.txt', 'two');
    expect(editorOf(panel)).toBe(view);
    expect(view.text).toBe('two');
    world.without('cmSetText');
    panel.open('a.txt', '/a.txt', 'three');
    expect(view.text).toBe('three');
    expect(view.dispatched.filter((spec) => spec.changes).at(-1)?.changes?.insert).toBe('three');
  });

  test('is made again for another file, with the bars of the old editor forgotten', () => {
    const panel = makePanel();
    panel.open('a.txt', '/a.txt', 'one');
    const first = editorOf(panel);
    Object.assign(panel.editorEl, { _cmSearchBar: 1, _cmGotoLine: 2, _cmSymbolPicker: 3 });
    panel.open('b.txt', '/b.txt', 'two');
    expect(first.destroyed).toBe(true);
    expect(editorOf(panel)).not.toBe(first);
    expect(['_cmSearchBar', '_cmGotoLine', '_cmSymbolPicker'].some((name) => name in panel.editorEl)).toBe(false);
    expect(panel.editorEl.children).toHaveLength(1);
  });

  test('gives Markdown line wrapping and other files none, and leaves an editor without the compartment alone', () => {
    const panel = makePanel();
    panel.open('a.md', '/a.md', '# a');
    expect([panel.wrapMode, editorOf(panel).wrapExtensions]).toEqual([true, ['LINE_WRAPPING']]);
    expect(panel.toolbar.wrapBtn?.classList.contains('active')).toBe(true);
    panel.open('a.txt', '/a.txt', 'a');
    expect([panel.wrapMode, editorOf(panel).wrapExtensions]).toEqual([false, [[]]]);
    editorOf(panel)._wrapCompartment = unchecked(undefined);
    panel.open('a.txt', '/a.txt', 'again');
    expect(editorOf(panel).wrapExtensions).toEqual([[]]);
    panel._toggleWrap();
    expect(panel.wrapMode).toBe(false);
    const empty = makePanel();
    empty._toggleWrap();
    expect(empty.wrapMode).toBe(false);
  });

  test('toggles the wrap of the editor and the button', () => {
    const panel = makePanel();
    panel.open('a.txt', '/a.txt', 'a');
    panel._toggleWrap();
    expect([panel.wrapMode, editorOf(panel).wrapExtensions.at(-1)]).toEqual([true, 'LINE_WRAPPING']);
    panel._toggleWrap();
    expect([panel.wrapMode, editorOf(panel).wrapExtensions.at(-1)]).toEqual([false, []]);
  });

  test('keeps the editor text when read without the editor module', () => {
    const panel = makePanel();
    expect(panel.getContent()).toBe('');
    panel.open('a.txt', '/a.txt', 'abc');
    world.without('cmGetText');
    expect(panel.getContent()).toBe('abc');
  });
});

describe('the buttons of a file kind', () => {
  test('shows Preview for Markdown, HTML and JSON, hides it for other files, and hides Share and Reveal without a file', () => {
    world.api.platform = 'darwin';
    const panel = makePanel();
    const preview = must(panel.toolbar.previewBtn);
    const shown = (): boolean => preview.style.display !== 'none';
    expect(shown()).toBe(false);
    for (const [name, expected] of [
      ['a.md', true],
      ['a.mdx', true],
      ['a.markdown', true],
      ['a.json', true],
      ['a.jsonc', true],
      ['a.html', true],
      ['a.js', false],
    ] as const) {
      panel.open(name, `/${name}`, '{}');
      expect([name, shown()]).toEqual([name, expected]);
    }
    expect([panel.toolbar.shareBtn?.style.display, panel.toolbar.revealBtn?.style.display]).toEqual(['', '']);
    panel.open('Untitled', '', '');
    expect([panel.toolbar.shareBtn?.style.display, panel.toolbar.revealBtn?.style.display]).toEqual(['none', 'none']);
  });

  test('opens a panel without a file as Markdown when it is a Markdown panel', () => {
    expect(makePanel({ language: 'markdown' })._isMarkdown('')).toBe(true);
    expect(makePanel({ language: 'auto' })._isMarkdown('')).toBe(false);
    expect(makePanel()._isJson('')).toBe(false);
  });

  test('labels the Preview button for the file kind', () => {
    const panel = makePanel();
    panel.open('a.md', '/a.md', '# a');
    expect(panel._previewLabel()).toBe('Toggle markdown preview');
    panel.open('a.json', '/a.json', '{}');
    expect(panel._previewLabel()).toBe('Back to editor');
    panel._togglePreview();
    expect(panel._previewLabel()).toBe('Read JSON as a tree');
    panel.open('a.html', '/a.html', '<p>a</p>');
    panel.previewMode = false;
    expect(panel._previewLabel()).toBe('Preview HTML');
  });
});

describe('the Markdown preview', () => {
  test('opens formatted when the choice stored says so, and goes back to the editor with the button', () => {
    localStorage.setItem('md', 'true');
    const panel = makePanel({ storageKey: 'md', previewByDefault: false });
    panel.open('a.md', '/a.md', '# Title\n\n[link](#x)');
    expect(panel.previewMode).toBe(true);
    expect(panel.previewEl.innerHTML).toContain('<h1>Title</h1>');
    expect(panel.previewEl.style.display).toBe('block');
    expect(panel.editorEl.style.display).toBe('none');
    expect(panel.toolbar.previewBtn?.getAttribute('aria-pressed')).toBe('true');
    panel._togglePreview();
    expect([panel.previewMode, localStorage.getItem('md'), panel.previewEl.style.display, panel.editorEl.style.display]).toEqual([false, 'false', 'none', '']);
  });

  test('reads the images of the file from its folder, and leaves a script of the file out of the page', () => {
    const panel = makePanel({ storageKey: 'md', previewByDefault: true });
    panel.open('a.md', '/docs/a.md', '![logo](img/logo.png)\n\n<img src=x onerror=alert(1)>');
    expect(panel.previewEl.querySelector('img')?.getAttribute('src')).toBe('file:///docs/img/logo.png');
    expect(panel.previewEl.innerHTML).not.toContain('onerror');
  });

  test('does not toggle for a file that has no preview, nor store a choice for a panel without a key', () => {
    const panel = makePanel();
    panel.open('a.js', '/a.js', 'x');
    panel._togglePreview();
    expect(panel.previewMode).toBe(false);
    panel.open('a.md', '/a.md', '# a');
    panel._togglePreview();
    expect(panel.previewMode).toBe(true);
    expect(localStorage).toHaveLength(0);
  });

  test('is set only when it is not already so', () => {
    const panel = makePanel({ storageKey: 'md' });
    panel.open('a.md', '/a.md', '# a');
    panel._setPreview(false);
    expect(panel.previewMode).toBe(false);
    panel._setPreview(true);
    panel._setPreview(true);
    expect(panel.previewMode).toBe(true);
  });

  test('closes the find bar of the preview when it goes, and draws it again when the text is drawn again', () => {
    const panel = makePanel({ storageKey: 'md' });
    panel.open('a.md', '/a.md', '# a');
    panel._togglePreview();
    panel.openFind();
    const find = must(world.finds.at(0));
    expect(find.log).toEqual(['open']);
    panel._renderPreview();
    expect(find.log.at(-1)).toBe('refresh');
    panel._togglePreview();
    expect(find.log).toContain('close:false');
  });
});

describe('the JSON preview', () => {
  test('opens as a tree, remembers apart from Markdown that the user chose to edit, and keeps the open nodes of the file', () => {
    const panel = makePanel({ storageKey: 'md' });
    panel.open('a.json', '/a.json', '{"a": {"b": 1}}');
    expect([panel.previewMode, panel.previewEl.className]).toEqual([true, 'json-reader']);
    expect(panel.previewEl.querySelectorAll('details').length).toBeGreaterThan(1);
    const state = panel._jsonState;
    panel.open('a.json', '/a.json', '{"a": {"b": 2}}');
    expect(panel._jsonState).toBe(state);
    panel._togglePreview();
    expect(localStorage.getItem('md:json')).toBe('false');
    expect(localStorage.getItem('md')).toBeNull();
    panel.open('a.json', '/a.json', '{}');
    expect(panel.previewMode).toBe(false);
    panel.open('b.json', '/b.json', '{}');
    expect(panel._jsonState).not.toBe(state);
  });

  test('says where a broken file breaks, and Show in editor goes there without choosing to stop reading JSON as a tree', () => {
    const panel = makePanel({ storageKey: 'md' });
    panel.open('a.json', '/a.json', '{\n  "a": }');
    expect(panel.previewEl.querySelector('.json-reader-error div')?.textContent).toBe('This file is not valid JSON: Expected a value (line 2, column 8).');
    must(panel.previewEl.querySelector<HTMLElement>('.json-reader-jump')).click();
    expect(panel.previewMode).toBe(false);
    expect(editorOf(panel).head).toBe(9);
    // Opening it as a tree stored the choice; going to the error does not take it back.
    expect(localStorage.getItem('md:json')).toBe('true');
    panel._togglePreview();
    localStorage.removeItem('md:json');
    must(panel.previewEl.querySelector<HTMLElement>('.json-reader-jump')).click();
    expect(localStorage.getItem('md:json')).toBeNull();
  });

  test('has no key to remember a choice in a panel without a storage key, and reads a .jsonc with comments', () => {
    const panel = makePanel();
    panel.open('a.jsonc', '/a.jsonc', '// note\n{"a": 1,}');
    expect(panel.previewEl.querySelector('.json-reader-error')).toBeNull();
    expect(panel._jsonPreviewKey()).toBeNull();
    panel._togglePreview();
    expect(localStorage).toHaveLength(0);
    panel.open('bad.json', '/bad.json', '{');
    must(panel.previewEl.querySelector<HTMLElement>('.json-reader-jump')).click();
    expect(panel.previewMode).toBe(false);
  });
});

describe('what a file says of itself', () => {
  test('keeps the syntax check of the file and tells the host when it changes', () => {
    const onSyntaxChange = vi.fn<(syntax: ViewerSyntax) => void>();
    const check = vi.fn((_file: string, text: string) => (text.includes('bad') ? { errors: 1, warnings: 0, first: 'line 1' } : null));
    Object.assign(window, { cmSyntaxCheck: check });
    const panel = makePanel({ onSyntaxChange });
    panel.open('.env', '/.env', 'A=1');
    expect(panel.syntax).toBeNull();
    editorOf(panel).type('bad');
    expect(panel.syntax).toEqual({ errors: 1, warnings: 0, first: 'line 1' });
    editorOf(panel).type('bad again');
    expect(onSyntaxChange).toHaveBeenCalledTimes(1);
    check.mockReturnValueOnce({ errors: 1, warnings: 2, first: 'line 1' });
    editorOf(panel).type('bad more');
    editorOf(panel).type('fine');
    expect(onSyntaxChange.mock.calls.map(([syntax]) => syntax)).toEqual([{ errors: 1, warnings: 0, first: 'line 1' }, { errors: 1, warnings: 2, first: 'line 1' }, null]);
  });

  test('finds no syntax in a page without the check', () => {
    world.without('cmSyntaxCheck');
    const panel = makePanel();
    panel.open('.env', '/.env', 'A=1');
    expect(panel.syntax).toBeNull();
  });

  test('says unsaved changes come and go, and shows them in the toolbar', () => {
    const onDirtyChange = vi.fn();
    const panel = makePanel({ onDirtyChange });
    panel.open('a.txt', '/a.txt', 'one');
    expect(panel.isDirty()).toBe(false);
    editorOf(panel).type('two');
    editorOf(panel).type('three');
    expect(panel.isDirty()).toBe(true);
    expect(panel.toolbar.dirtyEl.hidden).toBe(false);
    editorOf(panel).type('one');
    expect(callsOf(onDirtyChange)).toEqual([[true], [false]]);
    panel.destroy();
    expect(panel.isDirty()).toBe(false);
  });

  test('keeps the line breaks of a file of mixed endings from counting as a change', () => {
    const panel = makePanel();
    panel.open('a.txt', '/a.txt', 'a\r\nb');
    Object.assign(window, { cmGetText: (view: { text: string }) => view.text.replace(/\r\n/g, '\n') });
    panel.open('a.txt', '/a.txt', 'a\r\nb');
    expect(panel.isDirty()).toBe(false);
  });

  test('shows a notice for a file that is no longer on disk, and keeps it dirty until saved', () => {
    const panel = makePanel();
    panel.open('gone.txt', '/gone.txt', 'what it was', { missing: true });
    expect(panel.noticeEl.textContent).toBe('This file is no longer on disk. Save writes it again.');
    expect(panel.noticeEl.hidden).toBe(false);
    expect(panel.isDirty()).toBe(true);
    panel.open('here.txt', '/here.txt', 'ok');
    expect(panel.noticeEl.hidden).toBe(true);
    expect(panel.isDirty()).toBe(false);
  });

  test('a file that is not there yet opens empty to be written: nothing to save until something is typed, and no preview of it', () => {
    const options = { language: 'markdown', storageKey: 'viewer.preview', previewByDefault: true };
    const panel = makePanel(options);
    panel.open('CLAUDE.md', '/repo/CLAUDE.md', '', { missing: true });
    expect(panel.noticeEl.textContent).toBe('This file is not there yet. Save makes it.');
    expect([panel.isDirty(), panel.previewMode]).toEqual([false, false]);
    editorOf(panel).type('# Rules');
    expect(panel.isDirty()).toBe(true);
    // One that was there shows what it was, as any other file.
    const known = makePanel(options);
    known.open('gone.md', '/repo/gone.md', '# Was', { missing: true });
    expect(known.previewMode).toBe(true);
  });

  test('goes to the line a search result names', () => {
    const panel = makePanel();
    panel.open('a.txt', '/a.txt', 'one\ntwo\nthree', { line: 2, column: 3 });
    expect(editorOf(panel).head).toBe(6);
    panel.open('a.txt', '/a.txt', 'one\ntwo\nthree', {});
    expect(editorOf(panel).head).toBe(6);
  });

  test('is shown only while it is in the page with a file in it', () => {
    const panel = makePanel();
    expect(panel.isShown()).toBe(false);
    panel.open('a.txt', '/a.txt', 'a');
    expect(panel.isShown()).toBe(true);
    const hidden = makePanel({}, false);
    hidden.open('a.txt', '/a.txt', 'a');
    expect(hidden.isShown()).toBe(false);
    panel.container.remove();
    expect(panel.isShown()).toBe(false);
  });
});
