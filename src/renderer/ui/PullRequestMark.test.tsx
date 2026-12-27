// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The pull request on a session's row: nothing without one, the one that matters most, and a click that opens it and nothing else.
import { act, fireEvent, render } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import type { SessionPullRequest } from '../../../shared/src/session-next-step';
import { must } from '../../../testing/must';
import { partly } from '../../../testing/stand-in';
import { sessionPullRequests } from '../state/session-pull-requests';
import { PullRequestMark } from './PullRequestMark';

const pr = (number: number, more: Partial<SessionPullRequest> = {}): SessionPullRequest => ({
  url: `https://github.com/o/shop/pull/${number}`,
  repo: 'o/shop',
  number,
  title: `T${number}`,
  isDraft: false,
  review: null,
  checks: null,
  state: 'OPEN',
  readAt: Date.now(),
  ...more,
});

afterEach(() => {
  act(() => {
    sessionPullRequests.set({});
  });
});

test('says the number, what is to be mended and how many more; the tooltip has them all, the one shown first', () => {
  const { container } = render(<PullRequestMark sessionId={() => 'a'} />);
  expect(container.innerHTML).toBe('');
  act(() => {
    sessionPullRequests.set({ a: [pr(1, { state: 'MERGED' }), pr(2, { checks: 'FAILURE' })], b: [pr(3)] });
  });
  const mark = container.firstElementChild;
  expect(mark?.className).toBe('pr-mark is-trouble');
  expect(mark?.textContent).toBe('#2 ✕ +1');
  expect(mark).toHaveAttribute('title', 'o/shop#2 T2 · open · checks failed\no/shop#1 T1 · merged');
});

test('a click opens it on GitHub, not the session', () => {
  window.api = partly<typeof window.api>({ openExternal: vi.fn() });
  sessionPullRequests.set({ a: [pr(1)] });
  const opened = vi.fn();
  const { container } = render(
    <div onClick={opened}>
      <PullRequestMark sessionId="a" />
    </div>,
  );
  fireEvent.click(must(container.querySelector('.pr-mark')));
  expect(window.api.openExternal).toHaveBeenCalledWith('https://github.com/o/shop/pull/1');
  expect(opened).not.toHaveBeenCalled();
});
