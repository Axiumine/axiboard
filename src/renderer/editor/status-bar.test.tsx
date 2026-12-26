// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The editor's status bar: what it says of the cursor, the indentation, the line breaks, the language, Vim and the
// language server, the menus its items open, and the preferences it switches.
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { EditorSelection, EditorState } from '@codemirror/state';
import type { Extension } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import { cursorLabel, indentLabel, lspLabel, lspTitle, statusBar } from './status-bar';
import type { LspStatus } from './status-bar';
import { eolField, indentCompartment, indentationConfig } from './indentation';
import { languageCompartment, languageNameField, setLanguageName } from './languages';
import { PREFS, editorContext, prefExtensions, readPref } from './prefs';
import { languageServerSupport, linkOf, lspStatus } from './lsp-hook';
import { vimMode } from './vim-hook';
import { clearApi, setApi } from '../../../testing/editor/window-api';

let views: EditorView[] = [];

interface Options { doc?: string; readOnly?: boolean; extensions?: Extension[]; indent?: { insertSpaces: boolean; size: number } }

function open({ doc = 'one\ntwo', readOnly = false, extensions = [], indent = { insertSpaces: true, size: 2 } }: Options = {}): EditorView {
  const host = document.createElement('div');
  document.body.appendChild(host);
  const view = new EditorView({
    state: EditorState.create({
      doc,
      extensions: [
        editorContext.of({}), languageNameField, languageCompartment.of([]), eolField, indentCompartment.of(indentationConfig(indent)),
        EditorState.readOnly.of(readOnly), prefExtensions({}), languageServerSupport(), vimMode, statusBar, ...extensions,
      ],
    }),
    parent: host,
  });
  views.push(view);
  return view;
}

const bar = (view: EditorView) => view.dom.querySelector<HTMLElement>('.cm-status-bar');
const item = (view: EditorView, name: string) => view.dom.querySelector<HTMLButtonElement>(`.cm-status-${name}`);
const text = (view: EditorView, name: string) => item(view, name)?.textContent;
const menuLabels = () => [...document.querySelectorAll('.cm-editor-menu .ctx-label')].map(label => label.textContent);
const menuRow = (label: string) => [...document.querySelectorAll<HTMLElement>('.cm-editor-menu .ctx-item')].find(row => row.querySelector('.ctx-label')?.textContent === label);

beforeEach(() => {
  localStorage.clear();
  setApi({});
});
afterEach(() => {
  for (const view of views) view.destroy();
  views = [];
  document.querySelectorAll('.cm-editor-menu').forEach(menu => menu.remove());
  document.body.innerHTML = '';
  clearApi();
  Reflect.deleteProperty(window, 'selectProject');
  vi.restoreAllMocks();
});

