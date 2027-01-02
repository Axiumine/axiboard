// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The word and the dot of a session's row: what each activity says, and that they follow the session by themselves.
import { act, render } from '@testing-library/react';
import { expect, test } from 'vitest';
import { must } from '../../../testing/must';
import { bumpSessionRowStatus } from '../state/session-status';
import { SessionStateMark, rowStateOf } from './SessionStateMark';

test.each([
  ['attention', 'row-state is-attention', 'Needs you', 'Needs you'],
  ['running', 'row-state is-working', 'Working', 'Working'],
  ['subagent', 'row-state is-working is-subagent', 'Working', 'A subagent is working'],
  ['ready', 'row-state is-ready', 'Unread', 'Finished, not read yet'],
  ['idle', 'row-state is-idle', 'Open', 'Open'],
  ['', 'row-state is-stopped', 'Closed', 'Closed'],
])('%o says its word', (activity, className, word, title) => {
  const { container } = render(<SessionStateMark activityOf={() => activity} />);
  const mark = must(container.firstElementChild);
  expect([mark.className, mark.textContent, mark.getAttribute('title')]).toEqual([className, word, title]);
});

test('the state alone is the same, for who draws it another way', () => {
  expect(['subagent', 'ready', 'something else'].map(rowStateOf)).toEqual(['working', 'ready', 'stopped']);
});

test('a change of the sessions draws it again, until it is gone', () => {
  let activity = 'running';
  const { container, unmount } = render(<SessionStateMark activityOf={() => activity} />);
  activity = 'attention';
  expect(container.textContent).toBe('Working');
  act(bumpSessionRowStatus);
  expect(container.textContent).toBe('Needs you');
  unmount();
  bumpSessionRowStatus();
  expect(container.textContent).toBe('');
});
