// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The size of a picture from the first bytes of its file, for the three kinds that say it at a fixed place. Another kind
// (WebP, SVG) gets a size of its own, which the user changes on the board.
import type { Point } from '../../../shared/src/workboard/types';

const ELSE: Point = [320, 240];

/** The size in a JPEG: in the frame segment that starts the picture. */
function jpegSize(bytes: Buffer): Point | null {
  for (let at = 2; at + 9 < bytes.length; at += 2 + bytes.readUInt16BE(at + 2)) {
    const marker = bytes[at + 1] ?? 0;
    const isFrame = marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker);
    if (isFrame) return [bytes.readUInt16BE(at + 7), bytes.readUInt16BE(at + 5)];
  }
  return null;
}

function read(bytes: Buffer): Point | null {
  if (bytes.length < 24) return null;
  if (bytes.subarray(1, 4).toString('latin1') === 'PNG') return [bytes.readUInt32BE(16), bytes.readUInt32BE(20)];
  if (bytes.subarray(0, 3).toString('latin1') === 'GIF') return [bytes.readUInt16LE(6), bytes.readUInt16LE(8)];
  return bytes[0] === 0xff && bytes[1] === 0xd8 ? jpegSize(bytes) : null;
}

export function pictureSize(bytes: Buffer): Point {
  const size = read(bytes);
  return size && size[0] > 0 && size[1] > 0 ? [Math.min(size[0], 20_000), Math.min(size[1], 20_000)] : ELSE;
}
