// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The editor tabs' markup (EditorTabsView.tsx): the bar of tabs, what a tab shows of its file, the keys and mouse
// buttons of a tab, the slots of the viewers, and the mark of a syntax check.
import { cleanup, fireEvent, render } from '@testing-library/react';
import { afterEach, describe, expect, test } from 'vitest';
import { exactly, must, nth } from '../../../../testing/test-dom';
import { EDITOR_TAB_INVALID_ICON, EDITOR_TAB_VALID_ICON, EditorTabSyntax, EditorTabsView, editorTabSyntaxTitle } from './EditorTabsView';
import type { EditorTabRow, EditorTabsHandlers, EditorTabsModel } from './EditorTabsView';
import type { EditorTab } from './editor-tabs';

const tab = (path: string, pinned = false): EditorTab => ({
  path,
  data: {},
  used: 0,
  pinned,
  loaded: true,
  kept: false,
  panel: null,
  element: null,
});

const row = (file: EditorTab, extra: Partial<EditorTabRow> = {}): EditorTabRow => ({
  tab: file,
  label: file.path.split('/').pop() ?? '',
  active: false,
  dirty: false,
  icon: '<i>ico</i>',
  key: 1,
  pinIcon: '',
  syntax: null,
  ...extra,
});

function makeHandlers(): EditorTabsHandlers & { calls: string[] } {
  const calls: string[] = [];
  return {
    calls,
    select: (file) => {
      calls.push(`select:${file.path}`);
    },
    close: (file) => {
      calls.push(`close:${file.path}`);
    },
    menu: (file, at) => {
      const where = 'anchor' in at ? 'anchor' : [at.x, at.y].join(',');
      calls.push(`menu:${file.path}:${where}`);
    },
    part: (name, element) => {
      calls.push(`part:${name}:${element ? 'set' : 'null'}`);
    },
    slot: (file) => {
      calls.push(`slot:${file.path}`);
    },
  };
}

function draw(model: Partial<EditorTabsModel>, handlers = makeHandlers()): { handlers: ReturnType<typeof makeHandlers>; tabs: () => HTMLElement[] } {
  const full: EditorTabsModel = { id: 3, rows: [], emptyHidden: false, slots: [], ...model };
  render(<EditorTabsView model={full} handlers={handlers} />);
  return { handlers, tabs: () => [...document.querySelectorAll<HTMLElement>('.editor-tab')] };
}

afterEach(cleanup);

describe('the bar', () => {
  test('is hidden without tabs and not hidden before the first render, and has the empty message in the body', () => {
    draw({ rows: [], emptyHidden: true });
    expect(document.querySelector('.editor-tab-bar')).toHaveAttribute('hidden');
    expect(document.querySelector('.ws-editor-empty')).toHaveAttribute('hidden');
    expect(document.querySelector('.ws-editor-empty')?.textContent).toBe('Pick a file to read or edit it here.');
    cleanup();
    draw({ rows: null });
    expect(document.querySelector('.editor-tab-bar')).not.toHaveAttribute('hidden');
    expect(document.querySelectorAll('.editor-tab')).toHaveLength(0);
    cleanup();
    const filled = draw({ rows: [row(tab('/a/one.md'))] });
    expect(document.querySelector('.editor-tab-bar')).not.toHaveAttribute('hidden');
    expect(document.querySelector('.editor-tab-bar')?.getAttribute('aria-label')).toBe('Open files');
    expect(filled.handlers.calls.filter((call) => call.startsWith('part:')).sort((a, b) => a.localeCompare(b))).toEqual(['part:bar:set', 'part:body:set', 'part:el:set', 'part:emptyEl:set']);
  });

  test('draws each tab with its icon, label, state classes, title and close button', () => {
    const one = tab('/a/one.md');
    const two = tab('/a/two.md', true);
    draw({ rows: [row(one, { active: true, key: 1 }), row(two, { dirty: true, key: 2, pinIcon: '<i>pin</i>' })] });
    const [first, second] = exactly(2, [...document.querySelectorAll<HTMLElement>('.editor-tab')]);
    expect(first.className).toBe('editor-tab editor-tabs-3 active');
    expect(first.getAttribute('aria-selected')).toBe('true');
    expect(first.title).toBe('/a/one.md');
    expect(first.querySelector('.editor-tab-icon')?.innerHTML).toBe('<i>ico</i>');
    expect(first.querySelector('.editor-tab-pin')).toBeNull();
    expect(first.querySelector('.editor-tab-close')?.getAttribute('title')).toBe('Close');
    expect(second.className).toBe('editor-tab editor-tabs-3 dirty pinned');
    expect(second.getAttribute('aria-selected')).toBe('false');
    expect(second.title).toBe('/a/two.md\nUnsaved changes');
    expect(second.querySelector('.editor-tab-pin')?.innerHTML).toBe('<i>pin</i>');
    expect(second.querySelector('.editor-tab-close')?.getAttribute('title')).toBe('Close (unsaved changes)');
    expect(second.querySelector('.editor-tab-close')?.getAttribute('aria-label')).toBe('Close two.md');
  });

  test('clicks select a tab, its close button closes it, the middle button closes, the menu opens at the pointer', () => {
    const one = tab('/a/one.md');
    const { handlers, tabs } = draw({ rows: [row(one)] });
    const element = nth(tabs(), 0);
    handlers.calls.length = 0;
    fireEvent.click(element);
    fireEvent.click(must(element.querySelector('.editor-tab-close')));
    const down = fireEvent.mouseDown(element, { button: 1 });
    const downLeft = fireEvent.mouseDown(element, { button: 0 });
    fireEvent(element, new MouseEvent('auxclick', { button: 0, bubbles: true, cancelable: true }));
    const aux = fireEvent(element, new MouseEvent('auxclick', { button: 1, bubbles: true, cancelable: true }));
    const menu = fireEvent.contextMenu(element, { clientX: 5, clientY: 9 });
    expect([down, downLeft, aux, menu]).toEqual([false, true, false, false]);
    expect(handlers.calls).toEqual(['select:/a/one.md', 'close:/a/one.md', 'close:/a/one.md', 'menu:/a/one.md:5,9']);
  });

  test('keys: Enter and Space select, Delete closes, the arrows move the focus, the menu keys open the menu', () => {
    const { handlers, tabs } = draw({ rows: [row(tab('/a/one.md'), { key: 1 }), row(tab('/a/two.md'), { key: 2 })] });
    const [one, two] = exactly(2, tabs());
    handlers.calls.length = 0;
    const key = (target: HTMLElement, init: KeyboardEventInit): boolean => fireEvent.keyDown(target, init);
    expect(key(one, { key: 'Enter' })).toBe(false);
    expect(key(one, { key: ' ' })).toBe(false);
    expect(key(one, { key: 'Delete' })).toBe(false);
    expect(key(one, { key: 'ContextMenu' })).toBe(false);
    expect(key(one, { key: 'F10', shiftKey: true })).toBe(false);
    expect(key(one, { key: 'F10' })).toBe(true);
    expect(key(one, { key: 'a' })).toBe(true);
    expect(handlers.calls).toEqual(['select:/a/one.md', 'select:/a/one.md', 'close:/a/one.md', 'menu:/a/one.md:anchor', 'menu:/a/one.md:anchor']);
    expect(key(one, { key: 'ArrowRight' })).toBe(false);
    expect(document.activeElement).toBe(two);
    expect(key(two, { key: 'ArrowLeft' })).toBe(false);
    expect(document.activeElement).toBe(one);
    key(one, { key: 'ArrowLeft' });
    key(two, { key: 'ArrowRight' });
    expect(document.activeElement).toBe(one);
  });

  test('ignores keys that come from a button inside the tab', () => {
    const { handlers, tabs } = draw({ rows: [row(tab('/a/one.md'))] });
    handlers.calls.length = 0;
    expect(fireEvent.keyDown(must(nth(tabs(), 0).querySelector('.editor-tab-close')), { key: 'Enter' })).toBe(true);
    expect(handlers.calls).toEqual([]);
  });
});

