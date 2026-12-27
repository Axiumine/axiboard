/** @jest-environment node */
// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { afterEach, beforeEach, expect, it, jest } from '@jest/globals';

import { watchLock } from '../lock';

// The lock of a Linux screen: asked while a microphone may be open, and until the screen is unlocked.

let locked: boolean;
const isLocked = jest.fn(async () => locked);
const onChange = jest.fn();
const pass = (seconds: number) => jest.advanceTimersByTimeAsync(seconds * 1000);

beforeEach(() => {
  jest.useFakeTimers();
  locked = false;
  isLocked.mockClear();
  onChange.mockClear();
});
afterEach(() => {
  jest.useRealTimers();
});

it('asks only while a dictation can last, and again with the next one', async () => {
  const opened = watchLock({ isLocked, onChange });
  await pass(60);
  expect(isLocked).not.toHaveBeenCalled();
  opened();
  await pass(4);
  opened();
  await pass(1);
  expect(isLocked).toHaveBeenCalledTimes(1);
  await pass(300);
  const asked = isLocked.mock.calls.length;
  expect(asked).toBeLessThanOrEqual(26);
  await pass(300);
  expect(isLocked).toHaveBeenCalledTimes(asked);
  opened();
  await pass(5);
  expect(isLocked).toHaveBeenCalledTimes(asked + 1);
  expect(onChange).not.toHaveBeenCalled();
});

it('tells a lock within five seconds, and the unlock however late', async () => {
  watchLock({ isLocked, onChange })();
  locked = true;
  await pass(5);
  expect(onChange.mock.calls).toEqual([[true]]);
  await pass(600);
  locked = false;
  await pass(5);
  expect(onChange.mock.calls).toEqual([[true], [false]]);
  isLocked.mockClear();
  await pass(60);
  expect(isLocked).not.toHaveBeenCalled();
});
