// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// How output waiting for a terminal is written, in a window that may draw no frames.
//
// The output of a session waits in a buffer (terminal-manager's terminalWriteBuffers) and is written on the next
// frame. A window that is minimized or covered draws none, so the buffer grew without end and one giant write
// froze the window when it came back; and xterm throws, and loses the data, when about 50 million characters wait
// in it unparsed. So the buffer is also written at once from the event that makes it big (terminal-output.ts), a timer
// is a second chance when no frame comes, and what is written follows xterm's own callbacks: it never lets more
// than a limit wait to be parsed. Output that does not fit waits in a tail of its own and is written, in order, when
// xterm's callbacks say there is room; when even that tail is full, its oldest end is left out (the newest output is
// what a person is looking at: the prompt after a big output, the last frame of a program that draws the screen) and
// the terminal says so.
import type { Terminal } from '@xterm/xterm';

/** Written at once from the event when this many characters wait: the window has had time for a frame, and gave none. */
export const FLUSH_CHARS = 256 * 1024;
/** The same inside a synchronized update, which a terminal program draws as one frame: a larger one, so that a frame is not cut. */
export const SYNC_FLUSH_CHARS = 1024 * 1024;
/** The second chance, in ms, for a buffer whose frame does not come. */
export const FLUSH_FALLBACK_MS = 100;
/** The most characters xterm may hold unparsed from one terminal (it throws at about 50 million). */
export const UNPARSED_LIMIT = 16 * 1024 * 1024;
/** The most characters that wait, beside what xterm holds, for it to have room; the oldest of them go beyond this. */
export const HOLD_LIMIT = 4 * 1024 * 1024;
/** What ends a sequence a cut left open (CAN), a synchronized update (a program that drew it may never end it) and the colours of the text before. */
export const PARSER_RESET = '\x18\x1b[?2026l\x1b[0m';
/** What the terminal shows where output was left out. */
export const LEFT_OUT_NOTICE = '\r\n\x1b[33m── output was left out ──\x1b[0m\r\n';

/** A line or an escape that starts within this many characters of the cut is where the kept output begins. */
const BOUNDARY_WINDOW = 4096;

/** A session's output waiting to be written (terminal-output.ts fills it). */
export interface TerminalWriteBuffer {
  chunks: string[];
  syncDepth: number;
  rafId: number;
  timerId: ReturnType<typeof setTimeout> | number;
  size?: number;
}

/** The output waiting for each session, by its id. */
export const terminalWriteBuffers = new Map<string, TerminalWriteBuffer>();

/** What a flush needs of a buffer: its frame, its timer, and nothing of its text. */
interface Arming {
  rafId: number;
  timerId: ReturnType<typeof setTimeout> | number;
}

/** What is written to: xterm's terminal as far as write goes. */
type Writable = Pick<Terminal, 'write'>;

/**
 * What is known of a terminal: the characters written to it that its parser has not taken yet; the output that waits
 * for room, in order, with what to call when it is parsed; whether the oldest of it was left out; and whether the
 * terminal was told so since the parser last caught up.
 */
interface Backlog {
  unparsed: number;
  parts: string[];
  size: number;
  dones: (() => void)[];
  cut: boolean;
  told: boolean;
}

// Per terminal, so a re-keyed session carries its backlog along.
const backlogs = new WeakMap<Writable, Backlog>();

function backlogOf(terminal: Writable): Backlog {
  let backlog = backlogs.get(terminal);
  if (!backlog) {
    backlog = { unparsed: 0, parts: [], size: 0, dones: [], cut: false, told: false };
    backlogs.set(terminal, backlog);
  }
  return backlog;
}

/** Flushes on the next frame, and, as a second chance, after a short time: a window that draws no frame still gets its output. */
export function armFlush(buf: Arming, flush: () => void): void {
  cancelAnimationFrame(buf.rafId);
  buf.rafId = requestAnimationFrame(flush);
  if (!buf.timerId) buf.timerId = setTimeout(flush, FLUSH_FALLBACK_MS);
}

/** Where the output kept after a cut at `from` begins: at the line or the escape that comes first near the cut, else at the cut, never inside a surrogate pair. */
function keptFrom(data: string, from: number): number {
  const near = data.slice(from, from + BOUNDARY_WINDOW);
  const line = near.indexOf('\n');
  const escape = near.indexOf('\x1b');
  const starts = [line === -1 ? -1 : line + 1, escape].filter((at) => at !== -1);
  if (starts.length) return from + Math.min(...starts);
  // nosemgrep: ajinabraham.njsscan.dos.regex_dos.regex_dos -- one character tested against one range, with nothing repeated
  return /[\udc00-\udfff]/.test(data.charAt(from)) ? from + 1 : from;
}

/** Leaves out the oldest output that waits beyond what could be written now or held: the newest output is the one that matters. */
function dropOldest(backlog: Backlog): void {
  const excess = backlog.size - Math.max(HOLD_LIMIT, UNPARSED_LIMIT - backlog.unparsed);
  if (excess <= 0) return;
  backlog.cut = true;
  const kept: string[] = [];
  let skip = excess;
  for (const part of backlog.parts) {
    if (skip >= part.length) skip -= part.length;
    else if (skip > 0) {
      kept.push(part.slice(keptFrom(part, skip)));
      skip = 0;
    } else kept.push(part);
  }
  backlog.parts = kept;
  backlog.size = kept.reduce((total, part) => total + part.length, 0);
}

/** Writes what waits when it fits within the limit, as one write that its callback follows; a cut is announced first. */
function pump(terminal: Writable, backlog: Backlog): void {
  if (!backlog.parts.length || backlog.unparsed + backlog.size > UNPARSED_LIMIT) return;
  const dones = backlog.dones;
  let text = backlog.parts.join('');
  if (backlog.cut) {
    text = PARSER_RESET + (backlog.told ? '' : LEFT_OUT_NOTICE) + text;
    backlog.told = true;
  }
  Object.assign(backlog, { parts: [], size: 0, dones: [], cut: false });
  const size = text.length;
  backlog.unparsed += size;
  terminal.write(text, () => {
    backlog.unparsed -= size;
    if (backlog.unparsed <= 0) backlog.told = false;
    // What waits goes first, so that a done that throws leaves nothing stuck behind it.
    pump(terminal, backlog);
    for (const done of dones) done();
  });
}

/**
 * Writes `data` to the terminal, then calls `done` once xterm has parsed it. What xterm already holds unparsed counts
 * against the limit: output that does not fit waits, in order, and is written when xterm's callbacks say there is room.
 * What waits is bounded: beyond that its oldest end is left out, cut where a line or an escape begins, with what ends a
 * sequence left open before it, and a notice (said once until the parser has caught up).
 */
export function writeWithinBudget(terminal: Writable, data: string, done: () => void): void {
  const backlog = backlogOf(terminal);
  backlog.parts.push(data);
  backlog.size += data.length;
  backlog.dones.push(done);
  dropOldest(backlog);
  pump(terminal, backlog);
}
