// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The editor's menu (right-click menu, status bar choices, Go to Definition's list): its rows, where it opens, how
// the keyboard and the pointer work in it, and when it goes away.
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { closeEditorMenu, showEditorMenu } from './menu';
import type { MenuItem } from './menu';
import { nth } from '../../../testing/nth';

/** Let the menu's own timer (it listens from the next turn) run. */
const listening = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

const rows = () => [...document.querySelectorAll<HTMLElement>('.cm-editor-menu .ctx-item')];
const labels = () => rows().map((row) => row.querySelector('.ctx-label')?.textContent);
const key = (name: string) => {
  const event = new KeyboardEvent('keydown', { key: name, bubbles: true, cancelable: true });
  document.body.dispatchEvent(event);
  return event;
};

beforeEach(() => {
  Element.prototype.scrollIntoView = vi.fn();
});
afterEach(() => {
  closeEditorMenu();
  document.body.innerHTML = '';
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('the rows', () => {
  test('a row has its label, its hint and a tick when it is checked', () => {
    const run = vi.fn();
    const menu = showEditorMenu(
      [
        { label: 'Plain', run },
        { label: 'With hint', hint: 'Ctrl+K', run },
        { label: 'On', checked: true, run },
      ],
      { x: 10, y: 20 },
    );
    expect(menu.getAttribute('role')).toBe('menu');
    expect(labels()).toEqual(['Plain', 'With hint', 'On']);
    expect(nth(rows(), 1).querySelector('.ctx-hint')?.textContent).toBe('Ctrl+K');
    expect(nth(rows(), 0).querySelector('.ctx-hint')).toBeNull();
    expect(nth(rows(), 2).querySelector('.ctx-icon')?.textContent).toBe('✓');
    expect(nth(rows(), 0).querySelector('.ctx-icon')?.textContent).toBe('');
    expect(rows().every((row) => row.getAttribute('role') === 'menuitem')).toBe(true);
  });

  test('anything that is not an item is left out; separators never lead, trail or double', () => {
    const run = vi.fn();
    showEditorMenu([{ sep: true }, null, undefined, false, { label: 'A', run }, { sep: true }, { sep: true }, { label: 'B', run }, { sep: true }] as MenuItem[], { x: 0, y: 0 });
    const kinds = [...document.querySelectorAll('.cm-editor-menu > div')].map((el) => (el.classList.contains('ctx-sep') ? 'sep' : 'row'));
    expect(kinds).toEqual(['row', 'sep', 'row']);
  });

  test('a disabled row is marked, and does nothing when clicked', () => {
    const run = vi.fn();
    showEditorMenu([{ label: 'Off', disabled: true, run }], { x: 0, y: 0 });
    const row = nth(rows(), 0);
    expect(row.classList.contains('disabled')).toBe(true);
    expect(row.getAttribute('aria-disabled')).toBe('true');
    row.click();
    expect(run).not.toHaveBeenCalled();
    expect(document.querySelector('.cm-editor-menu')).not.toBeNull();
  });

  test("a click closes the menu first, then runs the row; pressing the mouse keeps the editor's focus", () => {
    const order: string[] = [];
    const onClose = () => order.push('closed');
    showEditorMenu([{ label: 'Go', run: () => order.push(`run, menu in page: ${!!document.querySelector('.cm-editor-menu')}`) }], { x: 0, y: 0 }, { onClose });
    const press = new MouseEvent('mousedown', { bubbles: true, cancelable: true });
    nth(rows(), 0).dispatchEvent(press);
    expect(press.defaultPrevented).toBe(true);
    nth(rows(), 0).click();
    expect(order).toEqual(['closed', 'run, menu in page: false']);
  });

  test('opening a menu closes the one that was open, which hears about it', () => {
    const closed = vi.fn();
    showEditorMenu([{ label: 'One', run: vi.fn() }], { x: 0, y: 0 }, { onClose: closed });
    showEditorMenu([{ label: 'Two', run: vi.fn() }], { x: 0, y: 0 });
    expect(closed).toHaveBeenCalledTimes(1);
    expect(labels()).toEqual(['Two']);
    closeEditorMenu();
    closeEditorMenu();
    expect(document.querySelector('.cm-editor-menu')).toBeNull();
  });
});

describe('where the menu opens', () => {
  const size = (width: number, height: number) => {
    vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockReturnValue(width);
    vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(height);
  };
  const at = (menu: HTMLElement) => [menu.style.left, menu.style.top];

  test('at the point given, or 8 px from the corner when none', () => {
    expect(at(showEditorMenu([], { x: 30, y: 40 }))).toEqual(['30px', '40px']);
    expect(at(showEditorMenu([], {}))).toEqual(['8px', '8px']);
  });

  test('inside the window, whatever the point', () => {
    vi.stubGlobal('innerWidth', 500);
    vi.stubGlobal('innerHeight', 400);
    size(200, 100);
    expect(at(showEditorMenu([], { x: 450, y: 390 }))).toEqual(['292px', '292px']);
    size(900, 900);
    expect(at(showEditorMenu([], { x: 450, y: 390 }))).toEqual(['8px', '8px']);
  });

  test('above its anchor, or below it when there is no room above', () => {
    size(100, 50);
    const anchor = document.createElement('button');
    document.body.appendChild(anchor);
    vi.spyOn(anchor, 'getBoundingClientRect').mockReturnValue({ left: 40, top: 200, bottom: 220, right: 80, width: 40, height: 20, x: 40, y: 200, toJSON: () => ({}) });
    expect(at(showEditorMenu([], { anchor }))).toEqual(['40px', '146px']);
    vi.spyOn(anchor, 'getBoundingClientRect').mockReturnValue({ left: 40, top: 20, bottom: 40, right: 80, width: 40, height: 20, x: 40, y: 20, toJSON: () => ({}) });
    expect(at(showEditorMenu([], { anchor }))).toEqual(['40px', '44px']);
  });
});

describe('the keyboard and the pointer', () => {
  const open = async (onClose?: () => void) => {
    const run = vi.fn();
    showEditorMenu(
      [
        {
          label: 'A',
          run: () => {
            run('A');
          },
        },
        {
          label: 'B',
          run: () => {
            run('B');
          },
        },
        { label: 'C', disabled: true, run },
        {
          label: 'D',
          run: () => {
            run('D');
          },
        },
      ],
      { x: 0, y: 0 },
      onClose ? { onClose } : {},
    );
    await listening();
    return run;
  };
  const current = () => rows().findIndex((row) => row.classList.contains('open'));

  test('Down and Up move through the rows that can be used, round the ends', async () => {
    await open();
    expect(key('ArrowDown').defaultPrevented).toBe(true);
    expect(current()).toBe(0);
    key('ArrowDown');
    key('ArrowDown');
    expect(labels()[current()]).toBe('D');
    key('ArrowDown');
    expect(labels()[current()]).toBe('A');
    key('ArrowUp');
    expect(labels()[current()]).toBe('D');
  });

  test('Enter runs the row that is current, and does nothing before one is', async () => {
    const run = await open();
    key('Enter');
    expect(run).not.toHaveBeenCalled();
    key('ArrowDown');
    key('ArrowDown');
    key('Enter');
    expect(run).toHaveBeenCalledWith('B');
    expect(document.querySelector('.cm-editor-menu')).toBeNull();
  });

  test('Escape closes the menu, and the editor does not see it', async () => {
    const onClose = vi.fn();
    await open(onClose);
    const event = key('Escape');
    expect(event.defaultPrevented).toBe(true);
    expect(document.querySelector('.cm-editor-menu')).toBeNull();
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  test('other keys pass; with nothing to choose the arrows pass too', async () => {
    await open();
    expect(key('a').defaultPrevented).toBe(false);
    closeEditorMenu();
    showEditorMenu([{ label: 'Only', disabled: true, run: vi.fn() }], { x: 0, y: 0 });
    await listening();
    expect(key('ArrowDown').defaultPrevented).toBe(false);
    expect(key('ArrowUp').defaultPrevented).toBe(false);
    expect(key('Enter').defaultPrevented).toBe(false);
  });

  test('a press outside closes it, a press inside does not, and so does the window losing focus', async () => {
    await open();
    const inside = nth(rows(), 0);
    inside.dispatchEvent(new Event('pointerdown', { bubbles: true }));
    expect(document.querySelector('.cm-editor-menu')).not.toBeNull();
    document.body.dispatchEvent(new Event('pointerdown', { bubbles: true }));
    expect(document.querySelector('.cm-editor-menu')).toBeNull();
    await open();
    window.dispatchEvent(new Event('blur'));
    expect(document.querySelector('.cm-editor-menu')).toBeNull();
  });

  test('a closed menu no longer hears the keys', async () => {
    const run = await open();
    key('ArrowDown');
    closeEditorMenu();
    key('Enter');
    expect(run).not.toHaveBeenCalled();
  });

  test('a menu that went away before it began to listen never listens', async () => {
    const add = vi.spyOn(document, 'addEventListener');
    showEditorMenu([{ label: 'A', run: vi.fn() }], { x: 0, y: 0 });
    closeEditorMenu();
    showEditorMenu([{ label: 'B', run: vi.fn() }], { x: 0, y: 0 });
    showEditorMenu([{ label: 'C', run: vi.fn() }], { x: 0, y: 0 });
    add.mockClear();
    await listening();
    // Only the menu that is open listens: pointerdown and keydown, on the document.
    expect(add.mock.calls.map((call) => call[0]).sort((a, b) => a.localeCompare(b))).toEqual(['keydown', 'pointerdown']);
  });
});
