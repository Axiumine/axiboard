// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The terminal manager's memory: the plain-text tail of each terminal kept for the next start, the raw terminals reopened after the
// app exits, the ids that change under a terminal, and the write buffer that coalesces output.
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { installTerminalWorld, removeTerminalWorld } from '../../../testing/terminal-world';
import { resetNeighbours } from '../../../testing/terminal-neighbours';
import { need } from '../../../testing/need-value';

vi.mock('../views/grid/grid-view', async () => (await import('../../../testing/terminal-neighbours')).gridView());
vi.mock('../app/shell/core', async () => (await import('../../../testing/terminal-neighbours')).core());
vi.mock('../app/shell/activity', async () => (await import('../../../testing/terminal-neighbours')).activity());
vi.mock('../views/plans/controller', async () => (await import('../../../testing/terminal-neighbours')).plans());
vi.mock('../app/shell/open-session', async () => (await import('../../../testing/terminal-neighbours')).openSession());
vi.mock('../app/shell/running', async () => (await import('../../../testing/terminal-neighbours')).running());
vi.mock('../views/genui/open', async () => (await import('../../../testing/terminal-neighbours')).genui());
vi.mock('../views/files/file-panel', async () => (await import('../../../testing/terminal-neighbours')).filePanel());
vi.mock('../views/session-window/session-window', async () => (await import('../../../testing/terminal-neighbours')).sessionWindow());
vi.mock('../views/task-runner/task-runner', async () => (await import('../../../testing/terminal-neighbours')).taskRunner());
vi.mock('../views/tiles/tile-view', async () => (await import('../../../testing/terminal-neighbours')).tiles());
vi.mock('../views/project-page/routing', async () => (await import('../../../testing/terminal-neighbours')).routing());
vi.mock('../app/nav/note-screen', async () => (await import('../../../testing/terminal-neighbours')).navBack());
vi.mock('../views/commands/CommandPalette', async () => (await import('../../../testing/terminal-neighbours')).palette());
vi.mock('../views/prompt-improver/PromptImproverMain', async () => (await import('../../../testing/terminal-neighbours')).improver());
vi.mock('../views/projects/helpers-island', async () => (await import('../../../testing/terminal-neighbours')).helpers());

import { app, openSessions } from '../app/shell/state';
import {
  PERSISTED_TERMINALS_KEY,
  TERMINAL_HISTORY_KEY,
  flushTerminalBuffer,
  forgetPersistedTerminalSession,
  forgetTerminalHistory,
  parsePersistedTerminalSessions,
  persistTerminalSession,
  persistedTerminalRecord,
  persistedTerminalSessions,
  rekeyTerminalHistory,
  restoredTerminalHistoryAnsi,
  scheduleFlush,
  terminalBufferText,
  terminalWriteBuffers,
  wasIntentionalExit,
} from './terminal-manager';
import type { TerminalEntry, TerminalWriteBuffer } from './terminal-manager';
import { UNPARSED_LIMIT } from './write-buffer';
import type { IBuffer, IBufferLine, IBufferNamespace, Terminal } from '@xterm/xterm';
import { partly, unchecked } from '../../../testing/stand-in';

beforeEach(() => {
  vi.useFakeTimers();
  installTerminalWorld();
  resetNeighbours();
  localStorage.clear();
  terminalWriteBuffers.clear();
  openSessions.clear();
});
afterEach(() => {
  vi.useRealTimers();
  removeTerminalWorld();
  vi.restoreAllMocks();
  openSessions.clear();
});

/** A buffer of the given rows; `wrapped` marks the rows that continue the one before. */
const bufferOf = (rows: string[], wrapped: number[] = []) => ({
  length: rows.length,
  getLine: (y: number) => {
    const row = rows.at(y);
    return row === undefined ? undefined : { translateToString: () => row, isWrapped: wrapped.includes(y) };
  },
});

const history = (): Record<string, { text: string; savedAt: number }> => unchecked(JSON.parse(localStorage.getItem(TERMINAL_HISTORY_KEY) ?? '{}'));

