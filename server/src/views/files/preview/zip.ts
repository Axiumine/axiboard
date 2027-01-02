// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The files of a zip archive, as a presentation is one: read from its directory, each unpacked when it is first asked for,
// and kept. A file over its size, or for which there is no room beside the others, is left out: a small archive can say
// it holds far more than the computer has memory for.
import { inflateRawSync } from 'node:zlib';
import { codeOf } from '../../../../../src/common/unknown-values';

const END = 0x06054b50;
const ENTRY = 0x02014b50;
const STORED = 0;
const DEFLATED = 8;
/** The most one file of the archive may unpack to. */
const MOST_BYTES = 32 * 1024 * 1024;
/** The most all of them may, together. */
const MOST_IN_ALL = 64 * 1024 * 1024;

const NOT_AN_ARCHIVE = 'The file is damaged: it is not the archive it should be.';

/**
 * The file of that name, unpacked; undefined for one the archive does not hold, null for one that is left out: over
 * `most` bytes, or no room for it.
 */
export type Zip = (name: string, most?: number) => Buffer | null | undefined;

interface Entry {
  readonly offset: number;
  readonly size: number;
  readonly method: number;
}

/** The end record, looked for from the end: a comment of up to 64 KB may follow it. */
function endOf(bytes: Buffer): number {
  const first = Math.max(0, bytes.length - 22 - 0xffff);
  for (let at = bytes.length - 22; at >= first; at -= 1) {
    if (bytes.readUInt32LE(at) === END) return at;
  }
  throw new Error(NOT_AN_ARCHIVE);
}

/** The bytes of a file; null when they are over `most`. */
function unpack(bytes: Buffer, { offset, size, method }: Entry, most: number): Buffer | null {
  const start = offset + 30 + bytes.readUInt16LE(offset + 26) + bytes.readUInt16LE(offset + 28);
  const packed = bytes.subarray(start, start + size);
  if (method === STORED) return packed.length > most ? null : packed;
  if (method !== DEFLATED) throw new Error('The file is packed in a way the terminal does not read.');
  // zlib takes no limit of 0.
  if (most < 1) return null;
  try {
    return inflateRawSync(packed, { maxOutputLength: most });
  } catch (error) {
    if (codeOf(error) === 'ERR_BUFFER_TOO_LARGE') return null;
    throw error;
  }
}

/** Each file once: what came of it is kept, and what it takes of the room for all. */
function reader(bytes: Buffer, entries: ReadonlyMap<string, Entry>): Zip {
  const kept = new Map<string, Buffer | null>();
  let room = MOST_IN_ALL;
  return (name, most = MOST_BYTES) => {
    const entry = entries.get(name);
    if (!entry) return undefined;
    let held = kept.get(name);
    if (held === undefined) {
      held = unpack(bytes, entry, Math.min(most, room));
      room -= held?.length ?? 0;
      kept.set(name, held);
    }
    return held && held.length <= most ? held : null;
  };
}

export function openZip(bytes: Buffer): Zip {
  const end = endOf(bytes);
  const entries = new Map<string, Entry>();
  let at = bytes.readUInt32LE(end + 16);
  for (let left = bytes.readUInt16LE(end + 10); left > 0; left -= 1) {
    if (bytes.readUInt32LE(at) !== ENTRY) throw new Error(NOT_AN_ARCHIVE);
    const name = bytes.toString('utf8', at + 46, at + 46 + bytes.readUInt16LE(at + 28));
    entries.set(name, { offset: bytes.readUInt32LE(at + 42), size: bytes.readUInt32LE(at + 20), method: bytes.readUInt16LE(at + 10) });
    at += 46 + bytes.readUInt16LE(at + 28) + bytes.readUInt16LE(at + 30) + bytes.readUInt16LE(at + 32);
  }
  return reader(bytes, entries);
}
