// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What a picture says of itself in its first bytes: its real type, whatever the file is called, and its size; and whether
// it is whole. Nothing is drawn or decoded, so it works where there is no window (Axiboard Server).

import { crc32, inflateSync } from 'zlib';
import { wholePicture } from '../common/picture-whole';

interface PictureHeader {
  type: 'png' | 'jpeg' | 'gif' | 'webp';
  width: number;
  height: number;
}

type Size = Omit<PictureHeader, 'type'> | null;

const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

// The signature, then the IHDR chunk: its width and height are at bytes 16 and 20.
function pngSize(bytes: Buffer): Size {
  const png = bytes.length > 24 && bytes.subarray(0, 8).equals(PNG_SIGNATURE) && bytes.toString('latin1', 12, 16) === 'IHDR';
  return png ? { width: bytes.readUInt32BE(16), height: bytes.readUInt32BE(20) } : null;
}

// A start of frame, which says the size: FFC0 to FFCF, but for the tables (C4, CC) and the reserved one (C8).
const isFrame = (marker: number): boolean => marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc;

// A marker with no length after it.
const isBare = (marker: number): boolean => marker === 0x01 || (marker >= 0xd0 && marker <= 0xd8);

/** The bytes a segment takes, its marker with it; one byte for the 0xFF that only fills. */
function segmentLength(bytes: Buffer, at: number, marker: number): number {
  if (marker === 0xff) return 1;
  // FF00 is no marker: a decoder passes over it and may find a frame inside what its "size" would skip. Nothing is said.
  if (marker === 0x00) return bytes.length;
  return isBare(marker) ? 2 : 2 + bytes.readUInt16BE(at + 2);
}

// The size is in the start of frame, after what the camera and the editor wrote.
function jpegSize(bytes: Buffer): Size {
  if (bytes[0] !== 0xff || bytes[1] !== 0xd8) return null;
  let at = 2;
  while (at + 9 <= bytes.length && bytes[at] === 0xff) {
    const marker = bytes.readUInt8(at + 1);
    if (isFrame(marker)) return { width: bytes.readUInt16BE(at + 7), height: bytes.readUInt16BE(at + 5) };
    at += segmentLength(bytes, at, marker);
  }
  return null;
}

/** Where the first picture of a GIF is described, past the colour table and the extensions; 0 when it is not there. */
function firstFrame(bytes: Buffer): number {
  const flags = Number(bytes[10]);
  let at = 13 + (flags & 0x80 ? 3 * (2 << (flags & 7)) : 0);
  // An extension: its mark and its kind, then pieces that each say their length, up to an empty one.
  while (bytes[at] === 0x21) {
    at += 2;
    while (bytes[at]) at += bytes.readUInt8(at) + 1;
    at += 1;
  }
  return bytes[at] === 0x2c && at + 9 <= bytes.length ? at : 0;
}

// The logical screen, right after the signature; a decoder draws it larger for a first picture that reaches past it.
function gifSize(bytes: Buffer): Size {
  const signature = bytes.toString('latin1', 0, 6);
  if (bytes.length < 10 || (signature !== 'GIF87a' && signature !== 'GIF89a')) return null;
  const screen = { width: bytes.readUInt16LE(6), height: bytes.readUInt16LE(8) };
  const at = firstFrame(bytes);
  if (!at) return screen;
  const right = bytes.readUInt16LE(at + 1) + bytes.readUInt16LE(at + 5);
  const bottom = bytes.readUInt16LE(at + 3) + bytes.readUInt16LE(at + 7);
  return { width: Math.max(screen.width, right), height: Math.max(screen.height, bottom) };
}

// Lossless: 14 bits of the width less one, then 14 of the height less one.
function losslessWebp(bytes: Buffer): Size {
  if (bytes[20] !== 0x2f) return null;
  const bits = bytes.readUInt32LE(21);
  return { width: (bits & 0x3fff) + 1, height: ((bits >>> 14) & 0x3fff) + 1 };
}

// Extended (the canvas, less one) and lossy (the frame, after its start code).
function otherWebp(bytes: Buffer, chunk: string): Size {
  if (bytes.length < 30) return null;
  if (chunk === 'VP8X') return { width: bytes.readUIntLE(24, 3) + 1, height: bytes.readUIntLE(27, 3) + 1 };
  const lossy = chunk === 'VP8 ' && bytes.readUIntBE(23, 3) === 0x9d012a;
  return lossy ? { width: bytes.readUInt16LE(26) & 0x3fff, height: bytes.readUInt16LE(28) & 0x3fff } : null;
}

function webpSize(bytes: Buffer): Size {
  if (bytes.length < 25 || bytes.toString('latin1', 0, 4) !== 'RIFF' || bytes.toString('latin1', 8, 12) !== 'WEBP') return null;
  const chunk = bytes.toString('latin1', 12, 16);
  return chunk === 'VP8L' ? losslessWebp(bytes) : otherWebp(bytes, chunk);
}

const READERS = [
  ['png', pngSize],
  ['jpeg', jpegSize],
  ['gif', gifSize],
  ['webp', webpSize],
] as const;

/** Whether nothing of it is cut or damaged (common/picture-whole.ts): a terminal's screen stops on such a PNG. */
export const isWholePicture = (bytes: Buffer): boolean => wholePicture(bytes, { crc32, inflateSync }).fault === undefined;

/** The type and the size of a picture; null for what is none of the four, or is cut before its size. */
export function pictureHeader(bytes: Buffer): PictureHeader | null {
  for (const [type, sizeOf] of READERS) {
    const size = sizeOf(bytes);
    if (size) return { type, ...size };
  }
  return null;
}
