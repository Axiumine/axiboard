// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What Settings shows beside a setting while it saves: the note, the notice and the locked CLI toggles.
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { FieldState, NOTICE_MS, SAVED_NOTE_MS } from './field-state';
import { unchecked } from '../../../../testing/stand-in';

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

test('"Saved" shows at once, empties after its time and keeps its element', () => {
  const state = new FieldState();
  const listener = vi.fn();
  state.subscribe(listener);
  state.noteSaved('theme');
  expect(state.noteOf('theme')).toEqual({ text: 'Saved', error: false });
  expect(listener).toHaveBeenCalledTimes(1);
  vi.advanceTimersByTime(SAVED_NOTE_MS);
  expect(state.noteOf('theme')).toEqual({ text: '', error: false });
  expect(listener).toHaveBeenCalledTimes(2);
  expect(state.noteOf('other')).toBeUndefined();
});

test('a second "Saved" restarts the time of the first, and an error replaces it for good', () => {
  const state = new FieldState();
  state.noteSaved('a');
  vi.advanceTimersByTime(SAVED_NOTE_MS - 100);
  state.noteSaved('a');
  vi.advanceTimersByTime(SAVED_NOTE_MS - 100);
  expect(state.noteOf('a')?.text).toBe('Saved');
  vi.advanceTimersByTime(100);
  expect(state.noteOf('a')?.text).toBe('');

  state.noteSaved('b');
  state.noteError('b', 'refused');
  expect(state.noteOf('b')).toEqual({ text: 'refused', error: true });
  vi.advanceTimersByTime(SAVED_NOTE_MS * 2);
  expect(state.noteOf('b')).toEqual({ text: 'refused', error: true });
});

test('a "Saved" whose note was taken away by the time it ends changes nothing', () => {
  const state = new FieldState();
  const listener = vi.fn();
  state.noteSaved('a');
  state.subscribe(listener);
  // Reach in as the timer would find it: the note is gone.
  unchecked<Map<string, unknown>>(Reflect.get(state, 'notes')).delete('a');
  vi.advanceTimersByTime(SAVED_NOTE_MS);
  expect(listener).not.toHaveBeenCalled();
  expect(state.noteOf('a')).toBeUndefined();
});

test('a notice goes by itself, and a newer one replaces it and its timer', () => {
  const state = new FieldState();
  const listener = vi.fn();
  state.subscribe(listener);
  state.notice('x', 'first');
  expect(state.noticeOf('x')).toBe('first');
  vi.advanceTimersByTime(NOTICE_MS - 1000);
  state.notice('x', 'second');
  vi.advanceTimersByTime(1000);
  expect(state.noticeOf('x')).toBe('second');
  vi.advanceTimersByTime(NOTICE_MS - 1000);
  expect(state.noticeOf('x')).toBeUndefined();
  expect(listener).toHaveBeenCalledTimes(3);
});

test('a listener that unsubscribed hears nothing more', () => {
  const state = new FieldState();
  const listener = vi.fn();
  const off = state.subscribe(listener);
  off();
  state.noteError('a', 'x');
  expect(listener).not.toHaveBeenCalled();
});

test('the locked CLI toggles change only when the set does', () => {
  const state = new FieldState();
  const listener = vi.fn();
  state.subscribe(listener);
  state.setLocked(new Set());
  expect(listener).not.toHaveBeenCalled();
  state.setLocked(new Set(['claude']));
  expect(state.isLocked('claude')).toBe(true);
  expect(state.isLocked('codex')).toBe(false);
  expect(listener).toHaveBeenCalledTimes(1);
  state.setLocked(new Set(['claude']));
  expect(listener).toHaveBeenCalledTimes(1);
  state.setLocked(new Set(['codex']));
  expect(state.isLocked('claude')).toBe(false);
  expect(listener).toHaveBeenCalledTimes(2);
  state.setLocked(new Set(['codex', 'opencode']));
  expect(listener).toHaveBeenCalledTimes(3);
});
