// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Run: npx vitest run src/renderer/views/chat/PermissionAsk.test.tsx
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { StateStrip } from './StateStrip';

const call = { callId: 'c1', tool: 'Bash', text: 'npm test -- cart' };
const getAskedPermission = vi.fn();
const answerPermission = vi.fn();
let notify: (id: string) => void = () => {};
const onOpenTerminal = vi.fn();

beforeEach(() => {
  vi.useFakeTimers();
  getAskedPermission.mockReset().mockResolvedValue(call);
  answerPermission.mockReset().mockResolvedValue({ ok: true });
  Object.assign(window, {
    api: {
      getAskedPermission,
      answerPermission,
      onTerminalNotification: (heard: (id: string) => void) => {
        notify = heard;
        return () => {};
      },
    },
  });
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const pass = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));
const strip = (cli = 'Claude') => <StateStrip sessionId="s1" activity="attention" cli={cli} stopShown={false} onStop={() => {}} onOpenTerminal={onOpenTerminal} />;
const button = (name: string) => screen.getByRole('button', { name });

test('shows the tool and the whole command; a click that comes at once does nothing', async () => {
  render(strip());
  await pass(0);
  expect(screen.getByText('Claude wants to run a command')).toBeTruthy();
  expect(screen.getByText('npm test -- cart')).toBeTruthy();
  fireEvent.click(button('Allow'));
  expect(answerPermission).not.toHaveBeenCalled();
  await pass(600);
  getAskedPermission.mockResolvedValue(null);
  fireEvent.click(button('Allow'));
  await pass(0);
  expect(answerPermission).toHaveBeenCalledExactlyOnceWith('s1', 'c1', true);
  expect(screen.getByText('Claude is waiting for your answer')).toBeTruthy();
});

test('Deny says no; a refused answer is told; the terminal is one click away', async () => {
  answerPermission.mockResolvedValue({ error: 'The session does not ask this any more.' });
  getAskedPermission.mockResolvedValue({ callId: 'c2', tool: 'Write', text: '/tmp/a.txt' });
  render(strip());
  await pass(0);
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
  render(strip());
  await pass(0);
  await pass(600);
  getAskedPermission.mockResolvedValue({ ...call, callId: 'c9', text: 'rm -r build' });
  notify('s1');
  await pass(0);
  expect(screen.getByText('rm -r build')).toBeTruthy();
  expect((button('Allow') as HTMLButtonElement).disabled).toBe(true);
});

test('with nothing certain, and for another CLI, only the way to the terminal', async () => {
  getAskedPermission.mockRejectedValue(new Error('no'));
  const { rerender } = render(strip());
  await pass(0);
  expect(screen.queryByRole('button', { name: 'Allow' })).toBeNull();
  getAskedPermission.mockClear();
  rerender(strip('Codex'));
  await pass(5000);
  expect(getAskedPermission).not.toHaveBeenCalled();
  expect(button('Open terminal')).toBeTruthy();
});
