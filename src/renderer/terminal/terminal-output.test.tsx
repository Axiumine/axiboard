// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The output of a session on its way to its terminal (terminal-output.ts): a chunk into the session's buffer, written on the next
// frame, on a timer, or at once when the buffer is big; held for the end of a synchronized update; and moved to the new id when
// the session gets one. terminal-manager (which writes) is a stand-in with the real buffers' shape; the state is the shell's own.
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  buffers: new Map<string, { chunks: string[]; syncDepth: number; rafId: number; timerId: number | ReturnType<typeof setTimeout>; size?: number }>(),
  flushTerminalBuffer: vi.fn(),
  scheduleFlush: vi.fn(),
}));

vi.mock('./terminal-manager', () => ({
  ESC_SYNC_START: '<sync-start>',
  ESC_SYNC_END: '<sync-end>',
  SYNC_BUFFER_TIMEOUT: 100,
  flushTerminalBuffer: mocks.flushTerminalBuffer,
  scheduleFlush: mocks.scheduleFlush,
  terminalWriteBuffers: mocks.buffers,
}));

import { openSessions } from '../app/shell/state';
import { moveTerminalOutput, receiveTerminalOutput } from './terminal-output';
import { FLUSH_CHARS, SYNC_FLUSH_CHARS } from './write-buffer';
import { partly } from '../../../testing/stand-in';
import type { TerminalEntry } from './terminal-manager';

const open = (id: string) => openSessions.set(id, partly<TerminalEntry>({ session: { sessionId: id } }));

beforeEach(() => {
  vi.useFakeTimers();
  mocks.buffers.clear();
  mocks.flushTerminalBuffer.mockClear();
  mocks.scheduleFlush.mockClear();
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  openSessions.clear();
});

describe('a chunk of output', () => {
  test('of a session that is not open is dropped; the first chunk of an open one makes its buffer, and the frame writes it', () => {
    receiveTerminalOutput('nothing', 'data');
    expect(mocks.buffers.size).toBe(0);
    open('s1');
    receiveTerminalOutput('s1', 'hello');
    const buffer = mocks.buffers.get('s1');
    expect(buffer?.chunks).toEqual(['hello']);
    expect(buffer?.size).toBe(5);
    expect(mocks.scheduleFlush).toHaveBeenCalledWith('s1', buffer);
    receiveTerminalOutput('s1', ' world');
    expect(mocks.buffers.get('s1')).toBe(buffer);
    expect(buffer?.chunks).toEqual(['hello', ' world']);
    expect(buffer?.size).toBe(11);
    expect(mocks.flushTerminalBuffer).not.toHaveBeenCalled();
  });

  test('a buffer that was made without a size counts from what comes', () => {
    open('s1');
    mocks.buffers.set('s1', { chunks: ['old'], syncDepth: 0, rafId: 0, timerId: 0 });
    receiveTerminalOutput('s1', 'new');
    expect(mocks.buffers.get('s1')?.size).toBe(3);
  });

  test('is written at once, from the event, when the waiting text is as big as a frame can hold, and not before', () => {
    open('s1');
    receiveTerminalOutput('s1', 'x'.repeat(FLUSH_CHARS - 1));
    expect(mocks.flushTerminalBuffer).not.toHaveBeenCalled();
    receiveTerminalOutput('s1', 'y');
    expect(mocks.flushTerminalBuffer).toHaveBeenCalledWith('s1');
    expect(mocks.scheduleFlush).toHaveBeenCalledTimes(1);
  });

  test('inside a synchronized update it keeps buffering, with a timer so nothing is held for ever, and is written when the update ends', () => {
    open('s1');
    receiveTerminalOutput('s1', 'a<sync-start>b');
    const buffer = mocks.buffers.get('s1');
    expect(buffer?.syncDepth).toBe(1);
    expect(mocks.scheduleFlush).not.toHaveBeenCalled();
    const timer = buffer?.timerId;
    expect(timer).toBeTruthy();
    receiveTerminalOutput('s1', 'more');
    expect(buffer?.timerId).toBe(timer);
    vi.advanceTimersByTime(100);
    expect(mocks.flushTerminalBuffer).toHaveBeenCalledWith('s1');
    receiveTerminalOutput('s1', 'end<sync-end>');
    expect(buffer?.syncDepth).toBe(0);
    expect(buffer?.timerId).toBe(0);
    expect(mocks.scheduleFlush).toHaveBeenCalledWith('s1', buffer);
    receiveTerminalOutput('s1', '<sync-end>');
    expect(buffer?.syncDepth).toBe(0);
  });

  test('a frame of a terminal program is not cut by the size of a plain flush, only by a larger one', () => {
    open('s1');
    receiveTerminalOutput('s1', `<sync-start>${'x'.repeat(FLUSH_CHARS * 2)}`);
    expect(mocks.flushTerminalBuffer).not.toHaveBeenCalled();
    receiveTerminalOutput('s1', 'y'.repeat(SYNC_FLUSH_CHARS));
    expect(mocks.flushTerminalBuffer).toHaveBeenCalledWith('s1');
  });

  test('that starts an update replaces the timer of the second chance, and the one that ends it puts the frame back', () => {
    open('s1');
    receiveTerminalOutput('s1', 'plain');
    const buffer = mocks.buffers.get('s1');
    if (!buffer) throw new Error('no buffer');
    buffer.timerId = setTimeout(() => {}, 1000);
    const second = buffer.timerId;
    receiveTerminalOutput('s1', '<sync-start>');
    expect(buffer.timerId).not.toBe(second);
    expect(buffer.timerId).toBeTruthy();
    expect(mocks.scheduleFlush).toHaveBeenCalledTimes(1);
  });
});