describe('the labels', () => {
  test('the cursor: line and column (a tab counts to its stop), what is selected, or how many selections', () => {
    const state = (doc: string, selection: EditorSelection) => EditorState.create({ doc, selection, extensions: [EditorState.allowMultipleSelections.of(true)] });
    expect(cursorLabel(state('abc\ndef', EditorSelection.single(0)))).toBe('Ln 1, Col 1');
    expect(cursorLabel(state('abc\ndef', EditorSelection.single(6)))).toBe('Ln 2, Col 3');
    expect(cursorLabel(state('\tx', EditorSelection.single(1)))).toBe('Ln 1, Col 5');
    expect(cursorLabel(state('abcdef', EditorSelection.single(1, 4)))).toBe('Ln 1, Col 5 (3 selected)');
    const two = EditorSelection.create([EditorSelection.range(0, 1), EditorSelection.range(3, 4)]);
    expect(cursorLabel(state('abcdef', two))).toBe('Ln 1, Col 2 (2 selections)');
  });

  test('the indentation: spaces or a tab, and the size', () => {
    expect(indentLabel(EditorState.create({ extensions: [indentationConfig({ insertSpaces: true, size: 4 })] }))).toBe('Spaces: 4');
    expect(indentLabel(EditorState.create({ extensions: [indentationConfig({ insertSpaces: false, size: 8 })] }))).toBe('Tab Size: 8');
  });

  test.each<[LspStatus | null | undefined, string]>([
    [null, ''], [undefined, ''],
    [{ state: 'ready', label: 'TypeScript and JavaScript' }, '{ } TypeScript'],
    [{ state: 'ready', label: 'Python, Ruby' }, '{ } Python'],
    [{ state: 'ready' }, '{ } Language server'],
    [{ state: 'starting', label: 'Go' }, '{ } Go …'],
    [{ state: 'indexing', label: 'Go' }, '{ } Go …'],
    [{ state: 'error', label: 'Go' }, '{ } Go ⚠'],
    [{ state: 'not-installed', label: 'Go' }, '{ } Go (not installed)'],
    [{ state: 'off', label: 'Go' }, '{ } Go (off)'],
    [{ state: 'too-many', label: 'Go' }, '{ } Go (paused)'],
    [{ state: 'elsewhere', label: 'Go' }, '{ } Go'],
    [{ state: 'stopped', label: 'Go' }, '{ } Go (stopped)'],
    [{ state: 'unheard-of', label: 'Go' }, '{ } Go'],
  ])('the server %j reads %j in the bar', (status, label) => {
    expect(lspLabel(status)).toBe(label);
  });

  test.each<[LspStatus | null | undefined, string]>([
    [null, ''], [undefined, ''],
    [{ state: 'ready', label: 'Go' }, 'Go: running'],
    [{ state: 'restarted', label: 'Go' }, 'Go: running'],
    [{ state: 'starting', label: 'Go' }, 'Go: starting'],
    [{ state: 'indexing', label: 'Go' }, 'Go: indexing'],
    [{ state: 'indexing', label: 'Go', message: '40%' }, 'Go: 40%'],
    [{ state: 'error', label: 'Go' }, 'Go: stopped with an error'],
    [{ state: 'error', label: 'Go', message: 'crashed' }, 'Go: crashed'],
    [{ state: 'not-installed', label: 'Go', install: 'go install gopls' }, 'Go: not installed: go install gopls'],
    [{ state: 'not-installed', label: 'Go' }, 'Go: not installed: '],
    [{ state: 'off', label: 'Go' }, 'Go: off for this project (its Settings tab)'],
    [{ state: 'too-many', label: 'Go' }, 'Go: not started: too many language servers are running'],
    [{ state: 'elsewhere', label: 'Go' }, 'Go: serving another editor of this file'],
    [{ state: 'stopped', label: 'Go' }, 'Go: stopped'],
    [{ state: 'stopped', label: 'Go', message: 'exit 1' }, 'Go: exit 1'],
    [{ state: 'unheard-of', label: 'Go' }, 'Go: unheard-of'],
  ])('the server %j says %j on hover', (status, title) => {
    expect(lspTitle(status)).toBe(title);
  });
});

