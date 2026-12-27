// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The sidebar popover of an open pull request (side-picker.tsx), the cases detail-dialogs.test.tsx does not reach: answers that come late,
// answers that fail, labels, no one to ask, other keys, a second popover, a late press.
import '../../../../testing/pull-requests-page-setup';
import { act, fireEvent } from '@testing-library/react';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { closeOpenSidePicker, openPrSidePicker } from './side-picker';
import type { PickItem, SidePickerOptions } from './side-picker';
import { queryOf } from '../../../../testing/test-dom';
import { unchecked } from '../../../../testing/stand-in';

const settle = () =>
  act(async () => {
    await new Promise<void>((resolve) => {
      setTimeout(resolve, 0);
    });
  });

afterEach(() => {
  closeOpenSidePicker();
  document.body.replaceChildren();
  vi.restoreAllMocks();
});

function open(overrides: Partial<SidePickerOptions> = {}) {
  const anchor = document.createElement('button');
  document.body.append(anchor);
  const closed: string[][] = [];
  openPrSidePicker({
    side: 'assignees',
    anchor,
    current: new Map(),
    read: () => Promise.resolve({ ok: true, items: [] }),
    onClose: (chosen) => {
      closed.push([...chosen]);
    },
    ...overrides,
  });
  return { anchor, closed };
}

const options = (): string[] => [...document.querySelectorAll('.pr-side-menu input[data-key]')].map((i) => i.getAttribute('data-key') ?? '');
const filter = (): HTMLInputElement => queryOf(document, '.pr-side-search', HTMLInputElement);
const body = (): string => document.querySelector('.pr-side-options')?.textContent ?? '';

describe('what it reads', () => {
  test('a failure without a message, or an answer that is nothing, has a general one', async () => {
    open({ read: () => Promise.resolve({ ok: false }) });
    await settle();
    expect(body()).toBe('Could not be read.');
    closeOpenSidePicker();
    open({ read: () => Promise.resolve(unchecked<{ ok: boolean }>(undefined)) });
    await settle();
    expect(body()).toBe('Could not be read.');
  });

  test('an answer with no items lists nothing', async () => {
    open({ read: () => Promise.resolve({ ok: true }) });
    await settle();
    expect(body()).toBe('Nothing found.');
  });

  test('an answer that comes after a newer question, or after it closed, is dropped', async () => {
    const pending: Array<(value: { ok: boolean; items: PickItem[] }) => void> = [];
    open({
      read: () =>
        new Promise((resolve) => {
          pending.push(resolve);
        }),
    });
    await act(async () => {
      fireEvent.input(filter(), { target: { value: 'dev' } });
      await new Promise<void>((done) => {
        setTimeout(done, 300);
      });
    });
    expect(pending).toHaveLength(2);
    await act(async () => {
      pending[1]?.({ ok: true, items: [{ id: 'new' }] });
      await Promise.resolve();
    });
    expect(options()).toEqual(['new']);
    await act(async () => {
      pending[0]?.({ ok: true, items: [{ id: 'stale' }] });
      await Promise.resolve();
    });
    expect(options()).toEqual(['new']);
    closeOpenSidePicker();
    await act(async () => {
      pending[1]?.({ ok: true, items: [{ id: 'late' }] });
      await Promise.resolve();
    });
    expect(document.querySelector('.pr-side-menu')).toBeNull();
  });
});

describe('what it lists', () => {
  test('labels with their own filter placeholder, keyed by id', async () => {
    open({
      side: 'labels',
      read: () =>
        Promise.resolve({
          ok: true,
          items: [
            { id: 'l1', name: 'bug', color: 'ff0000' },
            { id: 'l2', name: 'ui', color: '00ff00' },
          ],
        }),
    });
    await settle();
    expect(options()).toEqual(['l1', 'l2']);
    expect(filter().placeholder).toBe('Filter labels');
    expect(document.querySelectorAll('.pr-side-options .pr-label, .pr-side-options [class*="label"]').length).toBeGreaterThan(0);
  });

  test('reviewers say that no one is left to ask, unless the filter has text', async () => {
    open({ side: 'reviewers', author: 'dev-one', read: () => Promise.resolve({ ok: true, items: [{ login: 'dev-one' }] }) });
    await settle();
    expect(filter().placeholder).toBe('Type a name');
    expect(body()).toContain('No one else to ask');
    await act(async () => {
      fireEvent.input(filter(), { target: { value: 'zed' } });
      filter().value = 'zed';
      await new Promise<void>((done) => {
        setTimeout(done, 300);
      });
    });
    expect(body()).toBe('Nothing found.');
  });

  test('assignees with no one say Nothing found', async () => {
    open({ side: 'assignees' });
    await settle();
    expect(body()).toBe('Nothing found.');
  });

  test('a person with a name shows it, and ticking boxes changes what is handed over', async () => {
    const { closed } = open({
      side: 'assignees',
      read: () =>
        Promise.resolve({
          ok: true,
          items: [
            { id: 'a1', login: 'dev-two', name: 'Dev Two' },
            { id: 'a2', login: 'dev-three' },
          ],
        }),
    });
    await settle();
    expect(document.querySelector('.pr-side-options')?.textContent).toContain('Dev Two');
    const [first, second] = unchecked<[HTMLInputElement, HTMLInputElement]>([...document.querySelectorAll<HTMLInputElement>('.pr-side-menu input[data-key]')]);
    act(() => {
      fireEvent.click(first);
      fireEvent.click(second);
      fireEvent.click(first);
    });
    closeOpenSidePicker();
    expect(closed).toEqual([['a2']]);
  });
});

describe('closing', () => {
  test('a key other than Escape leaves it open', async () => {
    open();
    await settle();
    act(() => {
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'a', bubbles: true }));
    });
    expect(document.querySelector('.pr-side-menu')).not.toBeNull();
  });

  test('with nothing open there is nothing to close', () => {
    expect(closeOpenSidePicker()).toBe(false);
  });

  test('a second popover opened over the first; Escape closes both, and each hands over its own', async () => {
    const first = open({ current: new Map([['one', { id: 'one' }]]) });
    const second = open({ current: new Map([['two', { id: 'two' }]]) });
    await settle();
    expect(document.querySelectorAll('.pr-side-menu')).toHaveLength(2);
    act(() => {
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    });
    expect(document.querySelectorAll('.pr-side-menu')).toHaveLength(0);
    expect(first.closed).toEqual([['one']]);
    expect(second.closed).toEqual([['two']]);
    expect(closeOpenSidePicker()).toBe(false);
  });

  test('an event that reaches it after it closed does not close it again', async () => {
    const heard: EventListener[] = [];
    const add = document.addEventListener.bind(document);
    vi.spyOn(document, 'addEventListener').mockImplementation(
      unchecked<typeof document.addEventListener>((type: string, listener: EventListener, options?: unknown) => {
        if (type === 'keydown') heard.push(listener);
        add(type, listener, unchecked<AddEventListenerOptions>(options));
      }),
    );
    const { closed } = open();
    await settle();
    closeOpenSidePicker();
    expect(closed).toHaveLength(1);
    act(() => {
      for (const listener of heard) listener(new KeyboardEvent('keydown', { key: 'Escape' }));
    });
    expect(closed).toHaveLength(1);
  });
});
