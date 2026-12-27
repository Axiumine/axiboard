// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A drag by hand (follow-pointer.ts): it follows the pointer, and ends once
// whether or not the release is seen, and says which of the two it was.
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { callsOf } from '../../../testing/must';
import { followPointer } from './follow-pointer';

let handle: HTMLElement;
const onMove = vi.fn();
const onEnd = vi.fn();

const pointer = (type: string, init: MouseEventInit = {}): PointerEvent => new PointerEvent(type, { bubbles: true, ...init });

beforeEach(() => {
  handle = document.createElement('div');
  handle.setPointerCapture = vi.fn();
  document.body.append(handle);
  followPointer(handle, pointer('pointerdown', { clientX: 10, clientY: 10, buttons: 1 }), { onMove, onEnd });
});

afterEach(() => {
  window.dispatchEvent(pointer('pointerup'));
  handle.remove();
  vi.clearAllMocks();
});

test('follows the pointer until it is released, and no further', () => {
  handle.dispatchEvent(pointer('pointermove', { clientX: 60, clientY: 40, buttons: 1 }));
  expect(onMove).toHaveBeenCalledWith(50, 30);
  handle.dispatchEvent(pointer('pointerup'));
  handle.dispatchEvent(pointer('pointermove', { clientX: 90, clientY: 90, buttons: 1 }));
  expect(onMove).toHaveBeenCalledTimes(1);
  expect(callsOf(onEnd)).toEqual([[true]]);
});

test.each([
  ['the capture is lost', () => handle.dispatchEvent(pointer('lostpointercapture'))],
  ['the pointer is cancelled', () => window.dispatchEvent(pointer('pointercancel'))],
  ['another window comes to the front', () => window.dispatchEvent(new Event('blur'))],
  ['the pointer comes back with no button down', () => document.body.dispatchEvent(pointer('pointermove', { clientX: 60, clientY: 40 }))],
])('ends when %s, without the release', (_what, happens) => {
  happens();
  expect(callsOf(onEnd)).toEqual([[false]]);
  expect(onMove).not.toHaveBeenCalled();
  window.dispatchEvent(pointer('pointerup'));
  expect(onEnd).toHaveBeenCalledTimes(1);
});

test('a pointer that cannot be captured is followed all the same', () => {
  handle.dispatchEvent(pointer('pointerup'));
  handle.setPointerCapture = () => {
    throw new DOMException('gone', 'NotFoundError');
  };
  followPointer(handle, pointer('pointerdown', { clientX: 0, clientY: 0, buttons: 1 }), { onMove, onEnd });
  document.body.dispatchEvent(pointer('pointermove', { clientX: 5, clientY: 6, buttons: 1 }));
  expect(onMove).toHaveBeenCalledWith(5, 6);
});

test('is given up by hand, as with a key: not released, and once', () => {
  handle.dispatchEvent(pointer('pointerup'));
  vi.clearAllMocks();
  const giveUp = followPointer(handle, pointer('pointerdown', { clientX: 0, clientY: 0, buttons: 1 }), { onMove, onEnd });
  giveUp();
  giveUp();
  document.body.dispatchEvent(pointer('pointermove', { clientX: 5, clientY: 6, buttons: 1 }));
  expect(callsOf(onEnd)).toEqual([[false]]);
  expect(onMove).not.toHaveBeenCalled();
});
