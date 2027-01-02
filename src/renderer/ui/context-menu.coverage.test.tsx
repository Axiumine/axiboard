// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The imperative menu (showContextMenu) where the golden test stops: closing with nothing open, side actions without a title or
// an icon, a submenu closed by the row beside it, and menus placed in a window with no view.
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { need } from '../../../testing/need-value';
import { buildMenu, closeContextMenu, closeOnMenu, openContextMenu, placeMenu, showContextMenu } from './context-menu';

beforeEach(() => {
  vi.useFakeTimers();
  document.body.innerHTML = '';
});
afterEach(() => {
  closeContextMenu();
  Reflect.deleteProperty(globalThis, 'sidebarBridge');
  vi.useRealTimers();
});

const rowOf = (menu: ParentNode, label: string) =>
  need(
    [...menu.querySelectorAll<HTMLElement>(':scope > .ctx-item')].find((r) => r.querySelector('.ctx-label')?.textContent === label),
    `row ${label}`,
  );

describe('closing', () => {
  test('closing with no menu open does nothing, and closing an open one forgets it', () => {
    expect(openContextMenu()).toBeNull();
    expect(() => closeContextMenu()).not.toThrow();
    const menu = showContextMenu([{ label: 'A' }]);
    expect(openContextMenu()).toBe(menu);
    closeContextMenu();
    expect(openContextMenu()).toBeNull();
    expect(menu.isConnected).toBe(false);
  });

  test("a popover's owner is asked to close when a menu opens, until it unregisters", () => {
    const closed: string[] = [];
    const stop = closeOnMenu(() => closed.push('popover'));
    showContextMenu([{ label: 'A' }]);
    expect(closed).toEqual(['popover']);
    stop();
    showContextMenu([{ label: 'A' }]);
    expect(closed).toEqual(['popover']);
  });

  test('a pointerdown with the menu gone is not heard, and one outside closes it', () => {
    const menu = showContextMenu([{ label: 'A', submenu: [{ label: 'B' }] }]);
    vi.advanceTimersByTime(1);
    document.body.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true }));
    expect(openContextMenu()).toBeNull();
    expect(menu.isConnected).toBe(false);
    document.body.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true }));
  });
});

describe('a menu closed before its listeners went in', () => {
  test('leaves none: Escape reaches who listens under it', () => {
    const heard = vi.fn();
    document.body.addEventListener('keydown', heard);
    showContextMenu([{ label: 'A' }]);
    closeContextMenu();
    vi.advanceTimersByTime(1);
    document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(heard).toHaveBeenCalledOnce();
    document.body.removeEventListener('keydown', heard);
  });
});

describe('the side actions', () => {
  test('a side action without a title, an icon or an action is an empty button that only closes the menu', () => {
    const menu = showContextMenu([{ label: 'Task', side: {} }]);
    const button = need(menu.querySelector<HTMLButtonElement>('.ctx-side'), 'side button');
    expect(button.title).toBe('');
    expect(button.getAttribute('aria-label')).toBe('');
    expect(button.innerHTML).toBe('');
    button.click();
    expect(openContextMenu()).toBeNull();
  });

  test("a side action runs its own action and not the row's", () => {
    const calls: string[] = [];
    const menu = showContextMenu([{ label: 'Task', onClick: () => calls.push('row'), side: { title: 'Apart', icon: '<i></i>', onClick: () => calls.push('side') } }]);
    need(menu.querySelector<HTMLButtonElement>('.ctx-side'), 'side button').click();
    expect(calls).toEqual(['side']);
  });
});