describe('terminalBufferText', () => {
  test('is empty for no buffer or one that is not a buffer', () => {
    expect(terminalBufferText(null)).toBe('');
    expect(terminalBufferText(undefined)).toBe('');
    expect(terminalBufferText({ length: Number.NaN, getLine: () => undefined })).toBe('');
    expect(terminalBufferText(unchecked({ length: 3 }))).toBe('');
  });

  test('joins wrapped rows, drops the empty rows at both ends and rows with no text method', () => {
    const buffer = { length: 6, getLine: (y: number) => [undefined, { translateToString: () => '   ' }, { translateToString: () => 'first ' }, { translateToString: () => 'part', isWrapped: true }, { nope: true }, { translateToString: () => '' }][y] };
    expect(terminalBufferText(unchecked(buffer))).toBe('first part');
  });

  test('a wrapped row with nothing before it starts its own line', () => {
    expect(terminalBufferText(bufferOf(['alone', 'two'], [0]))).toBe('alone\ntwo');
  });

  test('keeps the last rows only, and the last characters from the start of a line', () => {
    expect(terminalBufferText(bufferOf(['a', 'b', 'c', 'd']), 2)).toBe('c\nd');
    expect(terminalBufferText(bufferOf(['x']), 0)).toBe('x');
    expect(terminalBufferText(bufferOf(['aaaa', 'bbbb', 'cccc']), 10, 7)).toBe('cccc');
    expect(terminalBufferText(bufferOf(['one-long-line']), 10, 4)).toBe('line');
  });
});

describe('restoredTerminalHistoryAnsi', () => {
  test('is grey text followed by a reset and a note, with no escape from the text itself', () => {
    expect(restoredTerminalHistoryAnsi('')).toBe('');
    expect(restoredTerminalHistoryAnsi(null)).toBe('');
    const out = restoredTerminalHistoryAnsi('a\x1b[31mred\nb\r\nc');
    expect(out.startsWith('\x1b[90ma[31mred\r\nb\r\nc\x1b[0m')).toBe(true);
    expect(out).toContain('restored terminal history');
    expect(restoredTerminalHistoryAnsi(42)).toContain('42');
  });
});

/** A terminal entry with a buffer, as the manager keeps it in openSessions. */
function entryWith(sessionId: string, rows: string[], extra: Partial<TerminalEntry['session']> = {}) {
  const writes: string[] = [];
  const scrolls: unknown[][] = [];
  const { length, getLine } = bufferOf(rows);
  const active = partly<IBuffer>({
    length,
    getLine: (y: number) => {
      const line = getLine(y);
      return line && partly<IBufferLine>(line);
    },
    viewportY: 0,
    baseY: 0,
  });
  const terminal = partly<Terminal>({
    buffer: partly<IBufferNamespace>({ active }),
    write: (data: string | Uint8Array, callback?: () => void) => {
      writes.push(String(data));
      callback?.();
    },
    scrollToBottom: () => scrolls.push(['bottom']),
    scrollLines: (n: number) => scrolls.push(['lines', n]),
  });
  const entry = partly<TerminalEntry>({ session: { sessionId, ...extra }, terminal, element: document.createElement('div'), closed: false });
  openSessions.set(sessionId, entry);
  return { entry, writes, scrolls };
}

