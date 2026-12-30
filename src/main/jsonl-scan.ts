// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import fs from 'fs';

// Session .jsonl files routinely reach tens or hundreds of MB. Reading one into
// a JS string costs ~2x its size in RAM (V8 stores non-latin1 text as UTF-16),
// so any code that wants the first line — or one field — must not use
// readFileSync. These two helpers are the supported way to walk such a file.

const CHUNK_BYTES = 256 * 1024;

export interface ScanResult {
  consumed: number;
  read: number;
  tail: string;
  stopped: boolean;
}

type OnLine = (line: string) => unknown;

/** What the chunks read so far hold of a line that has not ended. */
interface Pending {
  pieces: Buffer[];
  bytes: number;
}

/** The line `piece` ends, with what earlier chunks brought of it. */
function endedLine(pending: Pending, piece: Buffer): string {
  // Concatenate once per line, avoiding quadratic copies of long lines.
  return pending.bytes ? Buffer.concat([...pending.pieces, piece], pending.bytes + piece.length).toString('utf8') : piece.toString('utf8');
}

/** Hands each line a chunk ends to `onLine`: where the last one handed ends in it (0: none), and whether to stop. */
function takeLines(data: Buffer, pending: Pending, onLine: OnLine): { end: number; stopped: boolean } {
  let from = 0;
  let nl: number;
  while ((nl = data.indexOf(0x0a, from)) !== -1) {
    const line = endedLine(pending, data.subarray(from, nl));
    pending.pieces = [];
    pending.bytes = 0;
    from = nl + 1;
    if (line && onLine(line) === false) return { end: from, stopped: true };
  }
  if (from < data.length) {
    pending.pieces.push(data.subarray(from));
    pending.bytes += data.length - from;
  }
  return { end: from, stopped: false };
}

/** The lines of an open file from `startByte` up to `endByte`, as scanLines gives them. */
function walk(fd: number, startByte: number, onLine: OnLine, endByte: number): ScanResult {
  let consumed = startByte;
  let read = 0;
  const pending: Pending = { pieces: [], bytes: 0 };
  let pos = startByte;
  while (pos < endByte) {
    // Each chunk owns its bytes. Pending slices never alias a reused buffer.
    const buf = Buffer.allocUnsafe(Math.min(CHUNK_BYTES, endByte - pos));
    const n = fs.readSync(fd, buf, 0, buf.length, pos);
    if (n === 0) throw new Error('JSONL file truncated during scan');
    read += n;
    const { end, stopped } = takeLines(buf.subarray(0, n), pending, onLine);
    if (end) consumed = pos + end;
    if (stopped) return { consumed, read, tail: '', stopped };
    pos += n;
  }
  const tail = pending.bytes ? Buffer.concat(pending.pieces, pending.bytes).toString('utf8') : '';
  return { consumed, read, tail, stopped: false };
}

/**
 * Walk the complete lines of a file from `startByte`, holding at most one chunk
 * (plus the current line) in memory.
 *
 * `onLine(line)` may return false to stop early — useful when the caller only
 * needs the first line carrying some field.
 *
 * Returns:
 *   consumed — offset just past the last complete line (a resume point)
 *   read     — bytes actually pulled off disk
 *   tail     — trailing bytes with no newline; NOT counted in `consumed`,
 *              because a partial line will be re-read on the next pass
 *   stopped  — whether onLine asked to stop
 *
 * Accepts a path or an already-open descriptor. Reads only through endByte
 * (default: the size at entry), so appends cannot make a scan run forever.
 * I/O errors propagate: callers must not persist a partial scan as complete.
 */
export function scanLines(filePath: string | number, startByte: number, onLine: OnLine, endByte?: number): ScanResult {
  const ownsFd = typeof filePath !== 'number';
  const fd = ownsFd ? fs.openSync(filePath, 'r') : filePath;
  try {
    return walk(fd, startByte, onLine, endByte === undefined ? fs.fstatSync(fd).size : endByte);
  } finally {
    if (ownsFd) fs.closeSync(fd);
  }
}

/** Read at most `maxBytes` from the start of a file. Returns '' on failure. */
export function readHead(filePath: string, maxBytes: number): string {
  let fd: number | null = null;
  try {
    fd = fs.openSync(filePath, 'r');
    const buf = Buffer.allocUnsafe(maxBytes);
    const n = fs.readSync(fd, buf, 0, maxBytes, 0);
    return buf.toString('utf8', 0, n);
  } catch {
    return '';
  } finally {
    if (fd !== null) {
      try {
        fs.closeSync(fd);
      } catch {
        // What was read stands: the descriptor is given up either way.
      }
    }
  }
}