describe('submenus', () => {
  test('entering another row closes the open submenu, and entering the same row again keeps it', () => {
    const menu = showContextMenu([{ label: 'One', submenu: [{ label: 'One A' }] }, { label: 'Two', submenu: [{ label: 'Two A' }] }, { label: 'Plain' }, { label: 'Off', disabled: true }]);
    rowOf(menu, 'One').onmouseenter?.(new MouseEvent('mouseenter'));
    rowOf(menu, 'One').onmouseenter?.(new MouseEvent('mouseenter'));
    expect(document.body.querySelectorAll('.ctx-submenu')).toHaveLength(1);
    rowOf(menu, 'Two').click();
    expect(document.body.querySelectorAll('.ctx-submenu')).toHaveLength(1);
    expect(rowOf(menu, 'One')).not.toHaveClass('open');
    expect(rowOf(menu, 'Two')).toHaveClass('open');
    rowOf(menu, 'Plain').onmouseenter?.(new MouseEvent('mouseenter'));
    expect(document.body.querySelector('.ctx-submenu')).toBeNull();
    expect(rowOf(menu, 'Two')).not.toHaveClass('open');
    expect(rowOf(menu, 'Off').onmouseenter).toBeNull();
    expect(rowOf(menu, 'Off').onclick).toBeNull();
  });

  test('a row marked open by other code, with no submenu of its own, is skipped by a row that opens one and cleared by one that does not', () => {
    const menu = showContextMenu([{ label: 'One', submenu: [{ label: 'One A' }] }, { label: 'Two', submenu: [{ label: 'Two A' }] }, { label: 'Plain' }]);
    rowOf(menu, 'One').classList.add('open');
    rowOf(menu, 'One').onmouseenter?.(new MouseEvent('mouseenter'));
    expect(document.body.querySelectorAll('.ctx-submenu')).toHaveLength(1);
    rowOf(menu, 'Two').classList.add('open');
    rowOf(menu, 'Plain').onmouseenter?.(new MouseEvent('mouseenter'));
    expect(rowOf(menu, 'Two')).not.toHaveClass('open');
    expect(document.body.querySelector('.ctx-submenu')).toBeNull();
  });

  test('a plain row entered while no submenu is open has nothing to close', () => {
    const menu = showContextMenu([{ label: 'One', submenu: [{ label: 'One A' }] }, { label: 'Plain' }]);
    rowOf(menu, 'Plain').onmouseenter?.(new MouseEvent('mouseenter'));
    expect(document.body.querySelector('.ctx-submenu')).toBeNull();
  });

  test('the row of a closed submenu closes nothing a second time', () => {
    const menu = showContextMenu([
      { label: 'One', submenu: [{ label: 'One A' }] },
      { label: 'Two', submenu: [{ label: 'Two A' }] },
    ]);
    rowOf(menu, 'One').click();
    rowOf(menu, 'Two').click();
    rowOf(menu, 'One').click();
    expect(rowOf(menu, 'One')).toHaveClass('open');
    expect(document.body.querySelectorAll('.ctx-submenu')).toHaveLength(1);
  });

  test('a row of a submenu with no onClick closes the menu', () => {
    const menu = showContextMenu([{ label: 'One', submenu: [{ label: 'One A' }] }]);
    rowOf(menu, 'One').click();
    const sub = need(document.body.querySelector<HTMLElement>('.ctx-submenu'), 'submenu');
    rowOf(sub, 'One A').click();
    expect(openContextMenu()).toBeNull();
    expect(document.body.querySelector('.ctx-submenu')).toBeNull();
  });
});

