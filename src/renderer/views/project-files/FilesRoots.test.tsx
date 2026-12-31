// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The folders' tabs: the toggle and what one row shows. jsdom lays nothing out, so the
// sizes are made up: tabs of 100px, the active one and every tab past the second below.
import { act, cleanup, fireEvent, render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { present } from '../../../common/present';
import { RootStrip } from './FilesRoots';
import type { RootTab } from './FilesRoots';

const tabs = (count: number, active: number): RootTab[] => Array.from({ length: count }, (_, i) => ({ path: `/code/${i}`, label: `f${i}`, icon: '', active: i === active }));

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
  size('offsetTop', (element) => (Number(element.dataset['root']?.split('/').pop()) > 1 ? 32 : 0));
  size('clientWidth', () => width);
  vi.stubGlobal('ResizeObserver', undefined);
});

afterEach(() => {
  cleanup();
  for (const name of ['offsetWidth', 'offsetTop', 'clientWidth']) Reflect.deleteProperty(HTMLElement.prototype, name);
  vi.unstubAllGlobals();
});

const tab = (root: HTMLElement, i: number) => present(root.querySelector<HTMLElement>(`[data-root="/code/${i}"]`), 'tab');
const toggle = (root: HTMLElement) => root.querySelector<HTMLElement>('.ws-files-roots-toggle');

describe('the folders tabs', () => {
  test('tabs that fit have no toggle', () => {
    const { container } = render(<RootStrip roots={tabs(2, 0)} onPick={() => {}} />);
    expect(toggle(container)).toBeNull();
  });

  test('a strip that is not laid out has no toggle', () => {
    width = 0;
    const { container } = render(<RootStrip roots={tabs(4, 0)} onPick={() => {}} />);
    expect(toggle(container)).toBeNull();
  });

  test('no folders at all', () => {
    const { container } = render(<RootStrip roots={[]} onPick={() => {}} />);
    expect(toggle(container)).toBeNull();
  });

  test('one row keeps the active tab in sight and hides the others below', () => {
    const { container } = render(<RootStrip roots={tabs(4, 3)} onPick={() => {}} />);
    expect(tab(container, 3).style.order).toBe('-1');
    expect(tab(container, 2).style.visibility).toBe('hidden');
    expect(tab(container, 0).style.visibility).toBe('');
  });

  test('the toggle shows every row and hides them again', () => {
    const onOpen = vi.fn<(open: boolean) => void>();
    const { container } = render(<RootStrip roots={tabs(4, 0)} onPick={() => {}} onOpen={onOpen} />);
    expect(present(toggle(container), 'toggle').textContent).toBe('Show more');
    fireEvent.click(present(toggle(container), 'toggle'));
    expect(present(toggle(container), 'toggle').textContent).toBe('Show less');
    expect(tab(container, 2).style.visibility).toBe('');
    fireEvent.click(present(toggle(container), 'toggle'));
    expect(tab(container, 2).style.visibility).toBe('hidden');
    expect(onOpen.mock.calls).toEqual([[true], [false]]);
  });

  test('it starts open when it was left open', () => {
    const { container } = render(<RootStrip roots={tabs(4, 0)} onPick={() => {}} initialOpen />);
    expect(present(container.querySelector('.ws-files-roots'), 'strip').classList.contains('is-open')).toBe(true);
  });

  test('a wider window takes the toggle away', () => {
    let resized = () => {};
    const disconnect = vi.fn();
    vi.stubGlobal(
      'ResizeObserver',
      class {
        constructor(callback: () => void) {
          resized = callback;
        }
        observe() {}
        disconnect = disconnect;
      },
    );
    const view = render(<RootStrip roots={tabs(4, 0)} onPick={() => {}} />);
    width = 1000;
    act(() => resized());
    expect(toggle(view.container)).toBeNull();
    view.unmount();
    expect(disconnect).toHaveBeenCalled();
  });
});