describe('the bar of an editor', () => {
  test('shows the cursor, the indentation, the line break, the encoding and the language', () => {
    const view = open();
    expect(bar(view)).not.toBeNull();
    expect(text(view, 'cursor')).toBe('Ln 1, Col 1');
    expect(text(view, 'indent')).toBe('Spaces: 2');
    expect(text(view, 'eol')).toBe('LF');
    expect(text(view, 'encoding')).toBe('UTF-8');
    expect(text(view, 'language')).toBe('Markdown');
    expect(item(view, 'vim')?.hidden).toBe(true);
    expect(item(view, 'lsp')?.hidden).toBe(true);
    expect(item(view, 'eol')?.disabled).toBe(false);
  });

  test('follows the cursor and the text; a byte order mark is said', () => {
    const view = open({ doc: '﻿one\ntwo' });
    expect(text(view, 'encoding')).toBe('UTF-8 with BOM');
    view.dispatch({ selection: { anchor: 6, head: 8 } });
    expect(text(view, 'cursor')).toBe('Ln 2, Col 4 (2 selected)');
    view.dispatch({ changes: { from: 0, to: 1 } });
    expect(text(view, 'encoding')).toBe('UTF-8');
  });

  test('a transaction that changes nothing it shows is not drawn again', () => {
    const view = open();
    const cursor = item(view, 'cursor');
    if (!cursor) throw new Error('the bar has a cursor item');
    cursor.textContent = 'kept';
    view.dispatch({ scrollIntoView: true });
    expect(cursor.textContent).toBe('kept');
    view.dispatch({ selection: { anchor: 1 } });
    expect(cursor.textContent).toBe('Ln 1, Col 2');
  });

  test('the items that are not choices are plain text; the others are buttons that leave the editor\'s focus alone', () => {
    const view = open();
    expect(item(view, 'encoding')?.tagName).toBe('SPAN');
    expect(item(view, 'vim')?.tagName).toBe('SPAN');
    for (const name of ['cursor', 'indent', 'eol', 'lsp', 'language', 'whitespace', 'minimap', 'sticky']) {
      const button = item(view, name);
      expect(button?.tagName, name).toBe('BUTTON');
      const press = new MouseEvent('mousedown', { bubbles: true, cancelable: true });
      button?.dispatchEvent(press);
      expect(press.defaultPrevented, name).toBe(true);
    }
  });

  test('shows the Vim mode while Vim is on', () => {
    const view = open({ extensions: [vimMode.init(() => 'VISUAL LINE')] });
    expect(item(view, 'vim')?.hidden).toBe(false);
    expect(text(view, 'vim')).toBe('-- VISUAL LINE --');
  });

  test('shows the language server, its state and its hover text', () => {
    const view = open({ extensions: [lspStatus.init(() => ({ label: 'TypeScript and JavaScript', state: 'indexing', message: '40%' }))] });
    const server = item(view, 'lsp');
    expect(server?.hidden).toBe(false);
    expect(server?.textContent).toBe('{ } TypeScript …');
    expect(server?.title).toBe('TypeScript and JavaScript: 40%');
    expect(server?.dataset.state).toBe('indexing');
  });

  test('a server status without a state has an empty state', () => {
    const view = open({ extensions: [lspStatus.init(() => ({ label: 'Go' }))] });
    expect(item(view, 'lsp')?.dataset.state).toBe('');
  });
});

describe('the preferences on the left', () => {
  test('a preference the editor does not have has no switch', () => {
    const minimap = PREFS.get('minimap');
    PREFS.delete('minimap');
    try {
      const view = open();
      expect(item(view, 'minimap')).toBeNull();
      expect(item(view, 'sticky')).not.toBeNull();
    } finally {
      if (minimap) PREFS.set('minimap', minimap);
    }
  });

  test('whitespace, the minimap and sticky scroll are switches that show their state', () => {
    const view = open();
    expect(item(view, 'whitespace')?.getAttribute('aria-pressed')).toBe('false');
    expect(item(view, 'minimap')?.getAttribute('aria-pressed')).toBe('true');
    expect(item(view, 'sticky')?.classList.contains('on')).toBe(true);
    expect(item(view, 'whitespace')?.textContent).toBe('¶');
    expect(item(view, 'minimap')?.querySelector('svg')).not.toBeNull();
    expect(item(view, 'whitespace')?.title).toBe('Show Whitespace');
  });

  test('a click flips the preference for every editor, and the switch follows', () => {
    const view = open();
    item(view, 'whitespace')?.click();
    expect(readPref('whitespace')).toBe(true);
    expect(item(view, 'whitespace')?.getAttribute('aria-pressed')).toBe('true');
    expect(item(view, 'whitespace')?.classList.contains('on')).toBe(true);
    item(view, 'minimap')?.click();
    expect(item(view, 'minimap')?.getAttribute('aria-pressed')).toBe('false');
  });
});

describe('the cursor item', () => {
  test('opens the go-to-line bar', () => {
    const view = open();
    item(view, 'cursor')?.click();
    const input = view.dom.parentElement?.querySelector<HTMLInputElement>('input[aria-label="Go to line"]');
    expect(input).not.toBeNull();
    expect(input?.closest<HTMLElement>('.terminal-search-bar')?.style.display).toBe('flex');
  });
});

