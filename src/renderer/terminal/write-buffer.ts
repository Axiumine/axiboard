// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// How output waiting for a terminal is written, in a window that may draw no frames.
//
// The output of a session waits in a buffer (terminal-manager's terminalWriteBuffers) and is written on the next
// frame. A window that is minimized or covered draws none, so the buffer grew without end and one giant write
// froze the window when it came back; and xterm throws, and loses the data, when about 50 million characters wait
// in it unparsed. So the buffer is also written at once from the event that makes it big (terminal-output.ts), a timer
// is a second chance when no frame comes, and what is written follows xterm's own callbacks: it never lets more
// than a limit wait to be parsed, and says in the terminal when it left output out.
import type { Terminal } from '@xterm/xterm';

/** Written at once from the event when this many characters wait: the window has had time for a frame, and gave none. */
export const FLUSH_CHARS = 256 * 1024;
/** The same inside a synchronized update, which a terminal program draws as one frame: a larger one, so that a frame is not cut. */
export const SYNC_FLUSH_CHARS = 1024 * 1024;
/** The second chance, in ms, for a buffer whose frame does not come. */
export const FLUSH_FALLBACK_MS = 100;
/** The most characters xterm may hold unparsed from one terminal (it throws at about 50 million). */
export const UNPARSED_LIMIT = 16 * 1024 * 1024;
/** What the terminal shows where output was left out. CAN ends a sequence the cut left open, and the reset ends a synchronized update. */
export const LEFT_OUT_NOTICE = '\x18\x1b[?2026l\r\n\x1b[33m── output was left out ──\x1b[0m\r\n';

/** A line that starts within this many characters of the cut is where the kept output begins. */
const LINE_WINDOW = 4096;

/** What a flush needs of a buffer: its frame, its timer, and nothing of its text. */
interface Arming { rafId: number; timerId: ReturnType<typeof setTimeout> | number }

/** What is written to: xterm's terminal as far as write goes. */
type Writable = Pick<Terminal, 'write'>;

/** What is known of a terminal: the characters written to it that its parser has not taken yet, and whether it was told output was left out since. */
interface Backlog { unparsed: number; told: boolean }

// Per terminal, so a re-keyed session carries its backlog along.
const backlogs = new WeakMap<Writable, Backlog>();

function backlogOf(terminal: Writable): Backlog {
  let backlog = backlogs.get(terminal);
  if (!backlog) {
    backlog = { unparsed: 0, told: false };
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

/** The newest `size` characters of `data`, from the start of a line when one begins near the cut, and never inside a surrogate pair. */
function newest(data: string, size: number): string {
  if (size <= 0) return '';
  let from = data.length - size;
  const newline = data.indexOf('\n', from);
  if (newline !== -1 && newline - from < LINE_WINDOW) from = newline + 1;
  else if (/[\udc00-\udfff]/.test(data.charAt(from))) from++;
  return data.slice(from);
}

/**
 * Writes `data` to the terminal, then calls `done` once xterm has parsed it. What xterm already holds unparsed counts
 * against the limit: when `data` does not fit, the newest part that does is written, after a notice that output was left
 * out (said once until the parser has caught up).
 */
export function writeWithinBudget(terminal: Writable, data: string, done: () => void): void {
  const backlog = backlogOf(terminal);
  const room = UNPARSED_LIMIT - backlog.unparsed;
  let text = data;
  if (data.length > room) {
    text = newest(data, room);
    if (!backlog.told) {
      backlog.told = true;
      text = LEFT_OUT_NOTICE + text;
    }
  }
  const size = text.length;
  backlog.unparsed += size;
  terminal.write(text, () => {
    backlog.unparsed -= size;
    if (backlog.unparsed <= 0) backlog.told = false;
    done();
  });
}
