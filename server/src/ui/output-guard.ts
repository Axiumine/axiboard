// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// While the interface is up the screen is OpenTUI's: what anything else writes to stdout or stderr goes to a log file.
import fs from 'node:fs';
import path from 'node:path';

/** A log over this size starts over at the next start. */
export const LOG_BYTES = 5 * 1024 * 1024;

export interface Writable {
  write: (...args: never[]) => boolean;
}

export interface Output {
  readonly stdout: Writable;
  readonly stderr: Writable;
}

export function openLog(file: string): (text: string) => void {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const size = fs.existsSync(file) ? fs.statSync(file).size : 0;
  if (size > LOG_BYTES) fs.rmSync(file);
  return (text) => {
    try {
      fs.appendFileSync(file, text, { mode: 0o600 });
    } catch {
      // A full or unwritable disk must not end the program, and there is nowhere to say it.
    }
  };
}

/** Sends every write of stdout and stderr to `log`. Answers how to give them back. */
export function guardOutput(output: Output, log: (text: string) => void): () => void {
  const streams = [output.stdout, output.stderr];
  const kept = streams.map((stream) => stream.write);
  const write = ((chunk: string | Uint8Array, encoding?: unknown, done?: unknown): boolean => {
    log(typeof chunk === 'string' ? chunk : Buffer.from(chunk).toString('utf8'));
    const after = typeof encoding === 'function' ? encoding : done;
    if (typeof after === 'function') queueMicrotask(() => (after as () => void)());
    return true;
  }) as Writable['write'];
  for (const stream of streams) stream.write = write;
  return () => {
    streams.forEach((stream, at) => {
      stream.write = kept[at] as Writable['write'];
    });
  };
}
