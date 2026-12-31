// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// One call at a time: what is asked while one is on its way is not sent, and after it, refused or not, the next one is.
import { act, renderHook } from '@testing-library/react';
import { expect, test, vi } from 'vitest';
import { useOneAtATime } from './useOneAtATime';

test('a second call waits for nobody and is dropped; a call that fails frees the buttons', async () => {
  const hook = renderHook(() => useOneAtATime());
  let fail: (reason: Error) => void = () => {};
  const call = vi.fn(() => new Promise((_, reject) => (fail = reject)));
  let first: Promise<void> = Promise.resolve();
  act(() => {
    const [, once] = hook.result.current;
    first = once(call);
    void once(call);
  });
  expect(call).toHaveBeenCalledOnce();
  expect(hook.result.current[0]).toBe(true);
  await act(async () => {
    fail(new Error('no'));
    await expect(first).rejects.toThrow('no');
  });
  expect(hook.result.current[0]).toBe(false);
});
