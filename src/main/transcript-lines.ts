// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A transcript read a piece at a time and parsed line by line, never as one
// buffer or one string: they reach hundreds of megabytes. A line that does not
// parse is skipped, as before; one longer than MAX_LINE is skipped without
// being held, so one giant line does not end the read or fill the memory.

import type { FileHandle } from 'node:fs/promises';

/** How much of a file is read at a time. */
const PIECE_BYTES = 1024 * 1024;
/** The longest line that is parsed. */
const MAX_LINE_BYTES = 64 * 1024 * 1024;
const NEWLINE = 0x0a;

/** What a range of a file gave. */
interface ParsedLines {
  /** The lines that parsed, in order. */
  entries: unknown[];
  /** Just past the last newline read; where the range started when it had none. */
  end: number;
}

interface ParseOptions {
  /** The line that holds the start of the range goes: the range began in the middle of it. */
  skipFirst?: boolean;
  /** The text after the last newline is a line too (a file the CLI is not writing to). */
  unterminated?: boolean;
  /** The longest line that is parsed. */
  maxLine?: number;
  /** How much of the file is read at a time; a test makes it small. */
  pieceBytes?: number;
  /** What the log says the lines were of. */
  label?: string;
}

/** Takes a file's bytes as they come and keeps the entries of its lines. */
class LineParser {
  readonly entries: unknown[] = [];
  readonly maxLine: number;
  end: number;
  skipped = 0;
  readonly #options: ParseOptions;
  /** The start of the line the last piece ended in the middle of, and its size. */
  #parts: Buffer[] = [];
  #size = 0;
  #tooLong = false;
  #first: boolean;

  constructor(from: number, options: ParseOptions) {
    this.end = from;
    this.#options = options;
    this.maxLine = options.maxLine ?? MAX_LINE_BYTES;
    this.#first = options.skipFirst === true;
  }

  /** A piece of the range that starts at `at`. The buffer is reused by the caller: what is kept is copied. */
  push(piece: Buffer, at: number): void {
    let lineStart = 0;
    for (let newline = piece.indexOf(NEWLINE); newline !== -1; newline = piece.indexOf(NEWLINE, lineStart)) {
      this.#finish(piece.subarray(lineStart, newline));
      lineStart = newline + 1;
      this.end = at + lineStart;
    }
    this.#keep(piece.subarray(lineStart));
  }

  /** The end of the range: the text after the last newline, when it counts as a line. */
  close(): void {
    if (this.#options.unterminated && (this.#size > 0 || this.#tooLong)) this.#finish(Buffer.alloc(0));
  }

  #keep(rest: Buffer): void {
    if (!rest.length || this.#tooLong) return;
    this.#size += rest.length;
    if (this.#size > this.maxLine) {
      this.#parts = [];
      this.#size = 0;
      this.#tooLong = true;
      return;
    }
    this.#parts.push(Buffer.from(rest));
  }

  /** A line is complete: `last` is its end, what came before it in the earlier pieces is kept. */
  #finish(last: Buffer): void {
    const parts = this.#parts;
    const size = this.#size + last.length;
    const tooLong = this.#tooLong || size > this.maxLine;
    this.#parts = [];
    this.#size = 0;
    this.#tooLong = false;
    if (this.#first) {
      this.#first = false;
      return;
    }
    if (tooLong) {
      this.skipped++;
      return;
    }
    const text = (parts.length ? Buffer.concat([...parts, last]) : last).toString('utf8');
    if (!text.trim()) return;
    try {
      this.entries.push(JSON.parse(text));
    } catch {
      /* a line the CLI is writing, or broken: the others still count */
    }
  }
}

/**
 * The lines of bytes [from, to) of an open file, parsed. The reads are
 * asynchronous, so whoever calls it goes on between two pieces.
 */
async function parseLines(handle: FileHandle, from: number, to: number, options: ParseOptions = {}): Promise<ParsedLines> {
  const parser = new LineParser(from, options);
  const piece = Buffer.allocUnsafe(Math.min(options.pieceBytes ?? PIECE_BYTES, Math.max(to - from, 1)));
  for (let at = from; at < to;) {
    const { bytesRead } = await handle.read(piece, 0, Math.min(piece.length, to - at), at);
    if (!bytesRead) break; // the file is shorter than it was
    parser.push(piece.subarray(0, bytesRead), at);
    at += bytesRead;
  }
  parser.close();
  if (parser.skipped) console.warn(`[transcripts] ${parser.skipped} line(s) over ${parser.maxLine} bytes left out of ${options.label ?? 'a transcript'}`);
  return { entries: parser.entries, end: parser.end };
}

export { MAX_LINE_BYTES, parseLines };
export type { ParseOptions, ParsedLines };
