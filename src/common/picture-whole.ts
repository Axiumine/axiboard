// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Whether a picture is whole, looked at before anything decodes it. OpenTUI reads the pixels of a PNG only as it draws
// them: data that is cut, too long or damaged then fails every frame, and nothing more is drawn. So a PNG's chunks, their
// checks and its data are looked at, and of a JPEG, a GIF and a WebP how they end, as their decoders ask.
//
// zlib is Node's, given by who calls: the window loads src/common too.

import { fieldsOf } from './unknown-values';

export interface PictureZlib {
  crc32(data: Uint8Array): number;
  inflateSync(data: Uint8Array, options: { maxOutputLength: number; info: true }): unknown;
}

export type PictureFault = 'damaged' | 'large';

/** The bytes to decode, or why there are none. */
export type PictureCheck = { readonly bytes: Uint8Array; readonly fault?: never } | { readonly fault: PictureFault; readonly bytes?: never };

const DAMAGED: PictureCheck = { fault: 'damaged' };

const SIGNATURE = '\u0089PNG\r\n\u001a\n';
/** The chunks of an animated PNG. They are left out: the still picture alone is drawn, as the data looked at here. */
const ANIMATION: ReadonlySet<string> = new Set(['acTL', 'fcTL', 'fdAT']);
/** The largest OpenTUI takes: past them the data is not undone. */
const MOST_SIDE = 16_384;
const MOST_PIXELS = 25_000_000;
/** The channels and the bit depths of each colour type. */
const COLOURS: ReadonlyMap<number, { readonly channels: number; readonly depths: readonly number[] }> = new Map([
  [0, { channels: 1, depths: [1, 2, 4, 8, 16] }],
  [2, { channels: 3, depths: [8, 16] }],
  [3, { channels: 1, depths: [1, 2, 4, 8] }],
  [4, { channels: 2, depths: [8, 16] }],
  [6, { channels: 4, depths: [8, 16] }],
]);
/** Where each pass of an interlaced picture starts, and its steps; a plain one is one pass. */
const PASSES = [
  [0, 0, 8, 8],
  [4, 0, 8, 8],
  [0, 4, 4, 8],
  [2, 0, 4, 4],
  [0, 2, 2, 4],
  [1, 0, 2, 2],
  [0, 1, 1, 2],
] as const;
const PLAIN = [[0, 0, 1, 1]] as const;

const view = (bytes: Uint8Array): DataView => new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
const textAt = (bytes: Uint8Array, at: number, length: number): string => String.fromCodePoint(...bytes.subarray(at, at + length));

function joined(parts: readonly Uint8Array[]): Uint8Array {
  const all = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0));
  let at = 0;
  for (const part of parts) {
    all.set(part, at);
    at += part.length;
  }
  return all;
}

interface Chunk {
  readonly type: string;
  readonly data: Uint8Array;
  readonly whole: Uint8Array;
}

/** The chunk at `at`; null where it is cut or its check is wrong. */
function chunkAt(bytes: Uint8Array, at: number, zlib: PictureZlib): Chunk | null {
  if (at + 12 > bytes.length) return null;
  const end = at + 12 + view(bytes).getUint32(at);
  if (end > bytes.length || zlib.crc32(bytes.subarray(at + 4, end - 4)) !== view(bytes).getUint32(end - 4)) return null;
  return { type: textAt(bytes, at + 4, 4), data: bytes.subarray(at + 8, end - 4), whole: bytes.subarray(at, end) };
}

/** Every chunk up to IEND; null where one is cut or wrong. */
function chunksOf(bytes: Uint8Array, zlib: PictureZlib): Chunk[] | null {
  const chunks: Chunk[] = [];
  let at = SIGNATURE.length;
  while (chunks.at(-1)?.type !== 'IEND') {
    const chunk = chunkAt(bytes, at, zlib);
    if (!chunk) return null;
    chunks.push(chunk);
    at += chunk.whole.length;
  }
  return chunks;
}

interface Head {
  readonly width: number;
  readonly height: number;
  /** The bits of one pixel. */
  readonly bits: number;
  readonly interlaced: boolean;
}

function headOf(first: Chunk | undefined): Head | null {
  if (first?.type !== 'IHDR' || first.data.length !== 13) return null;
  const [depth, colour, compression, filter, interlace] = first.data.subarray(8);
  const kind = COLOURS.get(Number(colour));
  const known = compression === 0 && filter === 0 && Number(interlace) <= 1;
  if (!known || !kind?.depths.includes(Number(depth))) return null;
  const size = view(first.data);
  return { width: size.getUint32(0), height: size.getUint32(4), bits: kind.channels * Number(depth), interlaced: interlace === 1 };
}

interface Rows {
  readonly count: number;
  /** With the byte of the filter. */
  readonly length: number;
}

/** The rows the data holds, pass by pass. */
function rowsOf({ width, height, bits, interlaced }: Head): Rows[] {
  return (interlaced ? PASSES : PLAIN).flatMap(([x, y, dx, dy]) => {
    const wide = Math.ceil((width - x) / dx);
    const count = Math.ceil((height - y) / dy);
    return wide > 0 && count > 0 ? [{ count, length: 1 + Math.ceil((wide * bits) / 8) }] : [];
  });
}

/** Whether each row starts with a filter there is. */
function filtered(data: Uint8Array, rows: readonly Rows[]): boolean {
  let at = 0;
  for (const { count, length } of rows) {
    for (let row = 0; row < count; row += 1) {
      if (Number(data[at]) > 4) return false;
      at += length;
    }
  }
  return true;
}

