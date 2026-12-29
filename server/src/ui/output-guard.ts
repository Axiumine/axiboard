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

const isDone = (value: unknown): value is () => void => typeof value === 'function';

/** Sends every write of stdout and stderr to `log`. Answers how to give them back. */
export function guardOutput(output: Output, log: (text: string) => void): () => void {
  const kept = [output.stdout, output.stderr].map((stream) => ({ stream, write: stream.write }));
  const write = (chunk: string | Uint8Array, encoding?: unknown, done?: unknown): boolean => {
    log(typeof chunk === 'string' ? chunk : Buffer.from(chunk).toString('utf8'));
    const after = isDone(encoding) ? encoding : done;
    if (isDone(after)) queueMicrotask(after);
    return true;
  };
  for (const { stream } of kept) stream.write = write;
  return () => {
    for (const { stream, write: was } of kept) stream.write = was;
  };
}