describe('the indentation menu', () => {
  test('lists the sizes with the current one ticked, and the conversions', () => {
    const view = open({ indent: { insertSpaces: true, size: 4 } });
    item(view, 'indent')?.click();
    expect(menuLabels()).toEqual([
      'Indent Using Spaces: 2', 'Indent Using Spaces: 4', 'Indent Using Spaces: 8',
      'Indent Using Tabs: 2', 'Indent Using Tabs: 4', 'Indent Using Tabs: 8',
      'Convert Indentation to Spaces', 'Convert Indentation to Tabs',
    ]);
    const ticked = [...document.querySelectorAll('.cm-editor-menu .ctx-item')].filter(row => row.querySelector('.ctx-icon')?.textContent === '✓');
    expect(ticked.map(row => row.querySelector('.ctx-label')?.textContent)).toEqual(['Indent Using Spaces: 4']);
    expect(document.querySelectorAll('.cm-editor-menu .ctx-sep')).toHaveLength(1);
  });

  test('ticks the tab size when the editor indents with tabs', () => {
    const view = open({ indent: { insertSpaces: false, size: 8 } });
    item(view, 'indent')?.click();
    const ticked = [...document.querySelectorAll('.cm-editor-menu .ctx-item')].filter(row => row.querySelector('.ctx-icon')?.textContent === '✓');
    expect(ticked.map(row => row.querySelector('.ctx-label')?.textContent)).toEqual(['Indent Using Tabs: 8']);
  });

  test('a choice changes the indentation, and the bar says so; the focus goes back to the editor', () => {
    const view = open();
    const focus = vi.spyOn(view, 'focus');
    item(view, 'indent')?.click();
    menuRow('Indent Using Tabs: 4')?.click();
    expect(text(view, 'indent')).toBe('Tab Size: 4');
    document.body.dispatchEvent(new Event('pointerdown', { bubbles: true }));
    item(view, 'indent')?.click();
    menuRow('Indent Using Spaces: 8')?.click();
    expect(text(view, 'indent')).toBe('Spaces: 8');
    expect(focus).toHaveBeenCalled();
  });

  test('Convert Indentation rewrites the lines, as one change, and keeps the size', () => {
    const view = open({ doc: 'a\n    b\n        c', indent: { insertSpaces: true, size: 4 } });
    item(view, 'indent')?.click();
    menuRow('Convert Indentation to Tabs')?.click();
    expect(view.state.doc.toString()).toBe('a\n\tb\n\t\tc');
    expect(text(view, 'indent')).toBe('Tab Size: 4');
    item(view, 'indent')?.click();
    menuRow('Convert Indentation to Spaces')?.click();
    expect(view.state.doc.toString()).toBe('a\n    b\n        c');
    // Nothing to convert: the text is left as it is.
    item(view, 'indent')?.click();
    menuRow('Convert Indentation to Spaces')?.click();
    expect(view.state.doc.toString()).toBe('a\n    b\n        c');
  });

  test('a read-only editor cannot convert', () => {
    const view = open({ doc: '\tx', readOnly: true });
    item(view, 'indent')?.click();
    expect(menuRow('Convert Indentation to Spaces')?.classList.contains('disabled')).toBe(true);
    menuRow('Convert Indentation to Spaces')?.click();
    expect(view.state.doc.toString()).toBe('\tx');
  });
});

describe('the line break menu', () => {
  test('LF and CRLF, the current one ticked; a choice sets it', () => {
    const view = open();
    item(view, 'eol')?.click();
    expect(menuLabels()).toEqual(['LF', 'CRLF']);
    expect(menuRow('LF')?.querySelector('.ctx-icon')?.textContent).toBe('✓');
    expect(menuRow('CRLF')?.querySelector('.ctx-icon')?.textContent).toBe('');
    menuRow('CRLF')?.click();
    expect(text(view, 'eol')).toBe('CRLF');
    item(view, 'eol')?.click();
    expect(menuRow('CRLF')?.querySelector('.ctx-icon')?.textContent).toBe('✓');
    menuRow('LF')?.click();
    expect(text(view, 'eol')).toBe('LF');
  });

  test('in a read-only editor the item is off and opens nothing', () => {
    const view = open({ readOnly: true });
    expect(item(view, 'eol')?.disabled).toBe(true);
    item(view, 'eol')?.click();
    expect(document.querySelector('.cm-editor-menu')).toBeNull();
    // Whatever gets a click through the disabled button, the editor is still read-only.
    const button = item(view, 'eol');
    if (button) button.disabled = false;
    button?.click();
    expect(document.querySelector('.cm-editor-menu')).toBeNull();
  });
});