describe('placement', () => {
  test('a menu built by itself is placed under an anchor, or at the point it is given', () => {
    const menu = buildMenu([{ label: 'A' }]);
    document.body.appendChild(menu);
    const anchor = document.createElement('button');
    anchor.getBoundingClientRect = () => ({ left: 5, top: 5, right: 25, bottom: 15, width: 20, height: 10, x: 5, y: 5, toJSON: () => ({}) });
    placeMenu(menu, { anchor });
    expect([menu.style.left, menu.style.top]).toEqual(['5px', '19px']);
    placeMenu(menu, { x: 70, y: 80 });
    expect([menu.style.left, menu.style.top]).toEqual(['70px', '80px']);
  });

  test("a menu of a window whose document has no view is placed by this page's window, its submenu too", () => {
    const doc = document.implementation.createHTMLDocument('sidebar');
    Reflect.set(globalThis, 'sidebarBridge', { activeWindow: () => ({ document: doc }) });
    const menu = showContextMenu([{ label: 'A', submenu: [{ label: 'B' }] }], { x: 12, y: 13 });
    expect(menu.ownerDocument).toBe(doc);
    expect([menu.style.left, menu.style.top]).toEqual(['12px', '13px']);
    rowOf(menu, 'A').click();
    expect(doc.body.querySelector('.ctx-submenu')).not.toBeNull();
  });

  test('a menu with no position opens at 20, 20', () => {
    const menu = showContextMenu([{ label: 'A' }], null);
    expect([menu.style.left, menu.style.top]).toEqual(['20px', '20px']);
  });
});

describe('the items', () => {
  test('separators, headings, hints, looks, skipped entries and escaped labels', () => {
    const menu = buildMenu([{ head: 'Head' }, { sep: true }, { label: '<b>x</b>', hint: 'F2', danger: true, muted: true, icon: '<i></i>' }, null, false, { label: 'Off', disabled: true }]);
    expect(menu.querySelector('.ctx-head')?.textContent).toBe('Head');
    expect(menu.querySelector('.ctx-sep')).not.toBeNull();
    const item = need(menu.querySelector('.ctx-item'), 'item');
    expect(item).toHaveClass('danger', 'muted');
    expect(item.querySelector('.ctx-label')?.innerHTML).toBe('&lt;b&gt;x&lt;/b&gt;');
    expect(item.querySelector('.ctx-hint')?.textContent).toBe('F2');
    expect(menu.querySelectorAll('.ctx-item')).toHaveLength(2);
  });
});

describe('a hint that is read as its row is drawn', () => {
  const settle = async () => {
    await vi.advanceTimersByTimeAsync(0);
  };
  const hintOf = (menu: ParentNode, label: string) => rowOf(menu, label).querySelector('.ctx-hint')?.textContent;

  test('comes after the label, or after the hint that is there; with nothing to say the row stays as it was', async () => {
    const menu = showContextMenu([
      { label: 'A', hintLater: () => Promise.resolve('<b>Bypass</b>') },
      { label: 'B', hint: 'automatic', hintLater: () => Promise.resolve('Bypass') },
      { label: 'C', hintLater: () => Promise.resolve('') },
      { label: 'D', hint: 'F2', hintLater: () => Promise.resolve('') },
    ]);
    expect(hintOf(menu, 'A')).toBeUndefined();
    await settle();
    expect(['A', 'B', 'C', 'D'].map((label) => hintOf(menu, label))).toEqual(['<b>Bypass</b>', 'automatic · Bypass', undefined, 'F2']);
    expect([...rowOf(menu, 'A').children].map((el) => el.className)).toEqual(['ctx-icon', 'ctx-label', 'ctx-hint']);
  });

  test('is asked of a submenu only when it opens', async () => {
    const hintLater = vi.fn(() => Promise.resolve('Auto'));
    const menu = showContextMenu([{ label: 'New session', submenu: [{ label: 'Claude', hintLater }] }]);
    await settle();
    expect(hintLater).not.toHaveBeenCalled();
    rowOf(menu, 'New session').click();
    await settle();
    expect(hintLater).toHaveBeenCalledOnce();
    expect(hintOf(need(document.querySelector('.ctx-submenu'), 'submenu'), 'Claude')).toBe('Auto');
  });

  test('that makes the menu wider keeps it inside the window', async () => {
    const menu = showContextMenu([{ label: 'A', hintLater: () => Promise.resolve('Bypass') }], { x: 900, y: 10 });
    Object.defineProperty(menu, 'offsetWidth', { value: 300 });
    await settle();
    expect(menu.style.left).toBe(`${window.innerWidth - 300 - 8}px`);
  });
});
