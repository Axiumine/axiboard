// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The transcript hook of the Chat (useChatTranscript.ts) against a mocked window.api: the first look and the reads
// after it, every shape of answer (none, an error, a reset, nothing new, a failure), a read asked during a read, a
// session left while it reads, the earlier messages, and the time the user last wrote.
import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import type { ChatItem } from '../../../../shared/src/chat/transcript';
import { chatEventHub } from './chat-test-events';
import { FIRST_ENTRIES, lastUserTime, useChatTranscript } from './useChatTranscript';

const hub = chatEventHub();
const { on, emit } = hub;
const api = {
  readSessionEnd: vi.fn(),
  readSessionPlace: vi.fn(),
  readSessionEntries: vi.fn(),
  readSessionBefore: vi.fn(),
  onProjectsChanged: on('projects'),
  onCliBusyState: on('busy'),
};

let n = 0;
const entry = (text: string, type: 'user' | 'assistant' = 'user') => ({ type, uuid: `e${++n}`, timestamp: '2026-12-07T10:00:00Z', message: { content: [{ type: 'text', text }] } });
const texts = (items: ChatItem[]) => items.map((item) => ('text' in item ? item.text : ''));
/** A promise a test settles itself. */
function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

/** Runs `fn` inside act and lets what it settled run on. */
const settle = (fn: () => void) =>
  act(async () => {
    fn();
    await Promise.resolve();
  });

beforeEach(() => {
  hub.reset();
  for (const fn of [api.readSessionEnd, api.readSessionEntries, api.readSessionBefore]) fn.mockReset();
  api.readSessionPlace.mockReset().mockResolvedValue({});
  Object.assign(window, { api: api });
});
afterEach(() => {
  cleanup();
  Reflect.deleteProperty(window, 'api');
});

type Focus = { id: string | null };

