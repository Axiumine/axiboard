// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What another place asks the History to open (asked.ts): the last one asked for is the one wanted, for a minute.
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { gitGraphAsk, gitGraphDropOldAsk } from './asked';
import { gitGraphState, gitGraphTabState } from './state';
import { wireGitGraph } from '../../app/wire/git-graph';
import { wireProjectPage } from '../../app/wire/project-page';

wireProjectPage();

wireGitGraph();

beforeEach(() => {
  vi.useFakeTimers({ now: 0 });
  gitGraphTabState.clear();
});
afterEach(() => {
  vi.useRealTimers();
});

test('the last thing asked for is the only one wanted', () => {
  const state = gitGraphState('p1');
  const onFocusMissed = vi.fn();
  gitGraphAsk(state, { pendingFocusHash: 'c1', pendingFocusRepo: '/work/shop', focusTries: 0, onFocusMissed });
  expect(state).toMatchObject({ pendingFocusHash: 'c1', pendingFocusRepo: '/work/shop', focusTries: 0, onFocusMissed });

  gitGraphAsk(state, { pendingUncommittedRepo: '/work/shop-api' });
  expect(state.pendingUncommittedRepo).toBe('/work/shop-api');
  expect(state.pendingFocusHash).toBeUndefined();

  // The Timeline of a file asks for the same commit: it is not the first place that is told when it is missed.
  gitGraphAsk(state, { pendingFocusHash: 'c1', pendingFocusRepo: '/work/shop', focusTries: 0 });
  expect(state.pendingUncommittedRepo).toBeUndefined();
  expect(state.onFocusMissed).toBeUndefined();
});

test('one that was not opened within a minute is dropped as the History shows, once', () => {
  const state = gitGraphState('p1');
  gitGraphDropOldAsk(state);
  gitGraphAsk(state, { pendingFocusHash: 'c1' });
  vi.advanceTimersByTime(59_999);
  gitGraphDropOldAsk(state);
  expect(state.pendingFocusHash).toBe('c1');
  vi.advanceTimersByTime(1);
  gitGraphDropOldAsk(state);
  expect(state).toMatchObject({ pendingFocusHash: null, pendingUncommittedRepo: null });

  // What the History itself wants after that is not of that ask.
  state.pendingFocusHash = 'c2';
  gitGraphDropOldAsk(state);
  expect(state.pendingFocusHash).toBe('c2');
});
