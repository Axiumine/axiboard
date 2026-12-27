// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The tooltip over the status bar: when it shows and goes, what it says, and the button that opens the page in a window of its own.
import { act, fireEvent, render } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { dropApi, setApi } from '../../../../testing/apptest-window';
import { first } from '../../../../testing/must';
import { StatusBar, statusBarView } from './StatusBar';

const api = { openToolWindow: vi.fn() };
const open = vi.fn();
const openQuota = vi.fn();
const tip = (): HTMLElement | null => document.querySelector<HTMLElement>('.status-tip');
const pass = (ms: number): void => {
  act(() => {
    vi.advanceTimersByTime(ms);
  });
};

function bar(): (selector: string) => HTMLElement {
  const { container } = render(<StatusBar onOpenResources={open} onOpenQuota={openQuota} />);
  return (selector) => first(container, selector);
}

beforeEach(() => {
  vi.useFakeTimers();
  setApi(api);
  statusBarView.set({
    info: '1/2 sessions',
    infoTip: '1 running out of 2 sessions',
    quotaShown: true,
    activity: { text: '' },
    updater: '',
    resources: { parts: [{ text: 'RAM 4 GB', level: 'ok' }], title: 'RAM: 4 GB\nClick to open the Task Manager' },
    quota: [{ runtime: 'claude', rows: [{ kind: 'session', label: 'Session', percent: 20, runtime: 'claude' }] }],
  });
});

afterEach(() => {
  vi.useRealTimers();
  vi.clearAllMocks();
  dropApi();
});

test('the memory: its message after a moment, and the button that opens the Task Manager in a window of its own', () => {
  const part = bar();
  fireEvent.mouseOver(part('.ax-res'));
  pass(349);
  expect(tip()).toBeNull();
  pass(1);
  expect(tip()?.querySelector('span')?.textContent).toBe('RAM: 4 GB\nClick to open the Task Manager');
  // The pointer leaves the bar and reaches the tooltip in time: it stays.
  fireEvent.mouseLeave(part('#status-bar-resources'));
  pass(150);
  fireEvent.mouseEnter(first(document, '.status-tip'));
  pass(500);
  fireEvent.click(first(document, '.status-tip-window'));
  expect(api.openToolWindow).toHaveBeenCalledWith('task-manager');
  expect(open).not.toHaveBeenCalled();
  expect(tip()).toBeNull();
});

test('a quota: its own message, with the window of Stats; the next part shows at once, and it goes when the pointer leaves', () => {
  const part = bar();
  fireEvent.mouseOver(part('.quota-fill'));
  pass(350);
  expect(tip()?.textContent).toContain('Claude — Session: 20%');
  fireEvent.mouseOver(part('.quota-runtime-icon'));
  expect(tip()?.querySelector('span')?.textContent).toBe('Claude');
  fireEvent.click(first(document, '.status-tip-window'));
  expect(api.openToolWindow).toHaveBeenCalledWith('stats');
  fireEvent.mouseOver(part('.quota-fill'));
  pass(350);
  fireEvent.mouseLeave(first(document, '.status-tip'));
  pass(200);
  expect(tip()).toBeNull();
});

test('the counts say what they are, with no window to open; what has no message shows none', () => {
  const part = bar();
  fireEvent.mouseOver(part('#status-bar-quota'));
  pass(350);
  expect(tip()).toBeNull();
  fireEvent.mouseOver(part('#status-bar-info'));
  pass(350);
  expect(tip()?.textContent).toBe('1 running out of 2 sessions');
  expect(document.querySelector('.status-tip-window')).toBeNull();
});

test('Escape, another window in front and a click on the part close it', () => {
  const part = bar();
  const show = (): void => {
    fireEvent.mouseOver(part('.quota-fill'));
    pass(350);
    expect(tip()).not.toBeNull();
  };
  show();
  fireEvent.keyDown(document, { key: 'a' });
  expect(tip()).not.toBeNull();
  fireEvent.keyDown(document, { key: 'Escape' });
  expect(tip()).toBeNull();
  show();
  fireEvent(window, new Event('blur'));
  expect(tip()).toBeNull();
  show();
  fireEvent.click(part('#status-bar-quota'));
  expect(openQuota).toHaveBeenCalledTimes(1);
  expect(tip()).toBeNull();
});