describe('the body', () => {
  test('has a slot for each viewer, shown or hidden, handed to the tabs once it is in the page', () => {
    const one = tab('/a/one.md');
    const two = tab('/a/two.md');
    const { handlers } = draw({
      slots: [
        { tab: one, key: 1, hidden: false },
        { tab: two, key: 2, hidden: true },
      ],
    });
    const slots = [...document.querySelectorAll('.ws-editor-panel.editor-tab-panel')];
    expect(slots.map((slot) => slot.hasAttribute('hidden'))).toEqual([false, true]);
    expect(handlers.calls.filter((call) => call.startsWith('slot:'))).toEqual(['slot:/a/one.md', 'slot:/a/two.md']);
    cleanup();
    const gone = makeHandlers();
    const { unmount } = render(<EditorTabsView model={{ id: 1, rows: [], emptyHidden: false, slots: [] }} handlers={gone} />);
    unmount();
    expect(gone.calls).toContain('part:el:null');
    expect(gone.calls.some((call) => call.startsWith('slot:'))).toBe(false);
  });
});

describe('the syntax mark', () => {
  test('says what is valid or not in the title, in the singular and the plural', () => {
    expect(editorTabSyntaxTitle({ errors: 0, warnings: 0 })).toBe('Valid syntax');
    expect(editorTabSyntaxTitle({ warnings: 1 })).toBe('Valid syntax (1 warning)');
    expect(editorTabSyntaxTitle({ errors: 0, warnings: 2 })).toBe('Valid syntax (2 warnings)');
    expect(editorTabSyntaxTitle({ errors: 1, first: 'line 3' })).toBe('1 syntax error: line 3');
    expect(editorTabSyntaxTitle({ errors: 2, warnings: 1, first: 'line 3' })).toBe('2 syntax errors: line 3');
  });

  test('draws a check for a valid file and a triangle for an invalid one, in the tab', () => {
    const { container } = render(<EditorTabSyntax syntax={{ errors: 0, warnings: 0 }} />);
    expect(container.querySelector('.editor-tab-syntax')).toHaveClass('valid');
    expect(container.querySelector('.editor-tab-syntax path')?.getAttribute('d')).toBe('M3 8.5l3.2 3.2L13 4.6');
    expect(EDITOR_TAB_VALID_ICON).toContain('M3 8.5l3.2 3.2L13 4.6');
    cleanup();
    draw({ rows: [row(tab('/a/.env'), { syntax: { errors: 1, first: 'bad' } })] });
    const mark = must(document.querySelector('.editor-tab-syntax'));
    expect([mark.className, mark.getAttribute('role'), mark.getAttribute('aria-label')]).toEqual(['editor-tab-syntax invalid', 'img', '1 syntax error: bad']);
    expect(mark.querySelector('path')?.getAttribute('d')).toBe('M8 1.6L15 14H1z');
    expect(EDITOR_TAB_INVALID_ICON).toContain('M8 1.6L15 14H1z');
  });
});
