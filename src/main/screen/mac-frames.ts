// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The channel to the program that sees the screen of a Mac: each message is
// some JSON, after eight bytes that say how long it is (four) and how many bytes
// come after it (four). Only an answer has any: a picture. The program's end is
// mac/screen/source/Frames.swift.

const PREFIX = 8;
export const MOST_HEAD = 4 * 1024 * 1024;
/** The longest side of a picture is 5120 pixels, of four bytes each (Screen.swift). */
export const MOST_BODY = 5120 * 5120 * 4;

export interface Frame {
  head: Buffer;
  body: Buffer;
}

export function frameFor(command: object): Buffer {
  const head = Buffer.from(JSON.stringify(command));
  const lengths = Buffer.alloc(PREFIX);
  lengths.writeUInt32BE(head.length);
  return Buffer.concat([lengths, head]);
}

/** Puts the answers together again as their bytes come: a picture comes in hundreds of pieces, joined once. */
export class FrameReader {
  private pieces: Buffer[] = [];
  private length = 0;
  /** There is nothing to read before this many bytes. */
  private wanted = PREFIX;

  read(piece: Buffer): Frame[] {
    this.pieces.push(piece);
    this.length += piece.length;
    const frames: Frame[] = [];
    while (this.length >= this.wanted) {
      const bytes = Buffer.concat(this.pieces);
      const [head, body] = [bytes.readUInt32BE(0), bytes.readUInt32BE(4)];
      if (head > MOST_HEAD || body > MOST_BODY) throw new Error('The answer is too long.');
      const end = PREFIX + head + body;
      const isWhole = bytes.length >= end;
      if (isWhole) frames.push({ head: bytes.subarray(PREFIX, PREFIX + head), body: bytes.subarray(PREFIX + head, end) });
      const rest = isWhole ? bytes.subarray(end) : bytes;
      this.pieces = [rest];
      this.length = rest.length;
      this.wanted = isWhole ? PREFIX : end;
    }
    return frames;
  }
}