describe('the saved tail of a terminal', () => {
  test('is saved a moment after output is written, once for a burst, and an empty terminal saves nothing', () => {
    const { entry } = entryWith('s1', ['hello']);
    terminalWriteBuffers.set('s1', { chunks: ['a', 'b'], syncDepth: 0, rafId: 0, timerId: 0 });
    flushTerminalBuffer('s1');
    terminalWriteBuffers.set('s1', { chunks: ['c'], syncDepth: 0, rafId: 0, timerId: 0 });
    flushTerminalBuffer('s1');
    expect(history()).toEqual({});
    vi.advanceTimersByTime(1200);
    expect(Object.keys(history())).toEqual(['s1']);
    expect(need(history().s1, 'saved tail').text).toBe('hello');
    expect(entry.historySaveTimer).toBeNull();
    const empty = entryWith('s2', ['', '  ']);
    terminalWriteBuffers.set('s2', { chunks: ['x'], syncDepth: 0, rafId: 0, timerId: 0 });
    flushTerminalBuffer('s2');
    vi.advanceTimersByTime(1200);
    expect(history().s2).toBeUndefined();
    expect(empty.entry.historySaveTimer).toBeNull();
  });

  test('an archived session keeps no tail, and neither does one forgotten', () => {
    localStorage.setItem(TERMINAL_HISTORY_KEY, JSON.stringify({ s3: { text: 'old', savedAt: 1 }, s4: { text: 'keep', savedAt: 1 } }));
    const archived = entryWith('s3', ['text'], { archived: 1 });
    terminalWriteBuffers.set('s3', { chunks: ['x'], syncDepth: 0, rafId: 0, timerId: 0 });
    flushTerminalBuffer('s3');
    expect(history().s3).toBeUndefined();
    expect(archived.entry.historySaveTimer).toBeFalsy();
    forgetTerminalHistory('s4');
    forgetTerminalHistory('s4');
    forgetTerminalHistory(null);
    forgetTerminalHistory('');
    forgetTerminalHistory('never-seen');
    expect(history()).toEqual({});
  });

  test('a session archived while its save waits has its tail forgotten when the save runs', () => {
    localStorage.setItem(TERMINAL_HISTORY_KEY, JSON.stringify({ s7: { text: 'old', savedAt: 1 } }));
    const { entry } = entryWith('s7', ['text']);
    terminalWriteBuffers.set('s7', { chunks: ['x'], syncDepth: 0, rafId: 0, timerId: 0 });
    flushTerminalBuffer('s7');
    entry.session.archived = 1;
    vi.advanceTimersByTime(1200);
    expect(history()).toEqual({});
  });

  test('forgetting a session cancels its delayed save', () => {
    const { entry } = entryWith('s5', ['text']);
    terminalWriteBuffers.set('s5', { chunks: ['x'], syncDepth: 0, rafId: 0, timerId: 0 });
    flushTerminalBuffer('s5');
    expect(entry.historySaveTimer).toBeTruthy();
    forgetTerminalHistory('s5');
    expect(entry.historySaveTimer).toBeNull();
    vi.advanceTimersByTime(5000);
    expect(history()).toEqual({});
  });

  test('keeps the twenty most recent sessions', () => {
    const many: Record<string, { text: string; savedAt: number }> = {};
    for (let i = 0; i < 25; i++) many[`old${i}`] = { text: 't', savedAt: i + 1 };
    many.odd = { text: 't', savedAt: unchecked(undefined) };
    many.nothing = unchecked(null);
    localStorage.setItem(TERMINAL_HISTORY_KEY, JSON.stringify(many));
    entryWith('fresh', ['new']);
    terminalWriteBuffers.set('fresh', { chunks: ['x'], syncDepth: 0, rafId: 0, timerId: 0 });
    flushTerminalBuffer('fresh');
    vi.advanceTimersByTime(1200);
    const kept = Object.keys(history());
    expect(kept).toHaveLength(20);
    expect(kept).toContain('fresh');
    expect(kept).not.toContain('old0');
    expect(kept).not.toContain('odd');
    expect(kept).not.toContain('nothing');
  });

  test('a storage that holds nonsense is an empty one, and one that cannot be written is left alone', () => {
    localStorage.setItem(TERMINAL_HISTORY_KEY, '[1,2]');
    forgetTerminalHistory('x');
    localStorage.setItem(TERMINAL_HISTORY_KEY, 'not json');
    forgetTerminalHistory('x');
    localStorage.setItem(TERMINAL_HISTORY_KEY, JSON.stringify({ s6: { text: 't', savedAt: 1 } }));
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('full');
    });
    expect(() => forgetTerminalHistory('s6')).not.toThrow();
  });
});

