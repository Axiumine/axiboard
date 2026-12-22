// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { describe, expect, test } from 'vitest';
import { itemOf, offState, stateOf } from './merge-queue.scenarios';
import { adviceText, checkText, headline, rejectionText, waitingCount } from '../../../../shared/src/merge-queue-text';

describe('what waits for the user', () => {
  test('is the rejected commits, a push to approve and a queue that gave up', () => {
    const items = [itemOf('a', { state: 'rejected' }), itemOf('b'), itemOf('c', { state: 'rejected' })];
    expect(waitingCount(stateOf({ items }))).toBe(2);
    expect(waitingCount(stateOf({ items, drain: 'awaiting-approval' }))).toBe(3);
    expect(waitingCount(stateOf({ drain: 'stopped' }))).toBe(1);
    expect(waitingCount(offState({ items }))).toBe(0);
  });
});

describe('the line of what the queue does', () => {
  test.each([
    [{ target: null }, 'Reading the queue...'],
    [{ paused: true }, 'Paused: nothing is checked and nothing lands. Sessions can still send commits. Resume to go on.'],
    [{ drain: 'awaiting-approval' as const }, 'The check passed. Nothing lands on main until you approve it.'],
    [{ drain: 'stopped' as const }, 'The queue gave up after several failures. Read why below, then try again.'],
    [{ drain: 'retrying' as const }, 'The last attempt failed. The queue tries again by itself.'],
    [{ check: { step: null, startedAt: null, entries: ['a', 'b'], search: null } }, 'Checking 2 commits. Those that pass land on main.'],
    [{ drain: 'running' as const }, 'Starting the check.'],
    [{ items: [itemOf('a')] }, '1 commit waiting to be checked.'],
    [{}, 'Nothing is waiting. Sessions send their commits here when they are ready to land.'],
  ])('%o', (over, line) => {
    expect(headline(stateOf(over))).toBe(line);
  });

  test('a queue that cannot be read is not "reading"', () => {
    expect(headline(stateOf({ target: null, problem: 'gone' }))).toMatch(/^Nothing is waiting/);
  });
});

test('each rejection says why and what can be done', () => {
  expect(rejectionText('check-failed')).toBe('The check failed with this commit.');
  expect(adviceText('check-failed')).toContain('fix it and send a new commit');
  expect(adviceText('conflict')).toContain('solve the conflict in its worktree');
});

test('the check says its step, and in plain words how a failing commit is looked for', () => {
  const items = [itemOf('a'), itemOf('b')];
  expect(checkText({ step: 'check', startedAt: null, entries: ['a'], search: null }, items)).toEqual(['Running "check" on 1 commit.']);
  const search = { testing: ['a'], passed: [], failed: ['b'], waiting: ['gone'] };
  expect(checkText({ step: null, startedAt: null, entries: ['a', 'b', 'gone'], search }, items)).toEqual([
    'Preparing 3 commits.',
    'The check failed on these commits together, so the queue splits them in parts to find the one that breaks it.',
    'Checking now: feat: a.',
    'Fails the check: feat: b.',
    'Not checked yet: gone.',
  ]);
});
