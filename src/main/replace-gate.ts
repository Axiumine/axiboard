// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A replace runs in a worker thread, and the thread that started it may have to
// end it (the search took too long). Ending it in the middle of a write would
// leave a file half changed, so the two threads share a small block of memory:
// the worker takes it before each write and gives it back after, and the other
// side asks it to stop only while no write is under way. The block also counts
// the files and matches changed so far, so that an answer can say what was done
// when the worker is ended.

const STATE = 0;
const FILES = 1;
const MATCHES = 2;
const IDLE = 0;
const WRITING = 1;
const STOP = 2;

/** The memory both threads hold; a worker gets it in its `workerData`. */
export type ReplaceGate = Int32Array;

export function createGate(): ReplaceGate {
  return new Int32Array(new SharedArrayBuffer(3 * Int32Array.BYTES_PER_ELEMENT));
}

/** The worker: false when it was asked to stop, and must not write; true when it may write one file. */
export function beginWrite(gate: ReplaceGate): boolean {
  return Atomics.compareExchange(gate, STATE, IDLE, WRITING) === IDLE;
}

/** The worker: the file is written (`matches` of them changed it) or was not; the next write may start. */
export function endWrite(gate: ReplaceGate, matches: number): void {
  if (matches) {
    Atomics.add(gate, FILES, 1);
    Atomics.add(gate, MATCHES, matches);
  }
  Atomics.store(gate, STATE, IDLE);
}

/** The other side: true when the worker may be ended now, and writes nothing more; false while a write is under way. */
export function requestStop(gate: ReplaceGate): boolean {
  return Atomics.compareExchange(gate, STATE, IDLE, STOP) !== WRITING;
}

/** How many files and matches the worker has changed so far. */
export function changesOf(gate: ReplaceGate): { files: number; matches: number } {
  return { files: Atomics.load(gate, FILES), matches: Atomics.load(gate, MATCHES) };
}