/** Whether the data undoes to those rows, no more and no less, with all of it read. */
function holds(data: Uint8Array, rows: readonly Rows[], zlib: PictureZlib): boolean {
  const size = rows.reduce((sum, { count, length }) => sum + count * length, 0);
  let undone: unknown;
  try {
    undone = zlib.inflateSync(data, { maxOutputLength: size, info: true });
  } catch {
    return false;
  }
  const { buffer, engine } = fieldsOf(undone);
  if (!(buffer instanceof Uint8Array) || buffer.length !== size) return false;
  return fieldsOf(engine)['bytesWritten'] === data.length && filtered(buffer, rows);
}

/** The data of the picture: its IDAT chunks, which stand together. null when they do not. */
function pictureData(chunks: readonly Chunk[]): Uint8Array | null {
  const isData = ({ type }: Chunk): boolean => type === 'IDAT';
  const first = chunks.findIndex(isData);
  const run = chunks.slice(first, chunks.findLastIndex(isData) + 1);
  return first >= 0 && run.every(isData) ? joined(run.map((chunk) => chunk.data)) : null;
}

/** The picture without its animation and what follows its end. */
function still(bytes: Uint8Array, chunks: readonly Chunk[]): Uint8Array {
  const kept = [bytes.subarray(0, SIGNATURE.length), ...chunks.filter(({ type }) => !ANIMATION.has(type)).map((chunk) => chunk.whole)];
  const length = kept.reduce((sum, part) => sum + part.length, 0);
  return length === bytes.length ? bytes : joined(kept);
}

const isLarge = ({ width, height }: Head): boolean => width > MOST_SIDE || height > MOST_SIDE || width * height > MOST_PIXELS;

function wholePng(bytes: Uint8Array, zlib: PictureZlib): PictureCheck {
  const chunks = textAt(bytes, 0, SIGNATURE.length) === SIGNATURE ? chunksOf(bytes, zlib) : null;
  if (!chunks) return DAMAGED;
  const head = headOf(chunks[0]);
  if (!head?.width || !head.height) return DAMAGED;
  if (isLarge(head)) return { fault: 'large' };
  const data = pictureData(chunks);
  return data && holds(data, rowsOf(head), zlib) ? { bytes: still(bytes, chunks) } : DAMAGED;
}

/** The bytes a part of a JPEG takes from its marker; one for the 0xFF that only fills. */
function partLength(bytes: Uint8Array, at: number): number {
  const marker = Number(bytes[at + 1]);
  if (marker === 0xff) return 1;
  const bare = marker === 0x01 || (marker >= 0xd0 && marker <= 0xd8);
  return bare ? 2 : 2 + (bytes[at + 2] ?? 0) * 256 + (bytes[at + 3] ?? 0);
}

/** An end of image after the first scan starts. What is no marker before it is left to the decoder. */
function jpegEnds(bytes: Uint8Array): boolean {
  let at = 2;
  while (bytes[at] === 0xff && bytes[at + 1] !== 0xda) at += partLength(bytes, at);
  if (at >= bytes.length - 1) return false;
  if (bytes[at] !== 0xff) return true;
  for (let end = bytes.length - 2; end > at; end -= 1) {
    if (bytes[end] === 0xff && bytes[end + 1] === 0xd9) return true;
  }
  return false;
}

/** The bytes of a colour table that these flags say. */
const tableLength = (flags: number): number => (flags & 0x80 ? 3 * (2 << (flags & 7)) : 0);

/** Past the pieces that each say their length, and the empty one that ends them. */
function pastPieces(bytes: Uint8Array, from: number): number {
  let at = from;
  while (bytes[at]) at += Number(bytes[at]) + 1;
  return at + 1;
}

/** The trailer, after every extension and picture before it. */
function gifEnds(bytes: Uint8Array): boolean {
  let at = 13 + tableLength(Number(bytes[10]));
  while (bytes[at] === 0x21 || bytes[at] === 0x2c) {
    // A picture: its description of ten bytes, its colours, the size of its codes, then its pieces.
    at = bytes[at] === 0x21 ? pastPieces(bytes, at + 2) : pastPieces(bytes, at + 11 + tableLength(Number(bytes[at + 9])));
  }
  return bytes[at] === 0x3b;
}

/** The chunks fill what the header says, and the file holds all of it. */
function webpEnds(bytes: Uint8Array): boolean {
  const sizes = view(bytes);
  const end = 8 + sizes.getUint32(4, true);
  if (end > bytes.length) return false;
  let at = 12;
  while (at + 8 <= end) {
    const length = sizes.getUint32(at + 4, true);
    // A chunk of an odd length has a byte after it, which the last may go without.
    at += 8 + length + (length % 2);
  }
  return at >= end && at <= end + 1;
}

const ENDS = [
  [/^\u00ff\u00d8\u00ff/, jpegEnds],
  [/^GIF8/, gifEnds],
  [/^RIFF[\s\S]{4}WEBP/, webpEnds],
] as const;

/** The picture as it may be decoded; what is none of the four kinds is left as it is. */
export function wholePicture(bytes: Uint8Array, zlib: PictureZlib): PictureCheck {
  const head = textAt(bytes, 0, 12);
  if (head.startsWith('\u0089PNG')) return wholePng(bytes, zlib);
  const ends = ENDS.find(([starts]) => starts.test(head))?.[1];
  return ends && !ends(bytes) ? DAMAGED : { bytes };
}
