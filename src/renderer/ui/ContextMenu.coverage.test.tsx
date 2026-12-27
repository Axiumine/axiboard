// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// <ContextMenu> where the golden test stops: rows without a label, side actions without a title or an icon, submenus opened by
// the mouse and by a click, closing from outside, from Escape and from a row, and the menu placed in a window with no view.
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { need } from '../../../testing/need-value';
import { ContextMenu } from './ContextMenu';
import type { MenuEntry, MenuPosition } from './menu-model';

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  cleanup();
  Reflect.deleteProperty(globalThis, 'sidebarBridge');
  vi.useRealTimers();
});

/** Mounts a menu and lets its document listeners (added after the press that opened it) in. */
function open(items: readonly MenuEntry[], position: MenuPosition | null = null, onClose: () => void = () => {}) {
  const view = render(<ContextMenu items={items} position={position} onClose={onClose} />);
  act(() => {
    vi.advanceTimersByTime(1);
  });
  return view;
}

const rows = () => [...document.body.querySelectorAll<HTMLElement>('.ctx-menu > .ctx-item')];
const row = (label: string) =>
  need(
    rows().find((r) => r.querySelector('.ctx-label')?.textContent === label),
    `row ${label}`,
  );

describe('the rows', () => {
  test('a separator, a heading, a hint, the danger, disabled and muted looks, and a label that is missing', () => {
    open([{ head: 'Section' }, { label: 'Plain', hint: 'Ctrl+P' }, { sep: true }, { label: 'Remove', danger: true }, { label: 'Off', disabled: true }, { label: 'Quiet', muted: true }, {}, { icon: '<svg></svg>' }, null, undefined, false, 0, '']);
    const menu = need(document.body.querySelector('.ctx-menu'), 'menu');
    expect(menu.querySelector('.ctx-head')?.textContent).toBe('Section');
    expect(menu.querySelectorAll('.ctx-sep')).toHaveLength(1);
    expect(row('Plain').querySelector('.ctx-hint')?.textContent).toBe('Ctrl+P');
    expect(row('Remove')).toHaveClass('danger');
    expect(row('Off')).toHaveClass('disabled');
    expect(row('Quiet')).toHaveClass('muted');
    expect(rows().filter((r) => r.querySelector('.ctx-label')?.textContent === '')).toHaveLength(2);
    expect(menu.querySelector('.ctx-icon svg')).not.toBeNull();
  });

  test('a click on a row closes the menu, then runs its action; a disabled row does neither', () => {
    const calls: string[] = [];
    open([{ label: 'Run', onClick: () => calls.push('run') }, { label: 'Off', disabled: true, onClick: () => calls.push('off') }, { label: 'Nothing' }], null, () => calls.push('close'));
    fireEvent.click(row('Off'));
    fireEvent.mouseEnter(row('Off'));
    expect(calls).toEqual([]);
    fireEvent.click(row('Run'));
    expect(calls).toEqual(['close', 'run']);
    fireEvent.click(row('Nothing'));
    expect(calls).toEqual(['close', 'run', 'close']);
  });
});

describe('the side actions', () => {
  test("a side button closes the menu and runs its own action, not the row's", () => {
    const calls: string[] = [];
    open([{ label: 'Task', onClick: () => calls.push('row'), side: { title: 'Open apart', icon: '<i>x</i>', always: true, onClick: () => calls.push('side') } }], null, () => calls.push('close'));
    const button = screen.getByRole('button', { name: 'Open apart' });
    expect(button).toHaveClass('ctx-side', 'ctx-side--always');
    expect(button.title).toBe('Open apart');
    fireEvent.click(button);
    expect(calls).toEqual(['close', 'side']);
  });

  test('a side action with no title, no icon and no action is an empty button that only closes', () => {
    const calls: string[] = [];
    open([{ label: 'Task', side: {} }], null, () => calls.push('close'));
    const button = need(document.body.querySelector<HTMLButtonElement>('.ctx-side'), 'side button');
    expect(button.title).toBe('');
    expect(button.getAttribute('aria-label')).toBe('');
    expect(button.innerHTML).toBe('');
    expect(button).not.toHaveClass('ctx-side--always');
    fireEvent.click(button);
    expect(calls).toEqual(['close']);
  });

  test('a disabled row has no side button', () => {
    open([{ label: 'Task', disabled: true, side: { title: 'Open apart' } }]);
    expect(document.body.querySelector('.ctx-side')).toBeNull();
  });
});

