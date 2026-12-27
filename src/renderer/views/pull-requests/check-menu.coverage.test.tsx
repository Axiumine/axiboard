// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The menu of checkboxes under a button (check-menu.tsx): where it opens, how it closes, what takes the focus.
import { act, cleanup } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { closeCheckMenu, openCheckMenu } from './check-menu';
import { partly } from '../../../../testing/stand-in';

let button: HTMLButtonElement;

beforeEach(() => {
  button = document.createElement('button');
  button.getBoundingClientRect = () => partly<DOMRect>({ bottom: 100, left: 40, top: 80, right: 120, width: 80, height: 20 });
  document.body.append(button);
});

afterEach(() => {
  act(() => {
    closeCheckMenu();
  });
  cleanup();
  document.body.replaceChildren();
});

const menu = (): HTMLElement | null => document.querySelector('.pr-filter-menu');
const content = (
  <>
    <label>
      <input type="checkbox" disabled /> off
    </label>
    <label>
      <input type="checkbox" /> on
    </label>
  </>
);

describe('opening', () => {
  test('under the button, with its class and role, and the first enabled field focused', () => {
    let opened: HTMLElement | null = null;
    act(() => {
      opened = openCheckMenu(button, 'extra', content);
    });
    expect(opened).toBe(menu());
    expect(menu()?.className).toBe('ctx-menu pr-filter-menu extra');
    expect(menu()?.getAttribute('role')).toBe('menu');
    expect(menu()?.style.top).toBe('104px');
    expect(menu()?.style.left).toBe('40px');
    expect(menu()?.style.position).toBe('fixed');
    expect(button.getAttribute('aria-expanded')).toBe('true');
    expect(document.activeElement).toBe(menu()?.querySelectorAll('input')[1]);
  });

  test('without a class of its own it has the two of the filter menu, and a button near the edge is kept 8 px in', () => {
    button.getBoundingClientRect = () => partly<DOMRect>({ bottom: 10, left: -50, top: 0, right: 0, width: 50, height: 10 });
    act(() => {
      openCheckMenu(button, '', content);
    });
    expect(menu()?.className).toBe('ctx-menu pr-filter-menu');
    expect(menu()?.style.left).toBe('8px');
  });

  test('a button at the right edge keeps the menu inside the window', () => {
    button.getBoundingClientRect = () => partly<DOMRect>({ bottom: 10, left: 5000, top: 0, right: 5050, width: 50, height: 10 });
    act(() => {
      openCheckMenu(button, '', content);
    });
    expect(Number.parseInt(menu()?.style.left ?? '0', 10)).toBeLessThan(window.innerWidth);
  });

  test("a menu in a document with no window of its own is placed by this window's size", async () => {
    const inert = document.implementation.createHTMLDocument('inert');
    vi.resetModules();
    vi.doMock('../../ui/overlay-target', () => ({ useOverlayTarget: () => ({ body: inert.body, document: inert }) }));
    const fresh = await import('./check-menu');
    act(() => {
      fresh.openCheckMenu(button, '', content);
    });
    const placed = inert.querySelector<HTMLElement>('.pr-filter-menu');
    expect(placed?.style.top).toBe('104px');
    expect(placed?.style.left).toBe('40px');
    act(() => {
      fresh.closeCheckMenu();
    });
    vi.doUnmock('../../ui/overlay-target');
    vi.resetModules();
  });

  test('a caller with a root of its own fills the menu itself, and the menu is placed again', () => {
    let filled: HTMLElement | null = null;
    act(() => {
      openCheckMenu(button, '', null, (host) => {
        filled = host;
        host.append(document.createElement('input'));
      });
    });
    expect(filled).toBe(menu());
    expect(menu()?.querySelectorAll('input')).toHaveLength(1);
    expect(document.activeElement).toBe(menu()?.querySelector('input'));
  });

  test('a menu with no field has nothing to focus', () => {
    act(() => {
      openCheckMenu(button, '', <p>none</p>);
    });
    expect(document.activeElement).toBe(document.body);
  });

  test('a second opening, while one is open, closes it and returns nothing', () => {
    act(() => {
      openCheckMenu(button, '', content);
    });
    let second: HTMLElement | null = menu();
    act(() => {
      second = openCheckMenu(button, '', content);
    });
    expect(second).toBeNull();
    expect(menu()).toBeNull();
    expect(button.getAttribute('aria-expanded')).toBe('false');
  });
});

describe('closing', () => {
  test('closing with nothing open does nothing', () => {
    act(() => {
      closeCheckMenu();
    });
    expect(menu()).toBeNull();
    expect(button.getAttribute('aria-expanded')).toBeNull();
  });

  test('a press elsewhere closes it; a press in the menu or on its button does not', () => {
    act(() => {
      openCheckMenu(button, '', content);
    });
    act(() => {
      menu()?.dispatchEvent(new Event('pointerdown', { bubbles: true }));
    });
    expect(menu()).not.toBeNull();
    act(() => {
      button.dispatchEvent(new Event('pointerdown', { bubbles: true }));
    });
    expect(menu()).not.toBeNull();
    act(() => {
      document.body.dispatchEvent(new Event('pointerdown', { bubbles: true }));
    });
    expect(menu()).toBeNull();
    expect(button.getAttribute('aria-expanded')).toBe('false');
  });

  test('Escape closes it and gives the button the focus; other keys do not', () => {
    act(() => {
      openCheckMenu(button, '', content);
    });
    act(() => {
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'a', bubbles: true }));
    });
    expect(menu()).not.toBeNull();
    act(() => {
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    });
    expect(menu()).toBeNull();
    expect(document.activeElement).toBe(button);
  });

  test('once closed the page no longer listens', () => {
    act(() => {
      openCheckMenu(button, '', content);
    });
    act(() => {
      closeCheckMenu();
    });
    act(() => {
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    });
    expect(menu()).toBeNull();
  });
});
