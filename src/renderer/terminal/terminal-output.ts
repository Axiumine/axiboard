// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The output of a session on its way to its terminal: each chunk main sends goes into the session's write buffer
// (terminal-manager's terminalWriteBuffers), which is written on the next frame. A buffer that has grown past a size is
// written at once from the event, so a window that draws no frame does not pile output up without end (write-buffer.ts);
// inside a synchronized update the size is larger, so that a frame of a terminal program is not cut. When a session
// gets its real id, its waiting output goes with it.
import { openSessions } from '../app/shell/state';
import { ESC_SYNC_END, ESC_SYNC_START, SYNC_BUFFER_TIMEOUT, flushTerminalBuffer, scheduleFlush, terminalWriteBuffers } from './terminal-manager';
import type { TerminalWriteBuffer } from './terminal-manager';
import { FLUSH_CHARS, SYNC_FLUSH_CHARS } from './write-buffer';

/** Holds the buffer for the end of its synchronized update; a timer writes it anyway, so nothing is held for ever. */
function holdForSync(sessionId: string, buf: TerminalWriteBuffer): void {
  cancelAnimationFrame(buf.rafId);
  clearTimeout(buf.timerId as ReturnType<typeof setTimeout>);
  buf.timerId = setTimeout(() => flushTerminalBuffer(sessionId), SYNC_BUFFER_TIMEOUT);
}

/** The session's buffer, made when its first chunk comes. */
function bufferOf(sessionId: string): TerminalWriteBuffer {
  let buf = terminalWriteBuffers.get(sessionId);
  if (!buf) {
    buf = { chunks: [], syncDepth: 0, rafId: 0, timerId: 0, size: 0 };
    terminalWriteBuffers.set(sessionId, buf);
  }
  return buf;
}

/** Decides when the buffer is written: at once when it is big, at the end of its synchronized update, or on the next frame. */
function settle(sessionId: string, buf: TerminalWriteBuffer, wasSync: boolean, size: number): void {
  const inSync = buf.syncDepth > 0;
  if (size >= (inSync ? SYNC_FLUSH_CHARS : FLUSH_CHARS)) {
    flushTerminalBuffer(sessionId);
  } else if (inSync) {
    // Inside a synchronized update: keep buffering. The timer is set once, when the update starts.
    if (!wasSync || !buf.timerId) holdForSync(sessionId, buf);
  } else {
    // Not in a sync block (or sync just ended): the frame, and the timer that comes after it.
    if (wasSync) {
      clearTimeout(buf.timerId as ReturnType<typeof setTimeout>);
      buf.timerId = 0;
    }
    scheduleFlush(sessionId, buf);
  }
}

/** One chunk of a session's output: into its buffer, and written on the next frame, a timer, or at once when it is big. */
export function receiveTerminalOutput(sessionId: string, data: string): void {
  if (!openSessions.has(sessionId)) return;
  const buf = bufferOf(sessionId);
  const wasSync = buf.syncDepth > 0;
  buf.chunks.push(data);
  const size = (buf.size ?? 0) + data.length;
  buf.size = size;
  // Track sync start/end nesting
  if (data.includes(ESC_SYNC_START)) buf.syncDepth++;
  if (data.includes(ESC_SYNC_END)) buf.syncDepth = Math.max(0, buf.syncDepth - 1);
  settle(sessionId, buf, wasSync, size);
}

/** A session got another id (its real one, or a fork's): the output waiting for it is written under the new one, with a frame and a timer of its own. */
export function moveTerminalOutput(oldId: string, newId: string): void {
  const buf = terminalWriteBuffers.get(oldId);
  if (!buf || oldId === newId) return;
  terminalWriteBuffers.delete(oldId);
  cancelAnimationFrame(buf.rafId);
  clearTimeout(buf.timerId as ReturnType<typeof setTimeout>);
  buf.timerId = 0;
  const waiting = terminalWriteBuffers.get(newId);
  if (waiting) {
    // Output that already came under the new id goes after the old one's.
    buf.chunks = buf.chunks.concat(waiting.chunks);
    buf.size = (buf.size ?? 0) + (waiting.size ?? 0);
    buf.syncDepth = Math.max(buf.syncDepth, waiting.syncDepth);
    cancelAnimationFrame(waiting.rafId);
    clearTimeout(waiting.timerId as ReturnType<typeof setTimeout>);
  }
  terminalWriteBuffers.set(newId, buf);
  if (buf.syncDepth > 0) holdForSync(newId, buf);
  else scheduleFlush(newId, buf);
}
