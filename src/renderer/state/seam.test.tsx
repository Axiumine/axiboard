// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { expect, test } from 'vitest';
import { seam } from './seam';

test('used before it is given, it throws and names what is missing', () => {
  const [used] = seam<{ answer: number }>('the answer');
  expect(() => used.answer).toThrow(new ReferenceError('the answer is not wired'));
});

test('once given, each use reads what was given last', () => {
  const [used, give] = seam<{ answer: number }>('the answer');
  give({ answer: 1 });
  expect(used.answer).toBe(1);
  give({ answer: 2 });
  expect(used.answer).toBe(2);
});
