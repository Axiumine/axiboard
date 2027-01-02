// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The list kept to one row. jsdom lays nothing out, so the sizes are made up: items of
// 100px, those past the second on a row below unless pinned.
import { act, cleanup, fireEvent, render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { present } from '../../common/present';
import { OneRow } from './OneRow';

let width = 250;

function size(name: string, get: (element: HTMLElement) => number): void {
  Object.defineProperty(HTMLElement.prototype, name, {
    configurable: true,
    get(this: HTMLElement) {
      return get(this);
    },
  });
}

beforeEach(() => {
  width = 250;
  size('offsetWidth', () => 100);
  size('offsetHeight', () => 20);
  size('offsetTop', (element) => (Number(element.dataset['n']) > 1 && element.dataset['row'] !== 'pinned' ? 32 : 0));
  size('clientWidth', () => width);
  vi.stubGlobal('ResizeObserver', undefined);
});

afterEach(() => {
  cleanup();
  for (const name of ['offsetWidth', 'offsetHeight', 'offsetTop', 'clientWidth']) Reflect.deleteProperty(HTMLElement.prototype, name);
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const list = (name: string, count: number, selected = 0) => (
  <OneRow name={name} className="list" itemClassName="item" role="tablist" label="Items">
    {Array.from({ length: count }, (_, n) => (
      <span key={n} data-n={n} aria-selected={n === selected}>
        {n}
      </span>
    ))}
  </OneRow>
);

const item = (root: HTMLElement, n: number) => present(root.querySelector<HTMLElement>(`[data-n="${n}"]`), 'item');
const toggle = (root: HTMLElement) => root.querySelector<HTMLElement>('.row-toggle');
const press = (root: HTMLElement) => fireEvent.click(present(toggle(root), 'toggle'));

describe('a list kept to one row', () => {
  test('items that fit have no toggle', () => {
    expect(toggle(render(list('fits', 2)).container)).toBeNull();
  });

  test('a list that is not laid out has no toggle', () => {
    width = 0;
    expect(toggle(render(list('unlaid', 4)).container)).toBeNull();
  });

  test('a list with no items has no toggle', () => {
    expect(toggle(render(list('empty', 0)).container)).toBeNull();
  });

  test('the gap between the items counts', () => {
    width = 205;
    const real = window.getComputedStyle.bind(window);
    vi.spyOn(window, 'getComputedStyle').mockImplementation((element) => Object.assign(real(element), { columnGap: '6px' }));
    expect(toggle(render(list('gap', 2)).container)).not.toBeNull();
  });

  test('one row keeps the selected item in sight and marks the others below', () => {
    const { container } = render(list('pinned', 4, 3));
    expect(item(container, 3).dataset['row']).toBe('pinned');
    expect(item(container, 2).dataset['row']).toBe('below');
    expect(item(container, 0).dataset['row']).toBeUndefined();
  });

  test('the toggle shows every row and hides them again', () => {
    const { container } = render(list('toggled', 4));
    expect(toggle(container)?.textContent).toBe('Show more');
    press(container);
    expect(toggle(container)?.textContent).toBe('Show less');
    expect(item(container, 2).dataset['row']).toBeUndefined();
    press(container);
    expect(item(container, 2).dataset['row']).toBe('below');
  });

  test('an open list keeps its toggle where all would fit, as the style sheet gives it more room', () => {
    const view = render(list('roomy', 4));
    press(view.container);
    width = 1000;
    view.rerender(list('roomy', 4));
    expect(toggle(view.container)?.textContent).toBe('Show less');
    press(view.container);
    expect(toggle(view.container)).toBeNull();
  });

  test('a list left open is open when it is drawn again', () => {
    const first = render(list('kept', 4));
    press(first.container);
    first.unmount();
    const { container } = render(list('kept', 4));
    expect(present(container.querySelector('.list'), 'list').classList.contains('is-open')).toBe(true);
  });

  test('a change of size is measured again', () => {
    let resized = () => {};
    const observed = vi.fn<(element: Element) => void>();
    const disconnect = vi.fn<() => void>();
    vi.stubGlobal(
      'ResizeObserver',
      class {
        constructor(callback: () => void) {
          resized = callback;
        }
        observe = observed;
        disconnect = disconnect;
      },
    );
    const view = render(list('resized', 4));
    expect(observed).toHaveBeenCalledWith(item(view.container, 3));
    width = 1000;
    act(() => resized());
    expect(toggle(view.container)).toBeNull();
    view.unmount();
    expect(disconnect).toHaveBeenCalled();
  });
});