describe('submenus', () => {
  const nested: MenuEntry[] = [
    {
      label: 'More',
      submenu: [
        { label: 'Inner', onClick: () => {} },
        { label: 'Deeper', submenu: [{ label: 'Deepest' }] },
      ],
    },
    { label: 'Other' },
    { label: 'Another', submenu: [{ label: 'Elsewhere' }] },
  ];

  test('opens beside its row on mouse enter or click, stays on a second enter, and closes when another row is entered', () => {
    open(nested);
    fireEvent.mouseEnter(row('More'));
    expect(row('More')).toHaveClass('open');
    const submenu = need(document.body.querySelector<HTMLElement>('.ctx-submenu'), 'submenu');
    expect(submenu.style.left).toMatch(/px$/);
    fireEvent.mouseEnter(row('More'));
    fireEvent.click(row('More'));
    expect(document.body.querySelectorAll('.ctx-submenu')).toHaveLength(1);
    fireEvent.mouseEnter(row('Other'));
    expect(document.body.querySelector('.ctx-submenu')).toBeNull();
    fireEvent.click(row('Another'));
    expect(row('Another')).toHaveClass('open');
    fireEvent.mouseEnter(row('More'));
    expect(row('More')).toHaveClass('open');
    expect(row('Another')).not.toHaveClass('open');
  });

  test('a row of a submenu runs its action and closes everything; a deeper submenu opens from it', () => {
    const calls: string[] = [];
    const items: MenuEntry[] = [
      {
        label: 'More',
        submenu: [
          { label: 'Inner', onClick: () => calls.push('inner') },
          { label: 'Deeper', submenu: [{ label: 'Deepest' }] },
        ],
      },
    ];
    open(items, null, () => calls.push('close'));
    fireEvent.click(row('More'));
    const sub = need(document.body.querySelector<HTMLElement>('.ctx-submenu'), 'submenu');
    const inSub = (label: string) =>
      need(
        [...sub.querySelectorAll<HTMLElement>(':scope > .ctx-item')].find((r) => r.textContent.includes(label)),
        label,
      );
    fireEvent.mouseEnter(inSub('Deeper'));
    expect(document.body.querySelectorAll('.ctx-submenu')).toHaveLength(2);
    fireEvent.click(inSub('Inner'));
    expect(calls).toEqual(['close', 'inner']);
  });

  test('a press inside a submenu is inside the menu, a press elsewhere closes it, and Escape closes it', () => {
    const closes: string[] = [];
    open(nested, { x: 5, y: 6 }, () => closes.push('close'));
    fireEvent.click(row('More'));
    const sub = need(document.body.querySelector<HTMLElement>('.ctx-submenu'), 'submenu');
    fireEvent.pointerDown(sub);
    fireEvent.pointerDown(row('Other'));
    expect(closes).toEqual([]);
    fireEvent.pointerDown(document.body);
    expect(closes).toEqual(['close']);
    fireEvent.keyDown(document.body, { key: 'Enter' });
    expect(closes).toEqual(['close']);
    fireEvent.keyDown(document.body, { key: 'Escape' });
    expect(closes).toEqual(['close', 'close']);
  });
});

describe('placement', () => {
  test('a point, the default point, and under an anchor', () => {
    const point = open([{ label: 'A' }], { x: 30, y: 40 });
    const menu = () => need(document.body.querySelector<HTMLElement>('.ctx-menu'), 'menu');
    expect([menu().style.left, menu().style.top]).toEqual(['30px', '40px']);
    point.unmount();
    open([{ label: 'A' }]);
    expect([menu().style.left, menu().style.top]).toEqual(['20px', '20px']);
    cleanup();
    const anchor = document.createElement('button');
    document.body.appendChild(anchor);
    anchor.getBoundingClientRect = () => ({ left: 50, top: 10, right: 90, bottom: 30, width: 40, height: 20, x: 50, y: 10, toJSON: () => ({}) });
    open([{ label: 'A' }], { anchor });
    expect([menu().style.left, menu().style.top]).toEqual(['50px', '34px']);
  });

  test("the menu of a window whose document has no view is placed by this page's window", () => {
    const doc = document.implementation.createHTMLDocument('sidebar');
    Reflect.set(globalThis, 'sidebarBridge', { activeWindow: () => ({ document: doc }) });
    open([{ label: 'A', submenu: [{ label: 'B' }] }], { x: 12, y: 13 });
    const menu = need(doc.body.querySelector<HTMLElement>('.ctx-menu'), 'menu');
    expect([menu.style.left, menu.style.top]).toEqual(['12px', '13px']);
    const rowA = need(doc.body.querySelector<HTMLElement>('.ctx-item'), 'row');
    act(() => {
      rowA.click();
    });
    expect(doc.body.querySelector('.ctx-submenu')).not.toBeNull();
  });
});

describe('closing', () => {
  test('uses the latest onClose, and stops listening when it unmounts before the listeners went in', () => {
    const calls: string[] = [];
    const view = render(<ContextMenu items={[{ label: 'A' }]} onClose={() => calls.push('first')} />);
    view.rerender(<ContextMenu items={[{ label: 'A' }]} onClose={() => calls.push('second')} />);
    act(() => {
      vi.advanceTimersByTime(1);
    });
    fireEvent.pointerDown(document.body);
    expect(calls).toEqual(['second']);
    view.unmount();
    fireEvent.pointerDown(document.body);
    expect(calls).toEqual(['second']);
    const early = render(<ContextMenu items={[{ label: 'A' }]} onClose={() => calls.push('early')} />);
    early.unmount();
    act(() => {
      vi.advanceTimersByTime(1);
    });
    fireEvent.pointerDown(document.body);
    expect(calls).toEqual(['second']);
  });
});
