// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The end of the log's file as rows: read again only when it changed, so that following it costs little.
import { open, type FileHandle } from 'node:fs/promises';
import type { Tone } from '../../ui/tone';
import type { LogRow } from '../forges/log-model';

/** What is read of the end of the file: more than the log holds before it starts a new one. */
export const TAIL_BYTES = 2 * 1024 * 1024;

/** What goes to the clipboard at most: a terminal drops a longer one. */
export const COPY_CHARS = 50_000;

export interface LogTail {
  readonly rows: readonly LogRow[];
  /** The size and the time of the file as it was read. */
  readonly stamp: string;
}

function toneOf(text: string): Tone | undefined {
  if (text.includes('[error]')) return 'danger';
  return text.includes('[warn]') ? 'warning' : undefined;
}

/** A row for each line, named by where it starts in the file: it keeps its name as the file grows. */
function rowsOf(bytes: Buffer, from: number): LogRow[] {
  const rows: LogRow[] = [];
  // The first line of a tail is cut.
  let start = from > 0 ? bytes.indexOf(10) + 1 : 0;
  while (start < bytes.length) {
    const newline = bytes.indexOf(10, start);
    const end = newline < 0 ? bytes.length : newline;
    const text = bytes.toString('utf8', start, end);
    rows.push({ id: String(from + start), text, under: [], tone: toneOf(text) });
    start = end + 1;
  }
  return rows;
}

async function tailOf(handle: FileHandle, before: LogTail | undefined): Promise<LogTail> {
  const { size, mtimeMs } = await handle.stat();
  const stamp = `${size}:${mtimeMs}`;
  if (before?.stamp === stamp) return before;
  const from = Math.max(0, size - TAIL_BYTES);
  const buffer = Buffer.alloc(size - from);
  const { bytesRead } = await handle.read(buffer, 0, buffer.length, from);
  return { stamp, rows: rowsOf(buffer.subarray(0, bytesRead), from) };
}

/** `before` is what was read last: the same answer while the file is the same. */
export async function readTail(file: string, before: LogTail | undefined): Promise<LogTail> {
  const handle = await open(file, 'r');
  try {
    return await tailOf(handle, before);
  } finally {
    await handle.close();
  }
}

/** The last lines that fit in `most` characters, each whole. */
export function lastLines(rows: readonly LogRow[], most = COPY_CHARS): string[] {
  const kept: string[] = [];
  let length = 0;
  for (const { text } of rows.toReversed()) {
    length += text.length + 1;
    if (length > most) break;
    kept.push(text);
  }
  return kept.toReversed();
}
