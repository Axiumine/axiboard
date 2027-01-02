// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The objects of a PDF, found by reading it through: the table of their places is not trusted, and a later one of the
// same number wins, as a file written to again has it. Streams packed with Flate are unpacked; other packings are not.
// What is unpacked has a limit: a small file can say it holds far more than the computer has memory for.
import { inflateSync } from 'node:zlib';
import { codeOf } from '../../../../../src/common/unknown-values';
import { isDict, isList, nameOf, numberOf, readValue, skip, type PdfDict, type PdfValue } from './pdf-syntax';

interface Stored {
  readonly value: PdfValue;
  /** Where the bytes of its stream are; none for an object without one. */
  readonly stream?: readonly [number, number];
}

/** The streams of one reading: each unpacked once and kept, and no more of them than there is room for. */
export interface Kept {
  readonly streams: Map<number, string | null>;
  room: number;
}

export interface PdfFile {
  /** What a value stands for: itself, or the object a reference names. */
  readonly follow: (value: PdfValue | undefined) => PdfValue | undefined;
  /** The bytes of the stream of a referenced object, unpacked; '' when it has none that can be read, null when it is left out. */
  readonly stream: (value: PdfValue | undefined, kept: Kept) => string | null;
  readonly objects: () => readonly PdfValue[];
  /** False where objects were left out, as they unpack to too much. */
  readonly whole: boolean;
}

/** The most one stream may unpack to. */
const MOST_BYTES = 32 * 1024 * 1024;
/** The most the streams of objects may, together: what is read of them is kept. */
const MOST_OBJECTS = 64 * 1024 * 1024;

const refOf = (value: PdfValue | undefined): number | undefined => (typeof value === 'object' && 'ref' in value ? value.ref : undefined);

/** Where the stream's bytes are, when the word 'stream' follows the object. */
function streamAt(source: string, from: number, value: PdfValue): readonly [number, number] | undefined {
  const at = skip(source, from);
  if (!source.startsWith('stream', at)) return undefined;
  const start = source.startsWith('\r\n', at + 6) ? at + 8 : at + 7;
  const length = isDict(value) ? value.get('Length') : undefined;
  if (typeof length === 'number' && source.startsWith('endstream', skip(source, start + length))) return [start, start + length];
  const end = source.indexOf('endstream', start);
  return [start, end < 0 ? source.length : end];
}

function scan(source: string): Map<number, Stored> {
  const found = new Map<number, Stored>();
  const marker = /(\d{1,10})[\0\t\n\f\r ]{1,8}\d{1,5}[\0\t\n\f\r ]{1,8}obj\b/g;
  for (let match = marker.exec(source); match; match = marker.exec(source)) {
    const { value, end } = readValue(source, marker.lastIndex);
    const stream = streamAt(source, end, value);
    found.set(Number(match[1]), { value, ...(stream ? { stream } : {}) });
    marker.lastIndex = stream ? stream[1] : end;
  }
  return found;
}

/** '' for a stream that cannot be read, null for one of more than `most` bytes. */
function unpacked(source: string, { value, stream }: Stored, most: number): string | null {
  if (!stream || !isDict(value)) return '';
  const raw = source.slice(stream[0], stream[1]);
  const filter = value.get('Filter');
  const filters = (isList(filter) ? filter : [filter]).map(nameOf).filter(Boolean);
  if (!filters.length) return raw.length > most ? null : raw;
  if (filters.join() !== 'FlateDecode') return '';
  // zlib takes no limit of 0.
  if (most < 1) return null;
  try {
    return inflateSync(Buffer.from(raw, 'latin1'), { maxOutputLength: most }).toString('latin1');
  } catch (error) {
    return codeOf(error) === 'ERR_BUFFER_TOO_LARGE' ? null : '';
  }
}

function read(source: string, stored: Stored, kept: Kept, ref: number): string | null {
  let held = kept.streams.get(ref);
  if (held === undefined) {
    held = unpacked(source, stored, Math.min(MOST_BYTES, kept.room));
    kept.room -= held?.length ?? 0;
    kept.streams.set(ref, held);
  }
  return held;
}

/** The objects packed in the streams of the others; one that is written apart stays. False where some are left out. */
function unpackObjects(source: string, found: Map<number, Stored>): boolean {
  let room = MOST_OBJECTS;
  let whole = true;
  for (const stored of [...found.values()]) {
    const { value } = stored;
    if (!isDict(value) || nameOf(value.get('Type')) !== 'ObjStm') continue;
    const inside = unpacked(source, stored, Math.min(MOST_BYTES, room));
    if (inside === null) {
      whole = false;
      continue;
    }
    room -= inside.length;
    const first = numberOf(value.get('First'));
    let at = 0;
    for (let left = numberOf(value.get('N')); left > 0 && at < first; left -= 1) {
      const id = readValue(inside, at);
      const offset = readValue(inside, id.end);
      at = offset.end;
      if (!found.has(numberOf(id.value))) found.set(numberOf(id.value), { value: readValue(inside, first + numberOf(offset.value)).value });
    }
  }
  return whole;
}

/** Whether a trailer, or the stream that takes its place, says the file is encrypted. */
function encrypted(source: string, found: Map<number, Stored>): boolean {
  const trailers: PdfDict[] = [...found.values()].flatMap(({ value }) => (isDict(value) && nameOf(value.get('Type')) === 'XRef' ? [value] : []));
  for (let at = source.indexOf('trailer'); at >= 0; at = source.indexOf('trailer', at + 7)) {
    const { value } = readValue(source, at + 7);
    if (isDict(value)) trailers.push(value);
  }
  return trailers.some((trailer) => trailer.has('Encrypt'));
}

export function openPdf(bytes: Buffer): PdfFile {
  const source = bytes.toString('latin1');
  if (!source.slice(0, 1024).includes('%PDF-')) throw new Error('This is not a PDF file.');
  const found = scan(source);
  if (encrypted(source, found)) throw new Error('This PDF is encrypted: the terminal cannot read its text.');
  const whole = unpackObjects(source, found);
  const follow = (value: PdfValue | undefined): PdfValue | undefined => {
    const ref = refOf(value);
    return ref === undefined ? value : found.get(ref)?.value;
  };
  return {
    follow,
    stream: (value, kept) => {
      const ref = Number(refOf(value));
      const stored = found.get(ref);
      return stored ? read(source, stored, kept, ref) : '';
    },
    whole,
    objects: () => [...found.values()].map(({ value }) => value),
  };
}
