// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The mark of a session that waits for something else than the user: what it awaits, with an hourglass and the minutes as
// they pass, or else what its CLI runs in the background, without one.
import { act, render } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import type { SessionAwaiting, SessionBackground } from '../../../shared/src/remote/dto';
import { setSessionAwaiting } from '../state/session-awaiting';
import { AwaitingMark, AwaitingSentence } from './AwaitingMark';

const MINUTE = 60_000;
const NOON = Date.UTC(2026, 0, 9, 12);
const say = (id: string, awaiting: SessionAwaiting | null, background: SessionBackground | null = null) =>
  act(() => {
    setSessionAwaiting(id, awaiting, background);
  });
const onCart = (since: number): SessionAwaiting => ({ since, until: NOON + 10 * MINUTE, for: [{ kind: 'session', sessionId: 'b', title: 'Fix the cart' }] });
const passes = (ms: number) =>
  act(() => {
    vi.advanceTimersByTime(ms);
  });

beforeEach(() => {
  vi.useFakeTimers({ now: NOON });
});
afterEach(() => {
  for (const id of ['a', 'b']) setSessionAwaiting(id, null, null);
  vi.useRealTimers();
});

test('says what is awaited and for how long, with an hourglass', () => {
  const { container } = render(<AwaitingMark sessionId="a" />);
  expect(container.innerHTML).toBe('');
  say('a', onCart(NOON - 12 * MINUTE));
  expect(container.textContent).toBe('Awaiting Fix the cart · 12m');
  expect(container.firstElementChild).toHaveAttribute('title', 'Awaiting Fix the cart since 11:48, until 12:10 at most. It goes on by itself: nothing is asked of you.');
  expect(container.firstElementChild?.className).toBe('awaiting-mark');
  expect(container.querySelector('svg')).not.toBeNull();
  passes(3 * MINUTE);
  expect(container.textContent).toBe('Awaiting Fix the cart · 15m');
  say('a', null);
  expect(container.innerHTML).toBe('');
});

test('what runs in the background is a note without the hourglass, and waits behind what is awaited', () => {
  const { container } = render(<AwaitingMark sessionId="a" />);
  const background = { count: 2, since: NOON - 5 * MINUTE, titles: ['npm run dev', 'npm test'] };
  say('a', null, background);
  expect(container.textContent).toBe('2 background tasks running · 5m');
  expect(container.firstElementChild).toHaveAttribute('title', '2 background tasks running · 5m: npm run dev, npm test. The session itself has finished its turn.');
  expect(container.querySelector('svg')).toBeNull();
  say('a', onCart(NOON), background);
  expect(container.textContent).toBe('Awaiting Fix the cart · 0m');
});

test('where there is no room, what it waits for is cut and for how long stays', () => {
  const { container } = render(<AwaitingMark sessionId="a" />);
  const cut = () => container.querySelector('.awaiting-mark-what')?.textContent;
  say('a', { ...onCart(NOON - MINUTE), for: [{ kind: 'session', sessionId: 'b', title: 'Cart · tests' }] });
  expect(cut()).toBe('Awaiting Cart · tests');
  expect(container.textContent).toBe('Awaiting Cart · tests · 1m');
  say('a', { ...onCart(NOON), for: [{ kind: 'time', at: NOON + 5 * MINUTE }] });
  expect(cut()).toBe('Awaiting 12:05');
  expect(container.textContent).toBe('Awaiting 12:05');
});

test('says the whole sentence over the chat, announces what is awaited in a place that was there before, and never the minutes that pass', () => {
  const { container, getByRole } = render(<AwaitingSentence sessionId={() => 'b'} />);
  const status = getByRole('status');
  say('a', onCart(NOON));
  expect(container.textContent).toBe('');
  say('b', onCart(NOON));
  expect(getByRole('status')).toBe(status);
  expect(status.firstElementChild?.className).toBe('awaiting-mark chat-context');
  expect(container.textContent).toMatch(/^Awaiting Fix the cart since 12:00, until 12:10 at most\./);
  // What it says changes while the mark stays: a time the last minute does not know yet.
  passes(MINUTE / 2);
  say('b', null, { count: 1, since: NOON + MINUTE / 2 });
  expect(container.textContent).toBe('Background task running · 0m. The session itself has finished its turn.');
  expect(status.textContent).toBe('');
});