describe('rekeyTerminalHistory', () => {
  const seed = (store: Record<string, { text: string; savedAt: number }>) => localStorage.setItem(TERMINAL_HISTORY_KEY, JSON.stringify(store));

  test('moves a tail to the real id, and the newer of two wins', () => {
    seed({ temp: { text: 'moved', savedAt: 5 } });
    rekeyTerminalHistory('temp', 'real');
    expect(history()).toEqual({ real: { text: 'moved', savedAt: 5 } });
    seed({ temp: { text: 'newer', savedAt: 9 }, real: { text: 'older', savedAt: 3 } });
    rekeyTerminalHistory('temp', 'real');
    expect(history()).toEqual({ real: { text: 'newer', savedAt: 9 } });
    seed({ temp: { text: 'older', savedAt: 1 }, real: { text: 'newer', savedAt: 3 } });
    rekeyTerminalHistory('temp', 'real');
    expect(history()).toEqual({ real: { text: 'newer', savedAt: 3 } });
    seed({ temp: unchecked({ text: 'no time' }), real: unchecked({ text: 'also none' }) });
    rekeyTerminalHistory('temp', 'real');
    expect(need(history().real, 'saved tail').text).toBe('also none');
  });

  test('does nothing for no ids, the same id, or an id with nothing saved', () => {
    seed({ a: { text: 't', savedAt: 1 } });
    for (const [from, to] of [
      [null, 'b'],
      ['a', null],
      ['a', 'a'],
      ['zzz', 'b'],
      ['', 'b'],
    ] as const)
      rekeyTerminalHistory(from, to);
    expect(history()).toEqual({ a: { text: 't', savedAt: 1 } });
  });
});

describe('the raw terminals reopened after the app exits', () => {
  const raw = { sessionId: 't1', type: 'terminal', projectPath: '/work/demo', projectId: 'p1', trackId: 'k1', formerTrackName: 'Old', modified: '2026-01-01T00:00:00Z', created: '2025-12-01T00:00:00Z' };

  test('a record keeps what reopening needs, and only for a raw terminal with a folder', () => {
    expect(persistedTerminalRecord(raw)).toMatchObject({ sessionId: 't1', type: 'terminal', projectPath: '/work/demo', projectId: 'p1', trackId: 'k1', formerTrackName: 'Old', created: '2025-12-01T00:00:00Z', archived: 0, starred: 0 });
    for (const bad of [null, undefined, { ...raw, type: 'claude' }, { ...raw, sessionId: '' }, { ...raw, projectPath: '' }]) expect(persistedTerminalRecord(bad)).toBeNull();
    const bare = persistedTerminalRecord({ sessionId: 't2', type: 'terminal', projectPath: '/w' });
    expect(bare).toMatchObject({ projectId: null, trackId: null, formerTrackName: null });
    expect(Date.parse(String(bare?.modified))).not.toBeNaN();
    expect(bare?.created).toBe(bare?.modified);
    expect(persistedTerminalRecord({ sessionId: 't3', type: 'terminal', projectPath: '/w', modified: '2026-02-02T00:00:00Z' })?.created).toBe('2026-02-02T00:00:00Z');
  });

  test('parses a saved list, dropping what is not a terminal and the repeats', () => {
    expect(parsePersistedTerminalSessions(null)).toEqual([]);
    expect(parsePersistedTerminalSessions(undefined)).toEqual([]);
    expect(parsePersistedTerminalSessions('not json')).toEqual([]);
    expect(parsePersistedTerminalSessions('{"a":1}')).toEqual([]);
    const list = parsePersistedTerminalSessions(JSON.stringify([raw, raw, { ...raw, sessionId: 't2' }, { type: 'claude' }, null]));
    expect(list.map((session) => session.sessionId)).toEqual(['t1', 't2']);
  });

  test('is saved, replaced by id, and forgotten', () => {
    persistTerminalSession(raw);
    persistTerminalSession({ ...raw, projectPath: '/work/other' });
    persistTerminalSession({ ...raw, sessionId: 't2' });
    persistTerminalSession(null);
    persistTerminalSession({ type: 'claude' });
    expect(persistedTerminalSessions().map((s) => [s.sessionId, s.projectPath])).toEqual([
      ['t1', '/work/other'],
      ['t2', '/work/demo'],
    ]);
    forgetPersistedTerminalSession(null);
    forgetPersistedTerminalSession('nothing');
    expect(persistedTerminalSessions()).toHaveLength(2);
    forgetPersistedTerminalSession('t1');
    expect(persistedTerminalSessions().map((s) => s.sessionId)).toEqual(['t2']);
  });

  test('a storage that throws is an empty list, and one that cannot be written loses nothing else', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('denied');
    });
    expect(persistedTerminalSessions()).toEqual([]);
    vi.restoreAllMocks();
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('full');
    });
    expect(() => persistTerminalSession(raw)).not.toThrow();
    expect(localStorage.getItem(PERSISTED_TERMINALS_KEY)).toBeNull();
  });
});

