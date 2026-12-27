// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// How output is written to a terminal in a window that may draw no frames (write-buffer.ts): the frame and the timer that
// follows it, and a write that follows xterm's own callbacks and stays under the limit of what waits to be parsed.
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { FLUSH_FALLBACK_MS, HOLD_LIMIT, LEFT_OUT_NOTICE, PARSER_RESET, UNPARSED_LIMIT, armFlush, writeWithinBudget } from './write-buffer';

/** A terminal whose parser takes what it is given only when the test says so. */
function slowTerminal() {
  const written: string[] = [];
  const pending: (() => void)[] = [];
  return {
    written,
    parse: () => {
      for (const callback of pending.splice(0)) callback();
    },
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
    vi.stubGlobal('requestAnimationFrame', (fn: FrameRequestCallback) => {
      frames.set(++next, fn);
      return next;
    });
    vi.stubGlobal('cancelAnimationFrame', (id: number) => {
      frames.delete(id);
    });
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
    [...frames.values()].forEach((frame) => frame(0));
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

  test('a big write that the parser can take is written whole, even beyond what is held', () => {
    const terminal = slowTerminal();
    writeWithinBudget(terminal, 'x'.repeat(HOLD_LIMIT + 10), vi.fn());
    expect(terminal.written.map((text) => text.length)).toEqual([HOLD_LIMIT + 10]);
  });

  test('output that does not fit waits and is written after what came before it, when the parser has room: the newest is never dropped', () => {
    const terminal = slowTerminal();
    writeWithinBudget(terminal, 'x'.repeat(UNPARSED_LIMIT), vi.fn());
    const prompt = vi.fn();
    writeWithinBudget(terminal, 'a big output\r\n', vi.fn());
    writeWithinBudget(terminal, '$ ', prompt);
    expect(terminal.written).toHaveLength(1);
    terminal.parse();
    expect(terminal.written.slice(1)).toEqual(['a big output\r\n$ ']);
    expect(prompt).not.toHaveBeenCalled();
    terminal.parse();
    expect(prompt).toHaveBeenCalledTimes(1);
  });

  test('the done of every write that waited is called once its text is parsed, in order', () => {
    const terminal = slowTerminal();
    const calls: string[] = [];
    writeWithinBudget(terminal, 'x'.repeat(UNPARSED_LIMIT), () => calls.push('first'));
    writeWithinBudget(terminal, 'a', () => calls.push('second'));
    writeWithinBudget(terminal, 'b', () => calls.push('third'));
    terminal.parse();
    expect(calls).toEqual(['first']);
    terminal.parse();
    expect(calls).toEqual(['first', 'second', 'third']);
  });

  test('a write waits while the parser holds too much, and goes out in the first callback that leaves room for it', () => {
    const terminal = slowTerminal();
    writeWithinBudget(terminal, 'x'.repeat(UNPARSED_LIMIT - 10), vi.fn());
    writeWithinBudget(terminal, 'y'.repeat(100), vi.fn());
    expect(terminal.written).toHaveLength(1);
    terminal.parse();
    expect(terminal.written.at(-1)).toBe('y'.repeat(100));
  });

  test('when what waits is more than the tail can hold, its oldest end is left out: the newest is kept, from a line, after what resets the parser and a notice', () => {
    const terminal = slowTerminal();
    writeWithinBudget(terminal, 'x'.repeat(UNPARSED_LIMIT), vi.fn());
    writeWithinBudget(terminal, 'old\n'.repeat(HOLD_LIMIT / 4), vi.fn());
    writeWithinBudget(terminal, 'newer\nnewest!', vi.fn());
    expect(terminal.written).toHaveLength(1);
    terminal.parse();
    const text = terminal.written.at(-1) ?? '';
    expect(text.startsWith(PARSER_RESET + LEFT_OUT_NOTICE + 'old\n')).toBe(true);
    expect(text.endsWith('old\nnewer\nnewest!')).toBe(true);
    expect(text.length - PARSER_RESET.length - LEFT_OUT_NOTICE.length).toBeLessThanOrEqual(HOLD_LIMIT);
    expect(text.length - PARSER_RESET.length - LEFT_OUT_NOTICE.length).toBeGreaterThan(HOLD_LIMIT - 5000);
  });

  test('a cut that falls inside an escape sequence starts the kept output at the next escape', () => {
    const terminal = slowTerminal();
    writeWithinBudget(terminal, 'x'.repeat(UNPARSED_LIMIT), vi.fn());
    const frame = '\x1b[38;5;196mred\x1b[0m';
    const tail = frame.repeat(Math.ceil(HOLD_LIMIT / frame.length) + 1);
    writeWithinBudget(terminal, tail, vi.fn());
    terminal.parse();
    const kept = (terminal.written.at(-1) ?? '').slice(PARSER_RESET.length + LEFT_OUT_NOTICE.length);
    expect(kept.startsWith('\x1b')).toBe(true);
    expect(kept.length).toBeLessThanOrEqual(HOLD_LIMIT);
    expect(tail.endsWith(kept)).toBe(true);
  });

  test('says it once while the parser has not caught up, and again in a later time of trouble', () => {
    const terminal = slowTerminal();
    writeWithinBudget(terminal, 'x'.repeat(UNPARSED_LIMIT), vi.fn());
    writeWithinBudget(terminal, 'y\n'.repeat(HOLD_LIMIT), vi.fn());
    terminal.parse();
    expect(terminal.written.at(-1)?.startsWith(PARSER_RESET + LEFT_OUT_NOTICE)).toBe(true);
    // The parser still holds the kept part: a second cut is cleared for the parser, and says nothing more.
    writeWithinBudget(terminal, 'x'.repeat(UNPARSED_LIMIT - HOLD_LIMIT), vi.fn());
    writeWithinBudget(terminal, 'z\n'.repeat(HOLD_LIMIT), vi.fn());
    terminal.parse();
    const again = terminal.written.at(-1) ?? '';
    expect(again.startsWith(PARSER_RESET + 'z\n')).toBe(true);
    terminal.parse();
    terminal.parse();
    writeWithinBudget(terminal, 'x'.repeat(UNPARSED_LIMIT), vi.fn());
    writeWithinBudget(terminal, 'w\n'.repeat(HOLD_LIMIT), vi.fn());
    terminal.parse();
    expect(terminal.written.at(-1)?.startsWith(PARSER_RESET + LEFT_OUT_NOTICE)).toBe(true);
  });

  test('a text with no line or escape near the cut is cut there', () => {
    const terminal = slowTerminal();
    writeWithinBudget(terminal, 'x'.repeat(UNPARSED_LIMIT), vi.fn());
    writeWithinBudget(terminal, 'a'.repeat(HOLD_LIMIT + 5), vi.fn());
    terminal.parse();
    expect(terminal.written.at(-1)?.slice(PARSER_RESET.length + LEFT_OUT_NOTICE.length)).toBe('a'.repeat(HOLD_LIMIT));
  });

  test('a cut never falls inside a surrogate pair', () => {
    const terminal = slowTerminal();
    writeWithinBudget(terminal, 'x'.repeat(UNPARSED_LIMIT), vi.fn());
    writeWithinBudget(terminal, `${'a'.repeat(HOLD_LIMIT)}😀${'b'.repeat(HOLD_LIMIT - 1)}`, vi.fn());
    terminal.parse();
    expect(terminal.written.at(-1)?.slice(PARSER_RESET.length + LEFT_OUT_NOTICE.length)).toBe('b'.repeat(HOLD_LIMIT - 1));
  });

  test('whole writes that wait are dropped from the old end before the first one that is left is cut', () => {
    const terminal = slowTerminal();
    writeWithinBudget(terminal, 'x'.repeat(UNPARSED_LIMIT), vi.fn());
    writeWithinBudget(terminal, 'first\n', vi.fn());
    writeWithinBudget(terminal, 'b'.repeat(HOLD_LIMIT - 10), vi.fn());
    writeWithinBudget(terminal, 'second\nthird\n', vi.fn());
    terminal.parse();
    const kept = (terminal.written.at(-1) ?? '').slice(PARSER_RESET.length + LEFT_OUT_NOTICE.length);
    expect(kept).not.toContain('first');
    expect(kept.endsWith('second\nthird\n')).toBe(true);
  });

  test('a cut that ends at the end of the first part that is left keeps the parts after it', () => {
    const terminal = slowTerminal();
    writeWithinBudget(terminal, 'x'.repeat(UNPARSED_LIMIT), vi.fn());
    writeWithinBudget(terminal, `${'b'.repeat(100)}\n`, vi.fn());
    writeWithinBudget(terminal, 'n'.repeat(HOLD_LIMIT - 51), vi.fn());
    terminal.parse();
    const kept = (terminal.written.at(-1) ?? '').slice(PARSER_RESET.length + LEFT_OUT_NOTICE.length);
    expect(kept).toBe('n'.repeat(HOLD_LIMIT - 51));
  });
});