describe('a session that gets another id', () => {
  const frames = () => {
    const cancelled: number[] = [];
    vi.stubGlobal('cancelAnimationFrame', (id: number) => {
      cancelled.push(id);
    });
    return cancelled;
  };

  test('takes its waiting output with it: the buffer is under the new id, with a frame and a timer of its own, and the old ones are cancelled', () => {
    const cancelled = frames();
    const timer = setTimeout(() => {}, 1000);
    const buffer = { chunks: ['tail'], syncDepth: 0, rafId: 7, timerId: timer, size: 4 };
    mocks.buffers.set('temp', buffer);
    moveTerminalOutput('temp', 'real');
    expect(mocks.buffers.has('temp')).toBe(false);
    expect(mocks.buffers.get('real')).toBe(buffer);
    expect(cancelled).toEqual([7]);
    expect(buffer.timerId).toBe(0);
    expect(mocks.scheduleFlush).toHaveBeenCalledWith('real', buffer);
    expect(vi.getTimerCount()).toBe(0);
  });

  test('inside a synchronized update it waits for the end of the update under the new id, with a timer that writes it under that id', () => {
    frames();
    mocks.buffers.set('temp', { chunks: ['a'], syncDepth: 1, rafId: 0, timerId: 0, size: 1 });
    moveTerminalOutput('temp', 'real');
    expect(mocks.scheduleFlush).not.toHaveBeenCalled();
    vi.advanceTimersByTime(100);
    expect(mocks.flushTerminalBuffer).toHaveBeenCalledWith('real');
    expect(mocks.flushTerminalBuffer).not.toHaveBeenCalledWith('temp');
  });

  test('puts the output that already came under the new id after its own', () => {
    frames();
    const timer = setTimeout(() => {}, 1000);
    const early = { chunks: ['one'], syncDepth: 1, rafId: 3, timerId: 0, size: 3 };
    mocks.buffers.set('temp', early);
    mocks.buffers.set('real', { chunks: ['two'], syncDepth: 0, rafId: 4, timerId: timer });
    moveTerminalOutput('temp', 'real');
    expect(mocks.buffers.get('real')).toBe(early);
    expect(early.chunks).toEqual(['one', 'two']);
    expect(early.size).toBe(3);
    expect(early.syncDepth).toBe(1);
  });

  test('counts the size of both when they have one, and of the one that has', () => {
    frames();
    const bare = { chunks: ['one'], syncDepth: 0, rafId: 0, timerId: 0 };
    mocks.buffers.set('temp', bare);
    mocks.buffers.set('real', { chunks: ['two'], syncDepth: 0, rafId: 0, timerId: 0, size: 5 });
    moveTerminalOutput('temp', 'real');
    expect(mocks.buffers.get('real')).toMatchObject({ chunks: ['one', 'two'], size: 5 });
  });

  test('with no waiting output, or the same id, changes nothing', () => {
    moveTerminalOutput('nothing', 'real');
    mocks.buffers.set('same', { chunks: ['x'], syncDepth: 0, rafId: 0, timerId: 0 });
    moveTerminalOutput('same', 'same');
    expect(mocks.buffers.size).toBe(1);
    expect(mocks.scheduleFlush).not.toHaveBeenCalled();
  });
});
