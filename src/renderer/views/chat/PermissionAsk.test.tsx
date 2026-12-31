// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Run: npx vitest run src/renderer/views/chat/PermissionAsk.test.tsx
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { StateStrip } from './StateStrip';

const call = { callId: 'c1', tool: 'Bash', text: 'npm test -- cart' };
const asks = (asked: object) => ({ sessionId: 's1', session: 'Cart', kind: 'permission', call: asked });
let items: object[] = [];
const readOverviewSource = vi.fn(() => Promise.resolve({ state: 'ready', value: { items }, readAt: 1 }));
const answerPermission = vi.fn();
const onOpenTerminal = vi.fn();

beforeEach(() => {
  vi.useFakeTimers();
  items = [asks(call)];
  readOverviewSource.mockClear();
  answerPermission.mockReset().mockResolvedValue({ ok: true });
  Object.assign(window, { api: { readOverviewSource, answerPermission, onOverviewSourceChanged: () => () => {} } });
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const pass = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));
const strip = (cli = 'Claude', activity: 'attention' | 'idle' = 'attention') => <StateStrip sessionId="s1" activity={activity} cli={cli} stopShown={false} onStop={() => {}} onOpenTerminal={onOpenTerminal} />;
const button = (name: string) => screen.getByRole('button', { name });

/** The strip with what waits read: the store is one for the window, so it is read again. */
async function show(node = strip()) {
  const view = render(node);
  await pass(2000);
  return view;
}

test('shows the tool and the whole command; a click that comes at once does nothing', async () => {
  render(strip());
  await pass(0);
  expect(screen.getByText('Claude wants to run a command')).toBeTruthy();
  expect(screen.getByText('npm test -- cart')).toBeTruthy();
  fireEvent.click(button('Allow'));
  expect(answerPermission).not.toHaveBeenCalled();
  await pass(600);
  items = [];
  fireEvent.click(button('Allow'));
  await pass(0);
  expect(answerPermission).toHaveBeenCalledExactlyOnceWith('s1', 'c1', true);
  expect(screen.getByText('Claude is waiting for your answer')).toBeTruthy();
});

test('a session opened after the request came, its attention mark gone, shows it', async () => {
  await show(strip('Claude', 'idle'));
  expect(screen.getByText('npm test -- cart')).toBeTruthy();
});

test('a session that waits for nothing shows nothing, and Axiboard’s own question has its dialog', async () => {
  items = [
    { sessionId: 's1', session: 'Cart', kind: 'confirmation', confirmation: {} },
    { ...asks(call), sessionId: 'other' },
  ];
  const { container } = await show(strip('Claude', 'idle'));
  expect(container.textContent).toBe('');
});

test('Deny says no; a refused answer is told; the terminal is one click away', async () => {
  answerPermission.mockResolvedValue({ error: 'The session does not ask this any more.' });
  items = [asks({ callId: 'c2', tool: 'Write', text: '/tmp/a.txt' })];
  await show();
  await pass(600);
  expect(screen.getByText('Claude wants to use Write')).toBeTruthy();
  fireEvent.click(button('Deny'));
  await pass(0);
  expect(answerPermission).toHaveBeenCalledWith('s1', 'c2', false);
  expect(screen.getByText('The session does not ask this any more.')).toBeTruthy();
  fireEvent.click(button('Open terminal'));
  expect(onOpenTerminal).toHaveBeenCalled();
});

test('the next request waits for its guard again', async () => {
  await show();
  await pass(600);
  items = [asks({ ...call, callId: 'c9', text: 'rm -r build' })];
  await pass(2000);
  await pass(0);
  expect(screen.getByText('rm -r build')).toBeTruthy();
});

test('with nothing certain, and for another CLI, only the way to the terminal', async () => {
  items = [{ sessionId: 's1', session: 'Cart', kind: 'permission' }];
  const { rerender } = await show();
  expect(screen.queryByRole('button', { name: 'Allow' })).toBeNull();
  expect(button('Open terminal')).toBeTruthy();
  items = [asks(call)];
  rerender(strip('Codex'));
  await pass(2000);
  expect(screen.queryByRole('button', { name: 'Allow' })).toBeNull();
});
