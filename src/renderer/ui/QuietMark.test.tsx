// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The mark of a session at work that has gone quiet: nothing while it moves, the minutes as they pass, and each mark keeps
// to its own session, one drawn once included.
import { act, render } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import type { SessionQuiet } from '../../../shared/src/remote/dto';
import { setSessionQuiet } from '../state/session-quiet';
import { QuietMark } from './QuietMark';

const MINUTE = 60_000;
const say = (id: string, quiet: SessionQuiet | null) =>
  act(() => {
    setSessionQuiet(id, quiet);
  });

beforeEach(() => {
  vi.useFakeTimers({ now: 42 * MINUTE });
});
afterEach(() => {
  for (const id of ['a', 'b']) setSessionQuiet(id, null);
  vi.useRealTimers();
});

test('is there only while the session is quiet, and counts the minutes', () => {
  const { container } = render(<QuietMark sessionId="a" />);
  expect(container.innerHTML).toBe('');
  say('a', { workingSince: 0, since: 30 * MINUTE });
  expect(container.textContent).toBe('quiet 12m');
  expect(container.firstElementChild).toHaveAttribute('title', 'Working for 42m · quiet for 12m');
  act(() => {
    vi.advanceTimersByTime(3 * MINUTE);
  });
  expect(container.textContent).toBe('quiet 15m');
  say('a', null);
  expect(container.innerHTML).toBe('');
});

test('says the whole sentence where there is room, with the command that runs', () => {
  const { container } = render(<QuietMark sessionId={() => 'b'} className="chat-context" sentence />);
  say('a', { workingSince: 0, since: 0 });
  expect(container.innerHTML).toBe('');
  say('b', { workingSince: 0, since: 30 * MINUTE, command: 'npm test' });
  expect(container.firstElementChild?.className).toBe('quiet-mark chat-context');
  expect(container.textContent).toBe('Working for 42m · npm test running for 12m');
  // What it says changes while the mark stays: a time the last minute does not know yet.
  act(() => {
    vi.advanceTimersByTime(MINUTE / 2);
  });
  say('b', { workingSince: 0, since: 42.5 * MINUTE });
  expect(container.textContent).toBe('Working for 42m · quiet for 0m');
});
