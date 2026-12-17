// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// How output is written to a terminal in a window that may draw no frames (write-buffer.ts): the frame and the timer that
// follows it, and a write that follows xterm's own callbacks and stays under the limit of what waits to be parsed.
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { FLUSH_FALLBACK_MS, LEFT_OUT_NOTICE, UNPARSED_LIMIT, armFlush, writeWithinBudget } from './write-buffer';

/** A terminal whose parser takes what it is given only when the test says so. */
function slowTerminal() {
  const written: string[] = [];
  const pending: (() => void)[] = [];
  return {
    written,
    parse: () => { for (const callback of pending.splice(0)) callback(); },
    write: (data: string | Uint8Array, callback?: () => void) => {
      written.push(String(data));
      if (callback) pending.push(callback);
    },
  };
}

describe('armFlush', () => {
  const frames = new Map<number, FrameRequestCallback>();
  let next = 0;

  beforeEach(() => {
    vi.useFakeTimers();
    frames.clear();
    vi.stubGlobal('requestAnimationFrame', (fn: FrameRequestCallback) => { frames.set(++next, fn); return next; });
    vi.stubGlobal('cancelAnimationFrame', (id: number) => { frames.delete(id); });
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  test('flushes on the next frame, a second call asks for the frame again, and the timer is made once', () => {
    const flush = vi.fn();
    const buf = { rafId: 0, timerId: 0 as ReturnType<typeof setTimeout> | number };
    armFlush(buf, flush);
    const timer = buf.timerId;
    armFlush(buf, flush);
    expect(frames.size).toBe(1);
    expect(buf.timerId).toBe(timer);
    expect(vi.getTimerCount()).toBe(1);
    [...frames.values()].forEach(frame => frame(0));
    expect(flush).toHaveBeenCalledTimes(1);
  });

  test('a window that draws no frame is flushed by the timer', () => {
    const flush = vi.fn();
    armFlush({ rafId: 0, timerId: 0 }, flush);
    vi.advanceTimersByTime(FLUSH_FALLBACK_MS - 1);
    expect(flush).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(flush).toHaveBeenCalledTimes(1);
  });
});

describe('writeWithinBudget', () => {
  test('writes what fits, whole, and tells when the parser has taken it', () => {
    const terminal = slowTerminal();
    const done = vi.fn();
    writeWithinBudget(terminal, 'hello', done);
    expect(terminal.written).toEqual(['hello']);
    expect(done).not.toHaveBeenCalled();
    terminal.parse();
    expect(done).toHaveBeenCalledTimes(1);
  });

  test('what the parser still holds counts against the limit: the newest part that fits is written, from the start of a line, after a notice that output was left out', () => {
    const terminal = slowTerminal();
    writeWithinBudget(terminal, 'x'.repeat(UNPARSED_LIMIT - 12), vi.fn());
    const done = vi.fn();
    writeWithinBudget(terminal, 'old old old\nnewer\nnewest!', done);
    expect(terminal.written.at(-1)).toBe(`${LEFT_OUT_NOTICE}newest!`);
    terminal.parse();
    expect(done).toHaveBeenCalledTimes(1);
  });

  test('says it once while the parser has not caught up, and again in a later time of trouble', () => {
    const terminal = slowTerminal();
    writeWithinBudget(terminal, 'x'.repeat(UNPARSED_LIMIT), vi.fn());
    writeWithinBudget(terminal, 'one', vi.fn());
    writeWithinBudget(terminal, 'two', vi.fn());
    expect(terminal.written.slice(1)).toEqual([LEFT_OUT_NOTICE, '']);
    terminal.parse();
    writeWithinBudget(terminal, 'x'.repeat(UNPARSED_LIMIT + 1), vi.fn());
    writeWithinBudget(terminal, 'three', vi.fn());
    expect(terminal.written.slice(3).map(text => text.startsWith(LEFT_OUT_NOTICE))).toEqual([true, false]);
  });

  test('a text with no line near the cut is cut there, not inside a surrogate pair', () => {
    const terminal = slowTerminal();
    writeWithinBudget(terminal, 'x'.repeat(UNPARSED_LIMIT - 1), vi.fn());
    writeWithinBudget(terminal, 'abc😀', vi.fn());
    expect(terminal.written.at(-1)).toBe(LEFT_OUT_NOTICE);
    terminal.parse();
    writeWithinBudget(terminal, 'x'.repeat(UNPARSED_LIMIT - 3), vi.fn());
    writeWithinBudget(terminal, 'a\n'.repeat(5000), vi.fn());
    expect(terminal.written.at(-1)?.slice(LEFT_OUT_NOTICE.length)).toBe('a\n');
  });

  test('a cut with a line far away keeps the text from the cut', () => {
    const terminal = slowTerminal();
    writeWithinBudget(terminal, 'x'.repeat(UNPARSED_LIMIT - 5000), vi.fn());
    writeWithinBudget(terminal, `${'a'.repeat(10_000)}\nend`, vi.fn());
    const text = terminal.written.at(-1) ?? '';
    expect(text).toHaveLength(LEFT_OUT_NOTICE.length + 5000);
    expect(text.endsWith('a\nend')).toBe(true);
  });
});
