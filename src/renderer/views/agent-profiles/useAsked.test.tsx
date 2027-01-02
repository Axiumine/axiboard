// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A token of main is good once: what spends it asks for a new one when it is refused, however it is refused.
import { expect, test, vi } from 'vitest';
import { spent } from './useAsked';

test('a call that fails asks again and hands its failure to the dialog', async () => {
  const again = vi.fn();
  const failure = new Error('No handler for this call');
  await expect(spent(Promise.reject(failure), again)).rejects.toBe(failure);
  expect(again).toHaveBeenCalledOnce();
});

test('a refusal asks again and is thrown; what was done is handed back with nothing asked', async () => {
  const again = vi.fn();
  await expect(spent(Promise.resolve({ error: 'The file changed' }), again)).rejects.toThrow('The file changed');
  expect(again).toHaveBeenCalledOnce();
  await expect(spent(Promise.resolve({ written: 2 }), again)).resolves.toEqual({ written: 2 });
  expect(again).toHaveBeenCalledOnce();
});