describe('useChatTranscript: reading', () => {
  test('no session: nothing to read and nothing loading', () => {
    const { result } = renderHook(() => useChatTranscript(null));
    expect(result.current).toMatchObject({ items: [], error: '', loading: false, earlier: 0, loadingEarlier: false, loadEarlier: undefined });
    expect(api.readSessionEnd).not.toHaveBeenCalled();
    emit('projects', 'sessions');
    expect(api.readSessionEnd).not.toHaveBeenCalled();
    expect(result.current.items).toEqual([]);
  });

  test('the last entries first, then only what was written since the cursor', async () => {
    api.readSessionEnd.mockResolvedValue({ entries: [entry('hello')], cursor: 40 });
    api.readSessionEntries.mockResolvedValue({ entries: [entry('more')], cursor: 90 });
    const { result } = renderHook(() => useChatTranscript('s1'));
    expect(result.current.loading).toBe(true);
    await waitFor(() => expect(texts(result.current.items)).toEqual(['hello']));
    expect(api.readSessionEnd).toHaveBeenCalledWith('s1', FIRST_ENTRIES);
    expect(result.current.loading).toBe(false);
    emit('projects', 'sessions');
    await waitFor(() => expect(texts(result.current.items)).toEqual(['hello', 'more']));
    expect(api.readSessionEntries).toHaveBeenCalledWith('s1', 40);
    emit('projects', 'other');
    emit('busy', 'elsewhere', false);
    emit('busy', 's1', true);
    expect(api.readSessionEntries).toHaveBeenCalledTimes(1);
    api.readSessionEntries.mockResolvedValue({ entries: [entry('stopped')], cursor: 120 });
    emit('busy', 's1', false);
    await waitFor(() => expect(texts(result.current.items)).toContain('stopped'));
    expect(api.readSessionEntries).toHaveBeenLastCalledWith('s1', 90);
  });

  test('an answer with no cursor keeps the one it had; nothing new leaves the items as they are', async () => {
    api.readSessionEnd.mockResolvedValue({ entries: [entry('hello')], cursor: 10 });
    api.readSessionEntries.mockResolvedValue({ entries: [] });
    const { result } = renderHook(() => useChatTranscript('s1'));
    await waitFor(() => expect(result.current.items).toHaveLength(1));
    const before = result.current.items;
    emit('projects', 'sessions');
    await waitFor(() => expect(api.readSessionEntries).toHaveBeenCalledTimes(1));
    emit('projects', 'sessions');
    await waitFor(() => expect(api.readSessionEntries).toHaveBeenCalledTimes(2));
    expect(api.readSessionEntries).toHaveBeenLastCalledWith('s1', 10);
    expect(result.current.items).toBe(before);
  });

  test('a first read with an empty answer still ends the loading, and a missing list counts as empty', async () => {
    api.readSessionEnd.mockResolvedValue({});
    const { result } = renderHook(() => useChatTranscript('s1'));
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.items).toEqual([]);
  });

  test('no answer at all ends the loading; the next event reads again from the start', async () => {
    api.readSessionEnd.mockResolvedValueOnce(null).mockResolvedValue({ entries: [entry('late')], cursor: 5 });
    const { result } = renderHook(() => useChatTranscript('s1'));
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.items).toEqual([]);
    emit('projects', 'sessions');
    await waitFor(() => expect(texts(result.current.items)).toEqual(['late']));
    expect(api.readSessionEnd).toHaveBeenCalledTimes(2);
  });

  test('a session with no transcript yet is not an error; any other error shows, and the next good read clears it', async () => {
    api.readSessionEnd.mockResolvedValueOnce({ error: 'Session not found in cache' }).mockResolvedValueOnce({ error: 'Disk full' });
    const { result } = renderHook(() => useChatTranscript('s1'));
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.error).toBe('');
    emit('projects', 'sessions');
    await waitFor(() => expect(result.current.error).toBe('Disk full'));
    api.readSessionEnd.mockResolvedValue({ entries: [entry('back')], cursor: 3 });
    emit('projects', 'sessions');
    await waitFor(() => expect(result.current.error).toBe(''));
    expect(texts(result.current.items)).toEqual(['back']);
  });

  test('a read that throws shows the message of the error, or the text of what was thrown', async () => {
    api.readSessionEnd.mockRejectedValueOnce(new Error('socket closed')).mockRejectedValueOnce('plain text');
    const { result } = renderHook(() => useChatTranscript('s1'));
    await waitFor(() => expect(result.current.error).toBe('socket closed'));
    expect(result.current.loading).toBe(false);
    emit('projects', 'sessions');
    await waitFor(() => expect(result.current.error).toBe('plain text'));
  });

  test('the last messages are there at once; how many come first is said once it is counted', async () => {
    const counted = deferred<unknown>();
    api.readSessionEnd.mockResolvedValue({ entries: [entry('now')], cursor: 40, shown: 1, messages: 1 });
    api.readSessionPlace.mockReturnValue(counted.promise);
    const { result } = renderHook(() => useChatTranscript('s1'));
    await waitFor(() => expect(texts(result.current.items)).toEqual(['now']));
    expect(result.current).toMatchObject({ loading: false, earlier: 0, loadEarlier: undefined });
    expect(api.readSessionPlace).toHaveBeenCalledWith('s1', 40, 1, 1);
    await settle(() => counted.resolve({ before: 50, earlier: 4 }));
    await waitFor(() => expect(result.current.earlier).toBe(4));
    api.readSessionBefore.mockResolvedValue({ entries: [entry('before')], earlier: 0 });
    act(() => result.current.loadEarlier?.(2));
    await waitFor(() => expect(texts(result.current.items)).toEqual(['before', 'now']));
    expect(api.readSessionBefore).toHaveBeenCalledWith('s1', 50, 2);
  });

  test('a count that fails says nothing, and one for a session left meanwhile is dropped', async () => {
    const late = deferred<unknown>();
    api.readSessionEnd.mockResolvedValue({ entries: [entry('now')], cursor: 40, shown: 1, messages: 1 });
    api.readSessionPlace.mockRejectedValueOnce(new Error('gone')).mockReturnValueOnce(late.promise);
    const { result, rerender } = renderHook(({ id }: { id: string }) => useChatTranscript(id), { initialProps: { id: 's1' } });
    await waitFor(() => expect(api.readSessionPlace).toHaveBeenCalledTimes(1));
    rerender({ id: 's2' });
    await waitFor(() => expect(api.readSessionPlace).toHaveBeenCalledTimes(2));
    rerender({ id: 's3' });
    await settle(() => late.resolve({ before: 50, earlier: 4 }));
    await waitFor(() => expect(api.readSessionPlace).toHaveBeenCalledTimes(3));
    expect(result.current).toMatchObject({ error: '', earlier: 0 });
  });

  test('a transcript rewritten from its start replaces the items, and nothing comes before them', async () => {
    api.readSessionEnd.mockResolvedValue({ entries: [entry('old')], cursor: 10, earlier: 3, before: 7 });
    const { result } = renderHook(() => useChatTranscript('s1'));
    await waitFor(() => expect(result.current.earlier).toBe(3));
    api.readSessionEntries.mockResolvedValue({ reset: true, entries: [entry('fresh')], cursor: 4 });
    emit('projects', 'sessions');
    await waitFor(() => expect(texts(result.current.items)).toEqual(['fresh']));
    expect(result.current.earlier).toBe(0);
    expect(result.current.loadEarlier).toBeUndefined();
  });

  test('a rewrite with nothing in it empties the chat', async () => {
    api.readSessionEnd.mockResolvedValue({ entries: [entry('old')], cursor: 10 });
    const { result } = renderHook(() => useChatTranscript('s1'));
    await waitFor(() => expect(result.current.items).toHaveLength(1));
    api.readSessionEntries.mockResolvedValue({ reset: true });
    emit('projects', 'sessions');
    await waitFor(() => expect(result.current.items).toEqual([]));
  });

  test('an event during a read reads once more when it ends', async () => {
    const first = deferred<unknown>();
    api.readSessionEnd.mockReturnValueOnce(first.promise);
    api.readSessionEntries.mockResolvedValue({ entries: [entry('next')], cursor: 20 });
    const { result } = renderHook(() => useChatTranscript('s1'));
    emit('projects', 'sessions');
    emit('projects', 'sessions');
    expect(api.readSessionEnd).toHaveBeenCalledTimes(1);
    await settle(() => first.resolve({ entries: [entry('first')], cursor: 10 }));
    await waitFor(() => expect(texts(result.current.items)).toEqual(['first', 'next']));
    expect(api.readSessionEntries).toHaveBeenCalledTimes(1);
  });

  test('a read of a session left meanwhile is dropped, whether it answers or fails', async () => {
    const slow = deferred<unknown>();
    const failing = deferred<unknown>();
    api.readSessionEnd
      .mockReturnValueOnce(slow.promise)
      .mockReturnValueOnce(failing.promise)
      .mockResolvedValue({ entries: [entry('s3')], cursor: 1 });
    const { result, rerender } = renderHook(({ id }: { id: string }) => useChatTranscript(id), { initialProps: { id: 's1' } });
    rerender({ id: 's2' });
    await settle(() => slow.resolve({ entries: [entry('stale')], cursor: 9 }));
    expect(result.current.items).toEqual([]);
    rerender({ id: 's3' });
    await settle(() => failing.reject(new Error('late failure')));
    await waitFor(() => expect(texts(result.current.items)).toEqual(['s3']));
    expect(result.current.error).toBe('');
  });

  test('going to another session starts over: the old items go, the new session is read', async () => {
    api.readSessionEnd.mockResolvedValueOnce({ entries: [entry('one')], cursor: 5 }).mockResolvedValueOnce({ entries: [entry('two')], cursor: 7 });
    const first: Focus = { id: 's1' };
    const { result, rerender } = renderHook(({ id }: Focus) => useChatTranscript(id), { initialProps: first });
    await waitFor(() => expect(texts(result.current.items)).toEqual(['one']));
    rerender({ id: 's2' });
    await waitFor(() => expect(texts(result.current.items)).toEqual(['two']));
    rerender({ id: null });
    await waitFor(() => expect(result.current).toMatchObject({ items: [], loading: false }));
  });
});