describe('the language menu', () => {
  test('lists every language in order with the current one ticked; a choice colours the file and says so', () => {
    const view = open();
    item(view, 'language')?.click();
    const labels = menuLabels();
    expect(labels).toEqual([...labels].sort((a, b) => a.localeCompare(b)));
    expect(labels).toContain('Python');
    expect(menuRow('Markdown')?.querySelector('.ctx-icon')?.textContent).toBe('✓');
    menuRow('Python')?.click();
    expect(text(view, 'language')).toBe('Python');
    expect(view.state.field(languageNameField)).toBe('Python');
  });

  test('follows a language set from outside', () => {
    const view = open();
    view.dispatch({ effects: setLanguageName.of('Rust') });
    expect(text(view, 'language')).toBe('Rust');
  });
});

describe('the language server menu', () => {
  const server = (status: LspStatus, extra: Options = {}) => open({ ...extra, extensions: [lspStatus.init(() => status)] });

  test('a running server can be restarted, and the language servers turned off', () => {
    const lspRestart = vi.fn();
    setApi({ lspRestart });
    const view = server({ label: 'Go', state: 'ready', sessionId: 's1' });
    item(view, 'lsp')?.click();
    expect(menuLabels()).toEqual(['Restart Language Server', 'Turn Language Servers Off']);
    menuRow('Restart Language Server')?.click();
    expect(lspRestart).toHaveBeenCalledWith('s1');
    item(view, 'lsp')?.click();
    menuRow('Turn Language Servers Off')?.click();
    expect(readPref('languageServers')).toBe(false);
  });

  test('a stopped server can be started again', () => {
    for (const state of ['stopped', 'too-many']) {
      const view = server({ label: 'Go', state });
      const link = linkOf(view);
      if (!link) throw new Error('the editor has its link');
      const attach = vi.spyOn(link, 'attach');
      item(view, 'lsp')?.click();
      expect(menuLabels()).toEqual(['Start Language Server', 'Turn Language Servers Off']);
      menuRow('Start Language Server')?.click();
      expect(attach).toHaveBeenCalledTimes(1);
      view.destroy();
    }
  });

  test('a session without a restart in the API, and a server in any other state, offers no restart or start', () => {
    setApi({});
    const view = server({ label: 'Go', state: 'ready', sessionId: 's1' });
    item(view, 'lsp')?.click();
    expect(menuLabels()).toEqual(['Turn Language Servers Off']);
  });

  test('a server that is not installed offers its install command', () => {
    const writeClipboard = vi.fn();
    setApi({ writeClipboard });
    const view = server({ label: 'Go', state: 'not-installed', install: 'go install gopls', command: 'go' });
    item(view, 'lsp')?.click();
    expect(menuLabels()).toEqual(['Copy Install Command', 'Turn Language Servers Off']);
    expect(document.querySelector('.cm-editor-menu .ctx-hint')?.textContent).toBe('go');
    menuRow('Copy Install Command')?.click();
    expect(writeClipboard).toHaveBeenCalledWith('go install gopls');
  });

  test('a command without a hint, and an install command for a server that is installed, are not offered', () => {
    const view = server({ label: 'Go', state: 'not-installed', install: 'x' });
    item(view, 'lsp')?.click();
    expect(document.querySelector('.cm-editor-menu .ctx-hint')).toBeNull();
    document.querySelectorAll('.cm-editor-menu').forEach(menu => menu.remove());
    const other = server({ label: 'Go', state: 'ready', install: 'x' });
    item(other, 'lsp')?.click();
    expect(menuLabels()).toEqual(['Turn Language Servers Off']);
  });

  test('the project\'s language server settings open through the main window', () => {
    const selectProject = vi.fn();
    Reflect.set(window, 'selectProject', selectProject);
    const view = server({ label: 'Go', state: 'ready', projectId: 'p1' });
    item(view, 'lsp')?.click();
    expect(menuLabels()).toEqual(['Project Language Servers…', 'Turn Language Servers Off']);
    menuRow('Project Language Servers…')?.click();
    expect(selectProject).toHaveBeenCalledWith('p1', { tab: 'settings' });
  });

  test('without a main window to open it, the project settings are not offered', () => {
    const view = server({ label: 'Go', state: 'ready', projectId: 'p1' });
    item(view, 'lsp')?.click();
    expect(menuLabels()).toEqual(['Turn Language Servers Off']);
  });

  test('with no status the menu is empty', () => {
    const view = open();
    item(view, 'lsp')?.click();
    expect(menuLabels()).toEqual([]);
  });
});
