// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { expect, it } from '@jest/globals';

import type { ChatRow } from '@axiboard/shared/chat/chat-groups';
import { promptStep } from '../prompt-steps';

const row = (id: string, kind: 'user' | 'assistant', text = id) => ({ kind: 'item', id, item: { id, kind, text } }) as unknown as ChatRow;
// Newest first, as the list has them.
const rows = [row('a3', 'assistant'), row('u3', 'user'), row('a2', 'assistant'), row('x', 'user', '[Request interrupted by user]'), row('u2', 'user'), row('u1', 'user')];

it('goes to the request before the oldest row on screen, and after the newest', () => {
  expect(promptStep(rows, new Set(['a3', 'u3']), null, -1)).toBe(4);
  expect(promptStep(rows, new Set(['u2', 'x']), null, 1)).toBe(1);
});

it('steps from the one it went to while it is still on screen', () => {
  expect(promptStep(rows, new Set(['u2', 'x', 'a2']), 'u2', -1)).toBe(5);
  expect(promptStep(rows, new Set(['u2', 'u1']), 'u2', 1)).toBe(1);
});

it('has nowhere to go past the first and the last', () => {
  expect(promptStep(rows, new Set(['u1']), 'u1', -1)).toBeNull();
  expect(promptStep(rows, new Set(['a3', 'u3']), 'u3', 1)).toBeNull();
});
