// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The pull requests of the sessions as the page keeps them: read at once and at each change, kept when a read fails.
import { beforeEach, expect, test, vi } from 'vitest';
import type { SessionPullRequest } from '../../../shared/src/session-next-step';
import { partly } from '../../../testing/stand-in';
import { followSessionPullRequests, pullRequestsOf, sessionPullRequests } from './session-pull-requests';

const pr = (number: number, title = ''): SessionPullRequest => ({ url: `https://github.com/o/shop/pull/${number}`, repo: 'o/shop', number, title, isDraft: false, review: null, checks: null, state: 'OPEN', readAt: 1 });
const settle = () => new Promise((resolve) => setTimeout(resolve));

beforeEach(() => {
  sessionPullRequests.set({});
});

test('they are read at once and at each change, the list is drawn again, and what did not change stays the same', async () => {
  let changed = (): void => {};
  const getSessionPullRequests = vi
    .fn()
    .mockResolvedValueOnce({ bySession: { a: [pr(1)], b: [pr(2)] } })
    .mockResolvedValueOnce({ bySession: { a: [pr(1)], b: [pr(2, 'New')] } });
  window.api = partly<typeof window.api>({
    getSessionPullRequests,
    onSessionPullRequestsChanged: (callback: () => void) => {
      changed = callback;
      return () => {};
    },
  });
  let redrawn = 0;
  followSessionPullRequests(() => {
    redrawn += 1;
  });
  await settle();
  const before = pullRequestsOf('a');
  expect([before[0]?.number, pullRequestsOf('b')[0]?.title, redrawn]).toEqual([1, '', 1]);
  changed();
  await settle();
  expect(pullRequestsOf('a')).toBe(before);
  expect([pullRequestsOf('b')[0]?.title, redrawn]).toEqual(['New', 2]);
  expect(pullRequestsOf('none')).toBe(pullRequestsOf('nor this one'));
});

test.each([
  ['main answers with an error', vi.fn().mockResolvedValue({ error: 'no database' })],
  ['the request fails', vi.fn().mockRejectedValue(new Error('closed'))],
])('when %s, those there were stay', async (_case, getSessionPullRequests) => {
  sessionPullRequests.set({ a: [pr(1)] });
  window.api = partly<typeof window.api>({ getSessionPullRequests, onSessionPullRequestsChanged: () => () => {} });
  const redraw = vi.fn();
  followSessionPullRequests(redraw);
  await settle();
  expect(pullRequestsOf('a')).toHaveLength(1);
  expect(redraw).not.toHaveBeenCalled();
});