describe('useChatTranscript: earlier messages', () => {
  const start = async () => {
    api.readSessionEnd.mockResolvedValue({ entries: [entry('now')], cursor: 10, earlier: 4, before: 50 });
    const hook = renderHook(() => useChatTranscript('s1'));
    await waitFor(() => expect(hook.result.current.loadEarlier).toBeDefined());
    return hook;
  };

  test('reads the earlier ones before the last and puts them first', async () => {
    const { result } = await start();
    api.readSessionBefore.mockResolvedValue({ entries: [entry('before')], earlier: 0, before: undefined });
    act(() => result.current.loadEarlier?.(2));
    await waitFor(() => expect(texts(result.current.items)).toEqual(['before', 'now']));
    expect(api.readSessionBefore).toHaveBeenCalledWith('s1', 50, 2);
    expect(result.current.earlier).toBe(0);
    expect(result.current.loadEarlier).toBeUndefined();
    expect(result.current.loadingEarlier).toBe(false);
  });

  test('an answer with no counts says none are left; no entries add nothing', async () => {
    const { result } = await start();
    api.readSessionBefore.mockResolvedValue({});
    act(() => result.current.loadEarlier?.(2));
    await waitFor(() => expect(result.current.earlier).toBe(0));
    expect(texts(result.current.items)).toEqual(['now']);
  });

  test('a second ask during a read is ignored', async () => {
    const { result } = await start();
    const pending = deferred<unknown>();
    api.readSessionBefore.mockReturnValue(pending.promise);
    act(() => result.current.loadEarlier?.(2));
    await waitFor(() => expect(result.current.loadingEarlier).toBe(true));
    act(() => result.current.loadEarlier?.(2));
    expect(api.readSessionBefore).toHaveBeenCalledTimes(1);
    await settle(() => pending.resolve({ entries: [], earlier: 4, before: 50 }));
    await waitFor(() => expect(result.current.loadingEarlier).toBe(false));
  });

  test('no answer changes nothing; an error shows and the ones to read stay', async () => {
    const { result } = await start();
    api.readSessionBefore.mockResolvedValueOnce(null).mockResolvedValueOnce({ error: 'Too far back' });
    act(() => result.current.loadEarlier?.(2));
    await waitFor(() => expect(api.readSessionBefore).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(result.current.loadingEarlier).toBe(false));
    expect(result.current.error).toBe('');
    act(() => result.current.loadEarlier?.(2));
    await waitFor(() => expect(result.current.error).toBe('Too far back'));
    expect(result.current.earlier).toBe(4);
  });

  test('a failed read shows its message, or the text thrown', async () => {
    const { result } = await start();
    api.readSessionBefore.mockRejectedValueOnce(new Error('broken pipe')).mockRejectedValueOnce('odd');
    act(() => result.current.loadEarlier?.(2));
    await waitFor(() => expect(result.current.error).toBe('broken pipe'));
    await waitFor(() => expect(result.current.loadingEarlier).toBe(false));
    act(() => result.current.loadEarlier?.(2));
    await waitFor(() => expect(result.current.error).toBe('odd'));
  });

  test('the session left while it reads: what comes is dropped', async () => {
    api.readSessionEnd.mockResolvedValueOnce({ entries: [entry('now')], cursor: 10, earlier: 4, before: 50 }).mockResolvedValue({ entries: [entry('other')], cursor: 1 });
    const { result, rerender } = renderHook(({ id }: { id: string }) => useChatTranscript(id), { initialProps: { id: 's1' } });
    await waitFor(() => expect(result.current.loadEarlier).toBeDefined());
    const pending = deferred<unknown>();
    api.readSessionBefore.mockReturnValue(pending.promise);
    act(() => result.current.loadEarlier?.(2));
    rerender({ id: 's2' });
    await waitFor(() => expect(texts(result.current.items)).toEqual(['other']));
    await settle(() => pending.resolve({ entries: [entry('stale')], earlier: 0 }));
    expect(texts(result.current.items)).toEqual(['other']);
    const failing = deferred<unknown>();
    api.readSessionEnd.mockResolvedValue({ entries: [entry('s3')], cursor: 1, earlier: 2, before: 9 });
    rerender({ id: 's3' });
    await waitFor(() => expect(result.current.loadEarlier).toBeDefined());
    api.readSessionBefore.mockReturnValue(failing.promise);
    act(() => result.current.loadEarlier?.(1));
    rerender({ id: 's4' });
    await settle(() => failing.reject(new Error('too late')));
    expect(result.current.error).not.toBe('too late');
  });

  test('the transcript read again from its start while earlier ones are read: they are dropped', async () => {
    const { result } = await start();
    const pending = deferred<unknown>();
    api.readSessionBefore.mockReturnValue(pending.promise);
    act(() => result.current.loadEarlier?.(2));
    api.readSessionEntries.mockResolvedValue({ reset: true, entries: [entry('fresh')], cursor: 2 });
    emit('projects', 'sessions');
    await waitFor(() => expect(texts(result.current.items)).toEqual(['fresh']));
    await settle(() => pending.resolve({ entries: [entry('stale')], earlier: 1, before: 3 }));
    expect(texts(result.current.items)).toEqual(['fresh']);
    expect(result.current.earlier).toBe(0);
  });
});

describe('lastUserTime', () => {
  const user = (id: string, time?: string): ChatItem => ({ kind: 'user', id, text: id, ...(time ? { time } : {}) });

  test('the time of the last message the user wrote', () => {
    expect(lastUserTime([user('a', '2026-12-07T10:00:00Z'), user('b', '2026-12-07T11:00:00Z'), { kind: 'assistant', id: 'c', text: 'x', time: '2026-12-07T12:00:00Z' }])).toBe(Date.parse('2026-12-07T11:00:00Z'));
  });

  test('none without a time, or with one that is not a date, or no messages', () => {
    expect(lastUserTime([])).toBeUndefined();
    expect(lastUserTime([user('a')])).toBeUndefined();
    expect(lastUserTime([user('a', 'yesterday')])).toBeUndefined();
  });
});