describe('wasIntentionalExit', () => {
  test("a stop by the user, or a clean exit with no signal, is the user's", () => {
    expect(wasIntentionalExit({ userStopped: true, exitCode: 9, signal: 'SIGKILL' })).toBe(true);
    expect(wasIntentionalExit({ exitCode: 0 })).toBe(true);
    expect(wasIntentionalExit({ exitCode: 0, signal: 'SIGSEGV' })).toBe(false);
    expect(wasIntentionalExit({ exitCode: 1 })).toBe(false);
    expect(wasIntentionalExit({})).toBe(false);
  });
});

describe('the write buffer', () => {
  const buffered = (id: string, chunks: string[], extra: Partial<TerminalWriteBuffer> = {}): TerminalWriteBuffer => {
    const buf = { chunks, syncDepth: 0, rafId: 0, timerId: 0, ...extra };
    terminalWriteBuffers.set(id, buf);
    return buf;
  };

  test('a session with nothing buffered, or no terminal, is left alone', () => {
    expect(() => flushTerminalBuffer('none')).not.toThrow();
    buffered('ghost', ['x']);
    flushTerminalBuffer('ghost');
    expect(terminalWriteBuffers.has('ghost')).toBe(false);
  });

  test('writes the chunks together, and follows the output to the bottom in the session in front', () => {
    const front = entryWith('s1', ['x']);
    app.activeSessionId = 's1';
    buffered('s1', ['a', 'b', 'c']);
    flushTerminalBuffer('s1');
    expect(front.writes).toEqual(['abc']);
    expect(front.scrolls).toEqual([['bottom']]);
    expect(terminalWriteBuffers.has('s1')).toBe(false);
  });

  test('keeps the place of a reader who scrolled up, and does not touch a session behind', () => {
    const reader = entryWith('s2', ['x']);
    Object.assign(reader.entry.terminal.buffer.active, { baseY: 50, viewportY: 10 });
    app.activeSessionId = 's2';
    buffered('s2', ['out']);
    flushTerminalBuffer('s2');
    expect(reader.scrolls).toEqual([['lines', 0]]);
    const behind = entryWith('s3', ['x']);
    app.activeSessionId = 's2';
    buffered('s3', ['out']);
    flushTerminalBuffer('s3');
    expect(behind.scrolls).toEqual([]);
    expect(behind.writes).toEqual(['out']);
  });

  test('writes through the limit of what xterm may hold unparsed: what does not fit waits, and goes out in order when the parser has room, the newest never dropped', () => {
    const held: (() => void)[] = [];
    const slow = entryWith('s6', ['x']);
    slow.entry.terminal.write = (data: string | Uint8Array, callback?: () => void) => {
      slow.writes.push(String(data));
      if (callback) held.push(callback);
    };
    app.activeSessionId = 'other';
    buffered('s6', ['a'.repeat(UNPARSED_LIMIT)]);
    flushTerminalBuffer('s6');
    buffered('s6', ['b\n', 'newest']);
    flushTerminalBuffer('s6');
    expect(slow.writes.map((text) => text.length)).toEqual([UNPARSED_LIMIT]);
    held.splice(0).forEach((callback) => callback());
    expect(slow.writes.at(-1)).toBe('b\nnewest');
    buffered('s6', ['fresh']);
    flushTerminalBuffer('s6');
    expect(slow.writes.at(-1)).toBe('fresh');
  });

  test('scheduleFlush flushes in the next frame, and a second call replaces the first', () => {
    const frames = new Map<number, FrameRequestCallback>();
    let next = 0;
    vi.stubGlobal('requestAnimationFrame', (fn: FrameRequestCallback) => {
      frames.set(++next, fn);
      return next;
    });
    vi.stubGlobal('cancelAnimationFrame', (id: number) => {
      frames.delete(id);
    });
    const target = entryWith('s4', ['x']);
    app.activeSessionId = 'other';
    const buf = buffered('s4', ['late']);
    scheduleFlush('s4', buf);
    scheduleFlush('s4', buf);
    expect(frames.size).toBe(1);
    [...frames.values()].forEach((fn) => fn(0));
    expect(target.writes).toEqual(['late']);
  });
});
