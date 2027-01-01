// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The files of a zip archive, as a presentation is one: read from its directory, each unpacked when it is asked for.
import { inflateRawSync } from 'node:zlib';

const END = 0x06054b50;
const ENTRY = 0x02014b50;
const STORED = 0;
const DEFLATED = 8;
/** The most one file of the archive may unpack to. */
const MOST_BYTES = 32 * 1024 * 1024;

const NOT_AN_ARCHIVE = 'The file is damaged: it is not the archive it should be.';

/** Unpacks the file of that name; undefined for one the archive does not hold. */
export type Zip = (name: string) => Buffer | undefined;

/** The end record, looked for from the end: a comment of up to 64 KB may follow it. */
function endOf(bytes: Buffer): number {
  const first = Math.max(0, bytes.length - 22 - 0xffff);
  for (let at = bytes.length - 22; at >= first; at -= 1) {
    if (bytes.readUInt32LE(at) === END) return at;
  }
  throw new Error(NOT_AN_ARCHIVE);
}

function unpack(bytes: Buffer, { offset, size, method }: { offset: number; size: number; method: number }): Buffer {
  const start = offset + 30 + bytes.readUInt16LE(offset + 26) + bytes.readUInt16LE(offset + 28);
  const packed = bytes.subarray(start, start + size);
  if (method === STORED) return packed;
  if (method !== DEFLATED) throw new Error('The file is packed in a way the terminal does not read.');
  return inflateRawSync(packed, { maxOutputLength: MOST_BYTES });
}

export function openZip(bytes: Buffer): Zip {
  const end = endOf(bytes);
  const entries = new Map<string, { offset: number; size: number; method: number }>();
  let at = bytes.readUInt32LE(end + 16);
  for (let left = bytes.readUInt16LE(end + 10); left > 0; left -= 1) {
    if (bytes.readUInt32LE(at) !== ENTRY) throw new Error(NOT_AN_ARCHIVE);
    const name = bytes.toString('utf8', at + 46, at + 46 + bytes.readUInt16LE(at + 28));
    entries.set(name, { offset: bytes.readUInt32LE(at + 42), size: bytes.readUInt32LE(at + 20), method: bytes.readUInt16LE(at + 10) });
    at += 46 + bytes.readUInt16LE(at + 28) + bytes.readUInt16LE(at + 30) + bytes.readUInt16LE(at + 32);
  }
  return (name) => {
    const entry = entries.get(name);
    return entry && unpack(bytes, entry);
  };
}
