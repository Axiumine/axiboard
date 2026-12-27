// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The call a conversation is opened at.
import { describe, expect, test } from 'vitest';
import { findCall } from './wanted-call';

const at = (minute: number): string => `2026-12-01T10:${String(minute).padStart(2, '0')}:00.000Z`;
const calls = (minute: number, ...ids: (string | undefined)[]) => ({ type: 'assistant', timestamp: at(minute), message: { content: [{ type: 'text', text: 'x' }, ...ids.map((id) => ({ type: 'tool_use', name: 'exec', ...(id ? { id } : {}) }))] } });
const entries = [{ type: 'user', timestamp: at(0), message: { content: 'hello' } }, calls(1, 'a', 'b'), { type: 'message', role: 'assistant', content: [{ type: 'tool_use', id: 'no-time' }] }, calls(5, 'c', undefined)];

describe('findCall', () => {
  test('is the call with that id, whenever it was', () => {
    expect(findCall(entries, { id: 'a', at: at(9) })).toBe('a');
    expect(findCall(entries, { id: 'no-time', at: '' })).toBe('no-time');
  });

  test('is the last call made before the action when no call has its id', () => {
    expect(findCall(entries, { id: 'exec-1', at: at(3) })).toBe('b');
    expect(findCall(entries, { id: 'exec-1', at: at(5) })).toBe('c');
  });

  test('is none when nothing was called yet, or the time is not known', () => {
    expect(findCall(entries, { id: 'exec-1', at: at(0) })).toBeUndefined();
    expect(findCall(entries, { id: 'exec-1', at: '' })).toBeUndefined();
    expect(findCall([], { id: 'exec-1', at: at(3) })).toBeUndefined();
  });
});
