// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The shapes of the Sessions tab's list are types only: the module loads and exports no value.
import { expect, test } from 'vitest';

test('the types module has nothing at run time', async () => {
  const types = await import('./types');
  expect(Object.keys(types)).toEqual([]);
});
